import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AIProvider, HermesProfileSummary } from "./types.js";

export interface ResolvedHermesProfile {
  summary: HermesProfileSummary;
  apiKey: string;
}

export function parseDotEnv(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const cleaned = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eq = cleaned.indexOf("=");
    if (eq <= 0) continue;
    const key = cleaned.slice(0, eq).trim();
    const val = cleaned
      .slice(eq + 1)
      .trim()
      .replace(/^(['"])(.*)\1$/, "$2");
    if (key && val) result[key] = val;
  }
  return result;
}

function readYamlScalar(yaml: string, section: string, key: string): string | undefined {
  const sectionRegex = new RegExp(`^${section}:\\s*$`, "m");
  const match = sectionRegex.exec(yaml);
  if (!match) return undefined;
  const rest = yaml.slice(match.index + match[0].length);
  for (const line of rest.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s+/.test(line)) break;
    const kv = line.match(new RegExp(`^\\s{2}${key}:\\s*(.+?)\\s*$`));
    if (kv) return kv[1].replace(/^(['"])(.*)\1$/, "$2").trim();
  }
  return undefined;
}

export function hasLocalHermes(homeDir = os.homedir()): boolean {
  const dir = path.join(homeDir, ".hermes");
  return existsSync(path.join(dir, "config.yaml")) || existsSync(path.join(dir, ".env"));
}

export async function discoverTavilyKeyFromEnv(appEnvFile?: string, homeDir = os.homedir()): Promise<string> {
  const direct = process.env.TAVILY_API_KEY?.trim();
  if (direct) return direct;

  if (appEnvFile && existsSync(appEnvFile)) {
    try {
      const parsed = parseDotEnv(await readFile(appEnvFile, "utf8"));
      if (parsed.TAVILY_API_KEY) return parsed.TAVILY_API_KEY;
    } catch { /* ignore */ }
  }

  const hermesEnv = path.join(homeDir, ".hermes", ".env");
  if (existsSync(hermesEnv)) {
    try {
      const parsed = parseDotEnv(await readFile(hermesEnv, "utf8"));
      if (parsed.TAVILY_API_KEY) return parsed.TAVILY_API_KEY;
    } catch { /* ignore */ }
  }
  return "";
}

export async function discoverHermesProfiles(homeDir = os.homedir()): Promise<ResolvedHermesProfile[]> {
  const hermesDir = path.join(homeDir, ".hermes");
  const configFile = path.join(hermesDir, "config.yaml");
  const envFile = path.join(hermesDir, ".env");
  const authFile = path.join(hermesDir, "auth.json");

  let configYaml = "";
  let envVars: Record<string, string> = {};
  let authJson: Record<string, any> = {};

  if (existsSync(configFile)) {
    try { configYaml = await readFile(configFile, "utf8"); } catch { /* ignore */ }
  }
  if (existsSync(envFile)) {
    try { envVars = parseDotEnv(await readFile(envFile, "utf8")); } catch { /* ignore */ }
  }
  if (existsSync(authFile)) {
    try { authJson = JSON.parse(await readFile(authFile, "utf8")) as Record<string, any>; } catch { /* ignore */ }
  }

  const profiles: ResolvedHermesProfile[] = [];
  const add = (
    id: string,
    label: string,
    provider: AIProvider,
    baseUrl: string,
    model: string,
    apiKey: string,
    source: string,
  ) => {
    if (!model || !baseUrl) return;
    if (provider !== "ollama" && !apiKey) return;
    if (profiles.some((p) => p.summary.id === id)) return;
    profiles.push({
      summary: { id, label, provider, baseUrl, model, source },
      apiKey,
    });
  };

  // 1. Hermes active default model (e.g. Nous / Solar-mini or configured default)
  const defaultModel = readYamlScalar(configYaml, "model", "default");
  const defaultProvider = readYamlScalar(configYaml, "model", "provider");
  const defaultBaseUrl = readYamlScalar(configYaml, "model", "base_url");

  if (defaultProvider === "nous") {
    const nousAuth = authJson?.providers?.nous;
    const nousKey = (typeof nousAuth?.agent_key === "string" && nousAuth.agent_key.trim())
      || (typeof nousAuth?.access_token === "string" && nousAuth.access_token.trim())
      || "";
    const nousUrl = (typeof nousAuth?.inference_base_url === "string" && nousAuth.inference_base_url.trim())
      || defaultBaseUrl
      || "https://inference-api.nousresearch.com/v1";
    add(
      "hermes-default-solar",
      `Hermes 默认 · ${defaultModel || "upstage/solar-mini-4-5:free"}`,
      "compatible",
      nousUrl.replace(/\/+$/, ""),
      defaultModel || "upstage/solar-mini-4-5:free",
      nousKey,
      "Hermes Auth (Nous)",
    );
  }

  // 2. OpenRouter from Hermes .env
  if (envVars.OPENROUTER_API_KEY) {
    const orRef = configYaml.match(/provider:\s*openrouter\s*\r?\n\s*model:\s*([^\r\n#]+)/)?.[1]?.trim().replace(/^(['"])(.*)\1$/, "$2");
    const openRouterModel = orRef || "openai/gpt-4.1-mini";
    add(
      "hermes-openrouter-solar",
      `Hermes OpenRouter · ${openRouterModel}`,
      "compatible",
      "https://openrouter.ai/api/v1",
      openRouterModel,
      envVars.OPENROUTER_API_KEY,
      "Hermes .env (OpenRouter)",
    );
  }

  // 3. DeepSeek from Hermes .env
  const deepseekKey = envVars.HERMES_CUSTOM_DEEPSEEK_API_KEY || envVars.DEEPSEEK_API_KEY || "";
  if (deepseekKey) {
    const dsBase = (envVars.DEEPSEEK_BASE_URL || "https://api.deepseek.com/v1").replace(/\/+$/, "");
    const normalizedDsBase = dsBase.endsWith("/v1") ? dsBase : `${dsBase}/v1`;
    add(
      "hermes-deepseek",
      "Hermes DeepSeek · deepseek-chat",
      "compatible",
      normalizedDsBase,
      "deepseek-chat",
      deepseekKey,
      "Hermes .env (DeepSeek)",
    );
  }

  // 4. Google Gemini OpenAI-compatible endpoint from Hermes .env
  if (envVars.GEMINI_API_KEY) {
    const geminiModel = configYaml.match(/gemini-[a-z0-9.-]+/i)?.[0] || "gemini-2.5-flash";
    add(
      "hermes-gemini",
      `Hermes Gemini · ${geminiModel}`,
      "compatible",
      "https://generativelanguage.googleapis.com/v1beta/openai",
      geminiModel,
      envVars.GEMINI_API_KEY,
      "Hermes .env (Gemini)",
    );
  }

  // 5. OpenAI from Hermes .env
  if (envVars.OPENAI_API_KEY) {
    add(
      "hermes-openai",
      "Hermes OpenAI · gpt-4.1-mini",
      "compatible",
      "https://api.openai.com/v1",
      "gpt-4.1-mini",
      envVars.OPENAI_API_KEY,
      "Hermes .env (OpenAI)",
    );
  }

  // 6. Local Magpie Gateway — only add when Magpie actually has enabled models
  const magpieMatch = configYaml.match(/magpie:[\s\S]{0,300}?base_url:\s*(http:\/\/127\.0\.0\.1:\d+\/v1)/);
  const magpieKeyMatch = configYaml.match(/magpie:[\s\S]{0,200}?api_key:\s*([^\r\n]+)/);
  if (magpieMatch?.[1]) {
    const mKey = magpieKeyMatch?.[1]?.replace(/^(['"])(.*)\1$/, "$2").trim() || "magpie";
    try {
      const mRes = await fetch(`${magpieMatch[1]}/models`, {
        headers: { Authorization: `Bearer ${mKey}`, "User-Agent": "translate-desktop" },
        signal: AbortSignal.timeout(1500),
      });
      if (mRes.ok) {
        const payload = await mRes.json() as { data?: { id?: string }[] };
        const firstModel = payload.data?.map((m) => m.id).find((id): id is string => !!id);
        if (firstModel) {
          add(
            "hermes-magpie-local",
            `Hermes Magpie 本地网关 · ${firstModel}`,
            "compatible",
            magpieMatch[1],
            firstModel,
            mKey,
            "Hermes 本地网关",
          );
        }
      }
    } catch { /* Magpie not reachable or no models enabled */ }
  }

  // 7. Local Ollama — dynamically query actual installed models instead of hardcoding a stale tag
  try {
    const oRes = await fetch("http://127.0.0.1:11434/api/tags", { signal: AbortSignal.timeout(1500) });
    if (oRes.ok) {
      const data = await oRes.json() as { models?: { name?: string; model?: string }[] };
      const installed = (data.models ?? []).map((m) => m.name ?? m.model).filter((m): m is string => !!m);
      if (installed.length > 0) {
        const modelName = installed[0];
        const shortLabel = modelName.includes("/") ? modelName.split("/").pop()! : modelName;
        add(
          "hermes-local-ollama",
          `本机 Ollama · ${shortLabel}`,
          "ollama",
          "http://127.0.0.1:11434/v1",
          modelName,
          "",
          "本地 Ollama",
        );
      }
    }
  } catch { /* Ollama not running */ }

  return profiles;
}
