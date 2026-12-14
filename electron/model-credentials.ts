import type { AIModelQuery } from "./types.js";

type ModelEndpoint = Pick<AIModelQuery, "aiProvider" | "aiBaseUrl">;
const endpoint = (value: string) => value.trim().replace(/\/+$/, "");

export function sameModelEndpoint(current: ModelEndpoint, saved: ModelEndpoint): boolean {
  const address = endpoint(current.aiBaseUrl);
  return Boolean(address) && current.aiProvider === saved.aiProvider && address === endpoint(saved.aiBaseUrl);
}

export function modelKeyForEndpoint(current: AIModelQuery, saved: AIModelQuery): string {
  if (current.aiProvider === "trial" || current.aiProvider === "ollama") return "";
  return current.aiApiKey.trim() || (sameModelEndpoint(current, saved) ? saved.aiApiKey : "");
}
