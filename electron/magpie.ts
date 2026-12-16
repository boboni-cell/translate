import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { MagpieStatus } from "./types.js";

const execFileAsync = promisify(execFile);

export function isLocalLoopbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      ["127.0.0.1", "localhost", "::1", "[::1]"].includes(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

export function magpieBridgeDir(homeDir = os.homedir()): string {
  return path.join(homeDir, ".config", "translate-magpie");
}

export function magpieBridgeConfigPath(homeDir = os.homedir()): string {
  return path.join(magpieBridgeDir(homeDir), "connection.json");
}

export async function ensureMagpieBridgeDir(homeDir = os.homedir()): Promise<string> {
  const dir = magpieBridgeDir(homeDir);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  return dir;
}

export interface MagpieBridgeConnection {
  model?: string;
  baseUrl?: string;
  apiKey?: string;
}

export async function readMagpieBridgeConnection(homeDir = os.homedir()): Promise<MagpieBridgeConnection | undefined> {
  const file = magpieBridgeConfigPath(homeDir);
  if (!existsSync(file)) return undefined;
  try {
    const parsed = JSON.parse(await readFile(file, "utf8")) as {
      model?: unknown;
      connection?: { baseURL?: unknown; apiKey?: unknown };
    };
    const model = typeof parsed.model === "string" && parsed.model.trim() ? parsed.model.trim() : undefined;
    const baseUrl = typeof parsed.connection?.baseURL === "string" && parsed.connection.baseURL.trim()
      ? parsed.connection.baseURL.trim().replace(/\/+$/, "")
      : undefined;
    const apiKey = typeof parsed.connection?.apiKey === "string" ? parsed.connection.apiKey.trim() : "";
    if (!model && !baseUrl) return undefined;
    return { model, baseUrl, apiKey };
  } catch {
    return undefined;
  }
}

export function findMagpieCliBinary(homeDir = os.homedir()): string | undefined {
  const candidates = [
    path.join(homeDir, ".local", "bin", "magpie"),
    "/opt/homebrew/bin/magpie",
    "/usr/local/bin/magpie",
    "/Applications/magpie.app/Contents/MacOS/magpie",
    path.join(homeDir, "Applications", "magpie.app", "Contents", "MacOS", "magpie"),
  ];
  return candidates.find((candidate) => existsSync(candidate));
}

async function isTranslatePluginRegistered(homeDir = os.homedir()): Promise<boolean> {
  const pkgPath = path.join(homeDir, ".config", "magpie", "plugins", "package.json");
  const pluginsJson = path.join(homeDir, ".config", "magpie", "plugins.json");
  for (const candidate of [pkgPath, pluginsJson]) {
    if (!existsSync(candidate)) continue;
    try {
      const content = await readFile(candidate, "utf8");
      if (content.includes("magpie-agent-translate") || content.includes("translate.agent.js")) {
        return true;
      }
    } catch { /* ignore */ }
  }
  return false;
}

export async function probeMagpieStatus(homeDir = os.homedir()): Promise<MagpieStatus> {
  let rootUrl = "http://127.0.0.1:3425";
  const gatewayFile = path.join(homeDir, ".config", "magpie", "gateway.json");
  if (existsSync(gatewayFile)) {
    try {
      const gw = JSON.parse(await readFile(gatewayFile, "utf8")) as { addr?: string; url?: string };
      if (typeof gw.url === "string" && gw.url.startsWith("http")) {
        rootUrl = gw.url.replace(/\/+$/, "");
      } else if (typeof gw.addr === "string" && gw.addr.trim()) {
        rootUrl = `http://${gw.addr.trim()}`;
      }
    } catch { /* fallback to default 3425 */ }
  }

  const baseUrl = `${rootUrl}/v1`;
  const bridge = await readMagpieBridgeConnection(homeDir);
  const cliBinary = findMagpieCliBinary(homeDir);
  const pluginRegistered = await isTranslatePluginRegistered(homeDir);

  let running = false;
  let version: string | undefined;
  try {
    const helloRes = await fetch(`${rootUrl}/api/hello`, {
      headers: { "User-Agent": "translate-desktop" },
      signal: AbortSignal.timeout(2000),
    });
    if (helloRes.ok) {
      const data = await helloRes.json() as { name?: string; version?: string };
      if (data?.name === "magpie") {
        running = true;
        version = data.version;
      }
    }
  } catch {
    running = false;
  }

  let models: string[] = [];
  if (running) {
    try {
      const headers: Record<string, string> = { "User-Agent": "translate-desktop" };
      if (bridge?.apiKey) headers.Authorization = `Bearer ${bridge.apiKey}`;
      const modelsRes = await fetch(`${baseUrl}/models`, {
        headers,
        signal: AbortSignal.timeout(3000),
      });
      if (modelsRes.ok) {
        const payload = await modelsRes.json() as { data?: { id?: string }[] };
        models = [...new Set((payload.data ?? []).map((m) => m.id).filter((id): id is string => !!id))];
      }
    } catch {
      models = [];
    }
  }

  return {
    running,
    baseUrl: bridge?.baseUrl || baseUrl,
    version,
    models,
    cliAvailable: !!cliBinary,
    pluginRegistered,
    bridgeConnected: !!(bridge?.model && bridge?.baseUrl),
    bridgeModel: bridge?.model,
  };
}

export async function registerTranslateAgentInMagpie(pluginPath: string, homeDir = os.homedir()): Promise<MagpieStatus> {
  await ensureMagpieBridgeDir(homeDir);
  const cli = findMagpieCliBinary(homeDir);
  if (!cli) {
    throw new Error("未在 /Applications/magpie.app 找到 Magpie 命令行，请确认已安装 Magpie。");
  }
  await execFileAsync(cli, ["plugin", "add", pluginPath], { timeout: 25_000 });
  return probeMagpieStatus(homeDir);
}
