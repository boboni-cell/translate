const TRIAL_LIMIT_DEFAULT = 21_600;
const TRIAL_AI_DAILY_DEFAULT = 80;
const TRIAL_SEARCH_DAILY_DEFAULT = 60;
const TRIAL_AI_BASE_DEFAULT = "https://openrouter.ai/api/v1";
const TRIAL_AI_MODEL_DEFAULT = "upstage/solar-mini-4-5:free";
const SONIOX_MAX_SESSION_SECONDS = 18_000;
const KEY = "trial:";
const CONFIG = "config:status";

function response(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type, authorization, x-installation-id",
      "access-control-allow-methods": "GET, POST, OPTIONS",
    },
  });
}

function validInstallationId(value) {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{16,128}$/.test(value);
}

async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function trialEnabled(env) {
  const config = await env.TRIAL_KV.get(CONFIG, "json");
  return config?.enabled !== false;
}

async function readTrial(env, installationId) {
  const key = KEY + installationId;
  const existing = await env.TRIAL_KV.get(key, "json");
  return {
    key,
    record: {
      usedSeconds: Number(existing?.usedSeconds) || 0,
      activeLease: existing?.activeLease ?? null,
      updatedAt: Number(existing?.updatedAt) || 0,
    },
  };
}

async function settle(env, installationId) {
  const { key, record } = await readTrial(env, installationId);
  if (record.activeLease) {
    const elapsed = Math.max(0, (Date.now() - record.activeLease.startedAt) / 1000);
    record.usedSeconds += Math.min(record.activeLease.maxSessionSeconds, elapsed);
    record.activeLease = null;
    record.updatedAt = Date.now();
    await env.TRIAL_KV.put(key, JSON.stringify(record));
  }
  return record;
}

async function start(request, env) {
  if (!(await trialEnabled(env))) return response({ error: "试用已关闭。" }, 403);
  if (!env.SONIOX_API_KEY) return response({ error: "试用服务尚未配置语音 API 密钥。" }, 503);
  let body;
  try { body = await request.json(); } catch { return response({ error: "请求格式无效。" }, 400); }
  if (!validInstallationId(body.installationId)) return response({ error: "设备标识无效。" }, 400);

  const record = await settle(env, body.installationId);
  const limit = Number(env.TRIAL_LIMIT_SECONDS || TRIAL_LIMIT_DEFAULT);
  const remaining = Math.max(0, limit - record.usedSeconds);
  if (remaining < 1) return response({ error: "6 小时免费额度已用完。" }, 403);

  const leaseSeconds = Math.min(SONIOX_MAX_SESSION_SECONDS, Math.ceil(remaining));
  const leaseId = crypto.randomUUID();
  const reference = `trial_${(await digest(body.installationId)).slice(0, 32)}_${leaseId.slice(0, 8)}`;
  const sonioxResponse = await fetch("https://api.soniox.com/v1/auth/temporary-api-key", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.SONIOX_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      usage_type: "transcribe_websocket",
      expires_in_seconds: 120,
      single_use: true,
      max_session_duration_seconds: leaseSeconds,
      client_reference_id: reference,
    }),
  });
  if (!sonioxResponse.ok) {
    const detail = await sonioxResponse.text();
    console.error("Soniox temporary key error", sonioxResponse.status, detail.slice(0, 500));
    return response({ error: "无法创建试用语音凭证，请稍后重试。" }, 502);
  }
  const created = await sonioxResponse.json();
  record.activeLease = { leaseId, startedAt: Date.now(), maxSessionSeconds: leaseSeconds };
  record.updatedAt = Date.now();
  await env.TRIAL_KV.put(recordKey(body.installationId), JSON.stringify(record), { expirationTtl: 86400 * 30 });
  return response({
    key: created.api_key,
    leaseId,
    maxSessionSeconds: leaseSeconds,
    remainingSeconds: Math.max(0, remaining - leaseSeconds),
    trialLimitSeconds: limit,
  }, 201);
}

function recordKey(installationId) {
  return KEY + installationId;
}

async function end(request, env) {
  let body;
  try { body = await request.json(); } catch { return response({ error: "请求格式无效。" }, 400); }
  if (!validInstallationId(body.installationId) || typeof body.leaseId !== "string")
    return response({ error: "试用会话无效。" }, 400);
  const { record } = await readTrial(env, body.installationId);
  const lease = record.activeLease;
  if (!lease || lease.leaseId !== body.leaseId)
    return response({ remainingSeconds: Math.max(0, Number(env.TRIAL_LIMIT_SECONDS || TRIAL_LIMIT_DEFAULT) - record.usedSeconds) });
  const reported = Number(body.elapsedSeconds);
  const elapsed = Number.isFinite(reported) ? Math.max(0, reported) : (Date.now() - lease.startedAt) / 1000;
  record.usedSeconds += Math.min(lease.maxSessionSeconds, elapsed);
  record.activeLease = null;
  record.updatedAt = Date.now();
  await env.TRIAL_KV.put(recordKey(body.installationId), JSON.stringify(record), { expirationTtl: 86400 * 30 });
  return response({
    remainingSeconds: Math.max(0, Number(env.TRIAL_LIMIT_SECONDS || TRIAL_LIMIT_DEFAULT) - record.usedSeconds),
  });
}

async function status(url, env) {
  const installationId = url.searchParams.get("installationId");
  if (!validInstallationId(installationId)) return response({ error: "设备标识无效。" }, 400);
  const record = await readTrial(env, installationId);
  const rawActiveSeconds = record.activeLease
    ? Math.min(
        Number(record.activeLease.maxSessionSeconds),
        Math.max(0, (Date.now() - Number(record.activeLease.startedAt)) / 1000),
      )
    : 0;
  const activeSeconds = Number.isFinite(rawActiveSeconds) ? rawActiveSeconds : 0;
  const limit = Number(env.TRIAL_LIMIT_SECONDS || TRIAL_LIMIT_DEFAULT) || TRIAL_LIMIT_DEFAULT;
  const usedSeconds = Number(record.usedSeconds) || 0;
  return response({
    enabled: await trialEnabled(env),
    remainingSeconds: Math.max(0, limit - usedSeconds - activeSeconds),
    trialLimitSeconds: limit,
  });
}

async function admin(request, env) {
  if (!env.ADMIN_TOKEN || request.headers.get("authorization") !== `Bearer ${env.ADMIN_TOKEN}`)
    return response({ error: "unauthorized" }, 401);
  let body;
  try { body = await request.json(); } catch { return response({ error: "invalid request" }, 400); }
  if (typeof body.enabled !== "boolean") return response({ error: "enabled must be boolean" }, 400);
  await env.TRIAL_KV.put(CONFIG, JSON.stringify({ enabled: body.enabled, updatedAt: Date.now() }));
  return response({ enabled: body.enabled });
}

async function consumeDailyQuota(env, kind, installationId, limit) {
  const day = new Date().toISOString().slice(0, 10);
  const key = `quota:${kind}:${day}:${installationId}`;
  const current = Number(await env.TRIAL_KV.get(key)) || 0;
  if (current >= limit) return { allowed: false, remaining: 0 };
  const next = current + 1;
  await env.TRIAL_KV.put(key, String(next), { expirationTtl: 86400 * 2 });
  return { allowed: true, remaining: Math.max(0, limit - next) };
}

async function aiModels(env) {
  const model = (env.TRIAL_AI_MODEL || TRIAL_AI_MODEL_DEFAULT).trim();
  return response({
    data: [{ id: model }],
    configured: Boolean(env.TRIAL_AI_API_KEY),
  });
}

async function aiChat(request, env) {
  if (!(await trialEnabled(env))) return response({ error: "试用已关闭。" }, 403);
  if (!env.TRIAL_AI_API_KEY) {
    return response({ error: "试用 AI 服务暂未配置，请在「AI 模型设置」中切换为自己的厂商 API Key。" }, 503);
  }
  let body;
  try { body = await request.json(); } catch { return response({ error: "请求格式无效。" }, 400); }
  const installationId = request.headers.get("x-installation-id") || body?.installationId;
  if (!validInstallationId(installationId)) return response({ error: "设备标识无效。" }, 400);
  if (!Array.isArray(body?.messages) || body.messages.length === 0 || body.messages.length > 32) {
    return response({ error: "对话消息格式无效。" }, 400);
  }

  const limit = Number(env.TRIAL_AI_DAILY_LIMIT || TRIAL_AI_DAILY_DEFAULT) || TRIAL_AI_DAILY_DEFAULT;
  const quota = await consumeDailyQuota(env, "ai", installationId, limit);
  if (!quota.allowed) {
    return response({ error: "今日免费试用 AI 次数已用完，可在「AI 模型设置」中填写自己的 API Key 继续使用。" }, 429);
  }

  const baseUrl = (env.TRIAL_AI_BASE_URL || TRIAL_AI_BASE_DEFAULT).replace(/\/+$/, "");
  const model = (env.TRIAL_AI_MODEL || TRIAL_AI_MODEL_DEFAULT).trim();
  const stream = Boolean(body.stream);
  const basePayload = {
    model,
    messages: body.messages,
    temperature: typeof body.temperature === "number" ? body.temperature : 0.2,
    stream,
  };
  const useReasoningOff = !stream && body.disableReasoning !== false && /openrouter\.ai|nousresearch\.com/i.test(baseUrl);
  const headers = {
    "content-type": "application/json",
    authorization: `Bearer ${env.TRIAL_AI_API_KEY}`,
  };
  let upstream = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify(useReasoningOff ? { ...basePayload, reasoning: { effort: "none", exclude: true } } : basePayload),
  });
  if (!upstream.ok && useReasoningOff && (upstream.status === 400 || upstream.status === 422)) {
    upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(basePayload),
    });
  }
  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => "");
    console.error("Trial AI upstream error", upstream.status, detail.slice(0, 400));
    return response({ error: `试用 AI 服务暂时不可用（${upstream.status}），请稍后重试或切换为自己的 API Key。` }, 502);
  }
  if (stream && upstream.body) {
    return new Response(upstream.body, {
      status: 200,
      headers: {
        "content-type": upstream.headers.get("content-type") || "text/event-stream; charset=utf-8",
        "cache-control": "no-store",
        "access-control-allow-origin": "*",
        "x-trial-remaining": String(quota.remaining),
      },
    });
  }
  const data = await upstream.json();
  return response(data, 200);
}

async function webSearch(request, env) {
  if (!(await trialEnabled(env))) return response({ error: "试用已关闭。" }, 403);
  if (!env.TRIAL_TAVILY_API_KEY) {
    return response({ error: "试用联网搜索暂未配置。" }, 503);
  }
  let body;
  try { body = await request.json(); } catch { return response({ error: "请求格式无效。" }, 400); }
  const installationId = request.headers.get("x-installation-id") || body?.installationId;
  if (!validInstallationId(installationId)) return response({ error: "设备标识无效。" }, 400);
  const query = typeof body?.query === "string" ? body.query.trim().slice(0, 180) : "";
  if (!query) return response({ error: "搜索关键词不能为空。" }, 400);

  const limit = Number(env.TRIAL_SEARCH_DAILY_LIMIT || TRIAL_SEARCH_DAILY_DEFAULT) || TRIAL_SEARCH_DAILY_DEFAULT;
  const quota = await consumeDailyQuota(env, "search", installationId, limit);
  if (!quota.allowed) {
    return response({ error: "今日免费联网查证次数已用完，可在设置中填入免费 Tavily Key。" }, 429);
  }

  const maxResults = Math.min(8, Math.max(1, Number(body.maxResults) || 5));
  const searchDepth = body.searchDepth === "advanced" ? "advanced" : "basic";
  // 品牌方会议模式：客户端可传入限定域名（最多 60 个，只接受合法域名），转给 Tavily 的 include_domains。
  const includeDomains = Array.isArray(body.includeDomains)
    ? body.includeDomains
        .filter((d) => typeof d === "string" && /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i.test(d) && d.length <= 253)
        .slice(0, 60)
    : [];
  const upstream = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      api_key: env.TRIAL_TAVILY_API_KEY,
      query,
      max_results: maxResults,
      search_depth: searchDepth,
      include_answer: false,
      include_raw_content: false,
      ...(includeDomains.length ? { include_domains: includeDomains } : {}),
    }),
  });
  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => "");
    console.error("Trial Tavily error", upstream.status, detail.slice(0, 300));
    return response({ error: `试用搜索服务暂时不可用（${upstream.status}）。` }, 502);
  }
  const data = await upstream.json();
  return response({ results: data.results ?? [], remaining: quota.remaining }, 200);
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return response({});
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/v1/start") return start(request, env);
    if (request.method === "POST" && url.pathname === "/v1/end") return end(request, env);
    if (request.method === "GET" && url.pathname === "/v1/status") return status(url, env);
    if (request.method === "GET" && url.pathname === "/v1/ai/models") return aiModels(env);
    if (request.method === "POST" && url.pathname === "/v1/ai/chat") return aiChat(request, env);
    if (request.method === "POST" && url.pathname === "/v1/search") return webSearch(request, env);
    if (request.method === "POST" && url.pathname === "/admin/status") return admin(request, env);
    return response({ error: "not found" }, 404);
  },
};
