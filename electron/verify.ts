import { randomUUID } from "node:crypto";
import { requestAIText } from "./ai.js";
import { TRIAL_SERVER_URL, trialInstallationId } from "./trial.js";
import { DEFAULT_SCOPED_SOURCES } from "./scoped-sources.js";
import type {
  AutoVerifyGateRequest,
  AutoVerifyGateResponse,
  Settings,
  ScopedSourceEntry,
  SourceScope,
  VerifyCardResult,
  VerifyCategory,
  VerifyDepth,
  VerifyFollowUpRequest,
  VerifyFollowUpResponse,
  VerifyPriceInfo,
  VerifyRequest,
  VerifySource,
  VerifyStatus,
} from "./types.js";

const OFFICIAL_DOMAIN_SUFFIXES = [
  ".gov",
  ".gov.cn",
  ".go.kr",
  ".go.jp",
  ".gov.uk",
  ".gov.sg",
  ".gov.au",
  ".gov.hk",
  ".gov.tw",
  ".europa.eu",
  ".mil",
  ".int",
];

const OFFICIAL_EXACT_OR_SUBDOMAINS = [
  // Korea public / regulatory / statutory institutions
  "gov.kr",
  "law.go.kr",
  "kisa.or.kr",
  "kotra.or.kr",
  "bok.or.kr",
  "fss.or.kr",
  "nhis.or.kr",
  "nps.or.kr",
  "kcomwel.or.kr",
  "kised.or.kr",
  "kca.go.kr",
  "pipc.go.kr",
  "kcc.go.kr",
  "ftc.go.kr",
  "mfds.go.kr",
  "customs.go.kr",
  "nts.go.kr",
  "kipo.go.kr",
  "hikorea.go.kr",
  "bizinfo.go.kr",
  "k-startup.go.kr",
  // Official major platform policy / help / developer centers
  "support.google.com",
  "policies.google.com",
  "developers.google.com",
  "cloud.google.com",
  "developer.apple.com",
  "support.apple.com",
  "help.naver.com",
  "developers.naver.com",
  "policy.naver.com",
  "sell.smartstore.naver.com",
  "smartstore.naver.com",
  "cs.kakao.com",
  "developers.kakao.com",
  "business.kakao.com",
  "wing.coupang.com",
  "marketplace.coupang.com",
  "seller.coupang.com",
  "developers.weixin.qq.com",
  "open.weixin.qq.com",
  "mp.weixin.qq.com",
  "kf.qq.com",
  "open.douyin.com",
  "school.jinritemai.com",
  "fxg.jinritemai.com",
  "rulechannel.alibaba.com",
  "rule.alibaba.com",
  "open.taobao.com",
  "creator.xiaohongshu.com",
  "ark.xiaohongshu.com",
  "docs.github.com",
  "docs.stripe.com",
  "stripe.com",
  "help.shopify.com",
  "shopify.dev",
  "aws.amazon.com",
  "learn.microsoft.com",
  "who.int",
  "wto.org",
  "oecd.org",
  "iso.org",
  "w3.org",
];

export function extractDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function isOfficialSource(rawUrl: string): boolean {
  const domain = extractDomain(rawUrl);
  if (!domain) return false;
  if (OFFICIAL_DOMAIN_SUFFIXES.some((suffix) => domain === suffix.slice(1) || domain.endsWith(suffix))) {
    return true;
  }
  return OFFICIAL_EXACT_OR_SUBDOMAINS.some((host) => domain === host || domain.endsWith(`.${host}`));
}

export { DEFAULT_SCOPED_SOURCES };

const DOMAIN_PATTERN = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;

function matchesDomain(domain: string, host: string): boolean {
  return domain === host || domain.endsWith(`.${host}`);
}

/** 把用户输入的网址或域名整理成干净的域名；无效时返回空字符串。 */
export function normalizeDomainInput(raw: string): string {
  let text = raw.trim().toLowerCase();
  if (!text) return "";
  if (!/^[a-z]+:\/\//.test(text)) text = `https://${text}`;
  const domain = extractDomain(text);
  return DOMAIN_PATTERN.test(domain) ? domain : "";
}

/** 整理用户编辑的来源列表；空列表或无效输入时回到默认列表。 */
export function normalizeScopedSources(raw?: unknown): ScopedSourceEntry[] {
  if (!Array.isArray(raw)) return DEFAULT_SCOPED_SOURCES.map((entry) => ({ ...entry }));
  const seen = new Set<string>();
  const output: ScopedSourceEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Partial<ScopedSourceEntry>;
    const domain = typeof entry.domain === "string" ? normalizeDomainInput(entry.domain) : "";
    if (!domain || seen.has(domain)) continue;
    seen.add(domain);
    const label = typeof entry.label === "string" && entry.label.trim() ? entry.label.trim().slice(0, 24) : domain;
    output.push({ label, domain, role: entry.role === "official" ? "official" : "community" });
    if (output.length >= 60) break;
  }
  return output;
}

export function normalizeSourceScope(raw?: Partial<SourceScope> | null): SourceScope | undefined {
  if (!raw || raw.mode !== "brand") return undefined;
  const brandDomains = Array.isArray(raw.brandDomains)
    ? [...new Set(raw.brandDomains.filter((d): d is string => typeof d === "string").map(normalizeDomainInput).filter(Boolean))].slice(0, 5)
    : [];
  const brandName = typeof raw.brandName === "string" ? raw.brandName.trim().slice(0, 60) : "";
  return { mode: "brand", brandDomains, ...(brandName ? { brandName } : {}) };
}

/** 本场可搜索的全部来源：用户列表 + 本场品牌官网（官网优先）。 */
export function scopeEntries(scope: SourceScope, sources: ScopedSourceEntry[]): ScopedSourceEntry[] {
  return [
    ...scope.brandDomains.map((domain) => ({ label: "品牌官网", domain, role: "official" as const })),
    ...sources,
  ];
}

/** 找出链接对应的来源条目（最长域名优先）；不在范围内返回 undefined。 */
export function classifyScopedSource(rawUrl: string, entries: ScopedSourceEntry[]): ScopedSourceEntry | undefined {
  const domain = extractDomain(rawUrl);
  if (!domain) return undefined;
  let best: ScopedSourceEntry | undefined;
  for (const entry of entries) {
    if (matchesDomain(domain, entry.domain) && (!best || entry.domain.length > best.domain.length)) best = entry;
  }
  return best;
}

/** 只保留范围内的来源，并标上来源名与类别。官方依据类来源同时算作 official。 */
export function filterSourcesToScope(sources: VerifySource[], entries: ScopedSourceEntry[]): VerifySource[] {
  return sources.flatMap((source) => {
    const entry = classifyScopedSource(source.url, entries);
    if (!entry) return [];
    return [{
      ...source,
      sourceLabel: entry.label,
      sourceRole: entry.role,
      official: source.official || entry.role === "official",
    }];
  });
}

export function extractJsonObject<T = Record<string, unknown>>(raw: string): T | undefined {
  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi, "")
    .trim();
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as T;
  } catch {
    // Try extracting the outermost balanced JSON object.
  }
  const start = cleaned.indexOf("{");
  if (start < 0) return undefined;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "\"") inString = false;
      continue;
    }
    if (ch === "\"") inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(cleaned.slice(start, i + 1)) as unknown;
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as T;
        } catch {
          return undefined;
        }
      }
    }
  }
  return undefined;
}

/**
 * Ensures web queries ONLY send minimal, anonymized keywords — never file paths, emails,
 * phone numbers, full meeting sentences, or folder contents.
 */
export function sanitizeSearchQuery(raw: string): string {
  const siteMatch = raw.match(/\bsite:[a-z0-9.-]+\b/i)?.[0] ?? "";
  const cleaned = raw
    .replace(/\bsite:[a-z0-9.-]+\b/gi, " ")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, " ")
    .replace(/(?:\/Users\/|\/Volumes\/|[A-Za-z]:\\)\S+/g, " ")
    .replace(/\b(?:\+?\d[\d\s-]{7,}\d)\b/g, " ")
    .replace(/["'“”‘’《》【】\[\]()（）{}<>]/g, " ")
    .replace(/[，。！？、；：,.!?;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const tokens = cleaned.split(" ").filter(Boolean).slice(0, 8);
  const base = tokens.join(" ").slice(0, 72).trim();
  return siteMatch ? `${base} ${siteMatch}`.trim() : base;
}

function normalizeUrl(raw: string): string | undefined {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function unwrapDuckDuckGoUrl(href: string): string | undefined {
  const cleaned = decodeHtmlEntities(href);
  if (cleaned.startsWith("//")) return unwrapDuckDuckGoUrl(`https:${cleaned}`);
  try {
    const parsed = new URL(cleaned, "https://html.duckduckgo.com");
    const uddg = parsed.searchParams.get("uddg");
    if (uddg) return normalizeUrl(uddg);
    if (parsed.hostname.endsWith("duckduckgo.com")) return undefined;
    return normalizeUrl(parsed.href);
  } catch {
    return undefined;
  }
}

export function parseDuckDuckGoHtml(html: string, limit = 6): VerifySource[] {
  const results: VerifySource[] = [];
  const seen = new Set<string>();
  const linkRegex = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRegex = /<(?:a|div)[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div)>/gi;

  const links: { url: string; title: string; index: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null) {
    const url = unwrapDuckDuckGoUrl(match[1]);
    const title = decodeHtmlEntities(match[2]);
    if (url && title && !seen.has(url)) {
      seen.add(url);
      links.push({ url, title, index: match.index });
    }
  }

  const snippets: { text: string; index: number }[] = [];
  while ((match = snippetRegex.exec(html)) !== null) {
    snippets.push({ text: decodeHtmlEntities(match[1]), index: match.index });
  }

  const now = Date.now();
  for (let i = 0; i < links.length && results.length < limit; i++) {
    const item = links[i];
    const nextIndex = links[i + 1]?.index ?? html.length;
    const snippet = snippets.find((s) => s.index > item.index && s.index < nextIndex)?.text ?? "";
    const domain = extractDomain(item.url);
    results.push({
      title: item.title.slice(0, 180),
      url: item.url,
      domain,
      snippet: snippet.slice(0, 420),
      official: isOfficialSource(item.url),
      fetchedAt: now,
    });
  }
  return results;
}

async function searchWithTavily(
  query: string,
  apiKey: string,
  limit: number,
  searchDepth: "basic" | "advanced" = "basic",
  signal?: AbortSignal,
  includeDomains?: string[],
): Promise<VerifySource[]> {
  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: limit,
      search_depth: searchDepth,
      include_answer: false,
      include_raw_content: false,
      ...(includeDomains?.length ? { include_domains: includeDomains } : {}),
    }),
  });
  if (!response.ok) throw new Error(`Tavily 搜索失败（${response.status}）`);
  const data = await response.json() as { results?: { title?: string; url?: string; content?: string }[] };
  const now = Date.now();
  return (data.results ?? []).flatMap((item): VerifySource[] => {
    const url = item.url ? normalizeUrl(item.url) : undefined;
    if (!url) return [];
    return [{
      title: (item.title ?? url).trim().slice(0, 180),
      url,
      domain: extractDomain(url),
      snippet: (item.content ?? "").trim().slice(0, 520),
      official: isOfficialSource(url),
      fetchedAt: now,
    }];
  });
}

async function searchWithBrave(query: string, apiKey: string, limit: number, signal?: AbortSignal): Promise<VerifySource[]> {
  const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${limit}`;
  const response = await fetch(url, {
    headers: { Accept: "application/json", "X-Subscription-Token": apiKey },
    signal,
  });
  if (!response.ok) throw new Error(`Brave 搜索失败（${response.status}）`);
  const data = await response.json() as { web?: { results?: { title?: string; url?: string; description?: string }[] } };
  const now = Date.now();
  return (data.web?.results ?? []).flatMap((item): VerifySource[] => {
    const normalized = item.url ? normalizeUrl(item.url) : undefined;
    if (!normalized) return [];
    return [{
      title: (item.title ?? normalized).trim().slice(0, 180),
      url: normalized,
      domain: extractDomain(normalized),
      snippet: (item.description ?? "").trim().slice(0, 500),
      official: isOfficialSource(normalized),
      fetchedAt: now,
    }];
  });
}

async function searchWithSerper(query: string, apiKey: string, limit: number, signal?: AbortSignal): Promise<VerifySource[]> {
  const response = await fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-KEY": apiKey },
    signal,
    body: JSON.stringify({ q: query, num: limit }),
  });
  if (!response.ok) throw new Error(`Serper 搜索失败（${response.status}）`);
  const data = await response.json() as { organic?: { title?: string; link?: string; snippet?: string }[] };
  const now = Date.now();
  return (data.organic ?? []).flatMap((item): VerifySource[] => {
    const normalized = item.link ? normalizeUrl(item.link) : undefined;
    if (!normalized) return [];
    return [{
      title: (item.title ?? normalized).trim().slice(0, 180),
      url: normalized,
      domain: extractDomain(normalized),
      snippet: (item.snippet ?? "").trim().slice(0, 500),
      official: isOfficialSource(normalized),
      fetchedAt: now,
    }];
  });
}

async function searchWithDuckDuckGo(query: string, limit: number, signal?: AbortSignal): Promise<VerifySource[]> {
  const response = await fetch("https://html.duckduckgo.com/html/", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    },
    body: new URLSearchParams({ q: query }).toString(),
    signal,
  });
  if (!response.ok) throw new Error(`网页搜索请求失败（${response.status}）`);
  return parseDuckDuckGoHtml(await response.text(), limit);
}

async function searchWikipedia(query: string, lang: "zh" | "ko" | "en", limit: number, signal?: AbortSignal): Promise<VerifySource[]> {
  const url = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=${limit}&format=json&utf8=1`;
  const response = await fetch(url, {
    headers: { "User-Agent": "TranslateVerifyBot/0.1 (local desktop assistant)" },
    signal,
  });
  if (!response.ok) return [];
  const data = await response.json() as { query?: { search?: { title?: string; snippet?: string }[] } };
  const now = Date.now();
  return (data.query?.search ?? []).flatMap((item): VerifySource[] => {
    if (!item.title) return [];
    const pageUrl = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, "_"))}`;
    return [{
      title: `${item.title} - Wikipedia`,
      url: pageUrl,
      domain: `${lang}.wikipedia.org`,
      snippet: decodeHtmlEntities(item.snippet ?? "").slice(0, 420),
      official: false,
      fetchedAt: now,
    }];
  });
}

async function searchWithTrialProxy(
  query: string,
  limit: number,
  searchDepth: "basic" | "advanced",
  signal?: AbortSignal,
  includeDomains?: string[],
): Promise<VerifySource[]> {
  const response = await fetch(`${TRIAL_SERVER_URL}/v1/search`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Installation-Id": trialInstallationId(),
    },
    signal,
    body: JSON.stringify({ query, maxResults: limit, searchDepth, ...(includeDomains?.length ? { includeDomains } : {}) }),
  });
  if (!response.ok) return [];
  const data = await response.json() as {
    results?: { title?: string; url?: string; content?: string }[];
  };
  const now = Date.now();
  return (data.results ?? []).flatMap((item): VerifySource[] => {
    const url = item.url ? normalizeUrl(item.url) : undefined;
    if (!url) return [];
    return [{
      title: (item.title ?? url).trim().slice(0, 180),
      url,
      domain: extractDomain(url),
      snippet: (item.content ?? "").trim().slice(0, 520),
      official: isOfficialSource(url),
      fetchedAt: now,
    }];
  });
}

/** 去掉被其它条目覆盖的子域名，得到搜索时用的最少域名集合。 */
export function rootDomains(entries: ScopedSourceEntry[]): string[] {
  const domains = [...new Set(entries.map((e) => e.domain))];
  return domains.filter((domain) => !domains.some((other) => other !== domain && matchesDomain(domain, other)));
}

/** 非 Tavily 引擎用的 site: 组合搜索词（Google / Brave / DuckDuckGo 都支持 OR）。 */
export function buildScopedSiteQuery(baseQuery: string, entries: ScopedSourceEntry[]): string {
  const sites = rootDomains(entries).slice(0, 12);
  return `${baseQuery} (${sites.map((d) => `site:${d}`).join(" OR ")})`;
}

/** 按来源名轮流取结果，避免某一个平台（例如 Naver 博客）占满所有名额；官方依据优先。 */
export function balanceSourcesByLabel(sources: VerifySource[], limit: number): VerifySource[] {
  const ordered = [...sources.filter((s) => s.sourceRole === "official"), ...sources.filter((s) => s.sourceRole !== "official")];
  const buckets = new Map<string, VerifySource[]>();
  for (const source of ordered) {
    const key = source.sourceLabel ?? source.domain;
    buckets.set(key, [...(buckets.get(key) ?? []), source]);
  }
  const lists = [...buckets.values()];
  const output: VerifySource[] = [];
  for (let round = 0; output.length < limit && lists.some((list) => list.length > round); round++) {
    for (const list of lists) {
      if (list[round] && output.length < limit) output.push(list[round]);
    }
  }
  return output;
}

async function searchWebScoped(
  query: string,
  settings: Pick<Settings, "searchProvider" | "searchApiKey" | "scopedSources">,
  scope: SourceScope,
  limit: number,
  tavilyDepth: "basic" | "advanced",
  signal: AbortSignal,
): Promise<VerifySource[]> {
  // 已有的 site: 提示（例如政策补查的 site:go.kr）在限定模式下不适用，去掉后用平台范围重搜。
  const base = query.replace(/\bsite:[a-z0-9.-]+\b/gi, " ").replace(/\s+/g, " ").trim();
  if (!base) return [];
  const entries = scopeEntries(scope, normalizeScopedSources(settings.scopedSources));
  if (!entries.length) return [];
  const includeDomains = rootDomains(entries);
  const siteQuery = buildScopedSiteQuery(base, entries);
  const fetchLimit = Math.min(10, Math.max(limit * 2, 8));
  const finish = (raw: VerifySource[]) => balanceSourcesByLabel(filterSourcesToScope(dedupeSources(raw), entries), limit);
  const provider = settings.searchProvider ?? "auto";
  const key = (settings.searchApiKey?.trim() || process.env.TAVILY_API_KEY?.trim() || "");

  if (key) {
    if (provider === "tavily" || (provider === "auto" && key.startsWith("tvly-"))) {
      return finish(await searchWithTavily(base, key, fetchLimit, tavilyDepth, signal, includeDomains));
    }
    if (provider === "brave") return finish(await searchWithBrave(siteQuery, key, fetchLimit, signal));
    if (provider === "serper") return finish(await searchWithSerper(siteQuery, key, fetchLimit, signal));
    if (provider === "auto") {
      try {
        const results = finish(await searchWithTavily(base, key, fetchLimit, tavilyDepth, signal, includeDomains));
        if (results.length) return results;
      } catch { /* fallback */ }
    }
  }

  let results: VerifySource[] = [];
  try {
    results = finish(await searchWithTrialProxy(base, fetchLimit, tavilyDepth, signal, includeDomains));
  } catch {
    results = [];
  }
  if (!results.length) {
    try {
      results = finish(await searchWithDuckDuckGo(siteQuery, fetchLimit, signal));
    } catch {
      results = [];
    }
  }
  // 限定模式下不回退到 Wikipedia 或全网，查不到就如实返回空，由卡片提供「扩大到全网」。
  return results;
}

export async function searchWeb(
  rawQuery: string,
  settings: Pick<Settings, "searchProvider" | "searchApiKey" | "scopedSources">,
  options: { limit?: number; category?: VerifyCategory; depth?: VerifyDepth; signal?: AbortSignal; scope?: SourceScope } = {},
): Promise<VerifySource[]> {
  const query = sanitizeSearchQuery(rawQuery);
  if (!query) return [];
  const limit = options.limit ?? 5;
  const tavilyDepth = options.depth === "strong" ? "advanced" : "basic";
  const deadline = AbortSignal.timeout(15_000);
  const signal = options.signal ? AbortSignal.any([deadline, options.signal]) : deadline;
  const scope = normalizeSourceScope(options.scope);
  if (scope) return searchWebScoped(query, settings, scope, limit, tavilyDepth, signal);
  const provider = settings.searchProvider ?? "auto";
  const key = (settings.searchApiKey?.trim() || process.env.TAVILY_API_KEY?.trim() || "");

  if (key) {
    if (provider === "tavily" || (provider === "auto" && key.startsWith("tvly-"))) {
      return searchWithTavily(query, key, limit, tavilyDepth, signal);
    }
    if (provider === "brave") {
      return searchWithBrave(query, key, limit, signal);
    }
    if (provider === "serper") {
      return searchWithSerper(query, key, limit, signal);
    }
    if (provider === "auto") {
      try { return await searchWithTavily(query, key, limit, tavilyDepth, signal); } catch { /* fallback */ }
    }
  }

  let results: VerifySource[] = [];
  try {
    results = await searchWithTrialProxy(query, limit, tavilyDepth, signal);
  } catch {
    results = [];
  }
  if (!results.length) {
    try {
      results = await searchWithDuckDuckGo(query, limit, signal);
    } catch {
      results = [];
    }
  }
  if (!results.length && options.category === "knowledge") {
    const lang = /\p{Script=Hangul}/u.test(query) ? "ko" : /\p{Script=Han}/u.test(query) ? "zh" : "en";
    results = await searchWikipedia(query, lang, Math.min(limit, 3), signal).catch(() => []);
  }
  return results;
}

export function dedupeSources(sources: VerifySource[]): VerifySource[] {
  const seen = new Set<string>();
  const output: VerifySource[] = [];
  for (const source of sources) {
    const key = source.url.replace(/#.*$/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(source);
  }
  return output;
}

export function buildCardTags(
  category: VerifyCategory,
  status: VerifyStatus,
  sources: VerifySource[],
  priceInfo?: VerifyPriceInfo,
  options: { depth?: VerifyDepth; autoTriggered?: boolean; scoped?: boolean } = {},
): string[] {
  const categoryLabel: Record<VerifyCategory, string> = {
    policy: "政策",
    price: "价格",
    knowledge: "知识",
    other: "查证",
  };
  const statusLabel: Record<VerifyStatus, string> = {
    verified: sources.some((s) => s.official) ? "官方已核实" : "已核实",
    needs_confirm: "待确认",
    unverified: "未核实",
    conflict: "存在差异",
  };
  const tags = [categoryLabel[category], statusLabel[status]];
  if (category === "price" && priceInfo?.verbalMention && status !== "verified") {
    tags.push("口头估价");
  }
  if (options.depth === "weak") tags.push("弱档");
  else if (options.depth === "medium") tags.push("中档");
  else if (options.depth === "strong") tags.push("强档");
  if (options.autoTriggered) tags.push("自动查证");
  if (options.scoped) tags.push("限定来源");
  return tags;
}

export function applyPolicyAndPriceGuardrails(input: {
  category: VerifyCategory;
  rawStatus: string;
  sources: VerifySource[];
  priceInfo?: VerifyPriceInfo;
}): { status: VerifyStatus; sources: VerifySource[]; priceInfo?: VerifyPriceInfo } {
  let sources = dedupeSources(input.sources);
  let status: VerifyStatus =
    input.rawStatus === "verified" || input.rawStatus === "unverified" || input.rawStatus === "needs_confirm" || input.rawStatus === "conflict"
      ? input.rawStatus
      : "needs_confirm";

  if (input.category === "policy") {
    // Policy claims ONLY accept government, regulator, or official platform sources.
    sources = sources.filter((source) => source.official);
    if (!sources.length) {
      status = "unverified";
    }
  } else if (!sources.length && status === "verified") {
    status = "unverified";
  }

  let priceInfo = input.priceInfo;
  if (input.category === "price") {
    const missingCore = !priceInfo?.amount || !priceInfo?.currency || !priceInfo?.region || !priceInfo?.spec || !priceInfo?.date || !priceInfo?.taxCondition;
    if (!sources.length) {
      status = "unverified";
    } else if (missingCore && status === "verified") {
      status = "needs_confirm";
    }
  } else {
    priceInfo = undefined;
  }

  return { status, sources, priceInfo };
}

function charBigrams(text: string): Set<string> {
  const clean = text.normalize("NFKC").toLowerCase().replace(/[^\p{Script=Han}\p{Script=Hangul}a-z0-9]/gu, "");
  const set = new Set<string>();
  const chars = [...clean];
  if (chars.length === 1) set.add(chars[0]);
  for (let i = 1; i < chars.length; i++) set.add(chars[i - 1] + chars[i]);
  return set;
}

export function textSimilarity(a: string, b: string): number {
  const setA = charBigrams(a);
  const setB = charBigrams(b);
  if (!setA.size || !setB.size) return 0;
  let inter = 0;
  for (const item of setA) if (setB.has(item)) inter++;
  return inter / (setA.size + setB.size - inter);
}

const SMALL_TALK_PATTERNS = [
  /^(안녕하세요|반갑습니다|감사합니다|고맙습니다|네|예|알겠습니다|맞아요|맞습니다|좋습니다|잠시만요|들리시나요|잘 들립니다|화면 보이시나요|수고하셨습니다)[.!?~…\s]*$/i,
  /^(你好|您好|早上好|下午好|晚上好|谢谢|多谢|好的|收到|明白|知道了|没问题|可以的|等一下|稍等|能听见吗|听得见吗|看得到画面吗|辛苦了)[。！？~…\s]*$/i,
  /^(hello|hi|hey|thanks|thank you|okay|ok|got it|sounds good|can you hear me|one moment)[.!?~\s]*$/i,
];

/**
 * Stage A zero-cost local gatekeeper: filters out greetings, short filler, and duplicate topics
 * before making any AI classification call.
 */
export function prefilterAutoVerify(original: string, checkedTopics: string[] = []): { pass: boolean; reason: string } {
  const trimmed = original.trim();
  const cjkOrHangulCount = (trimmed.match(/[\p{Script=Han}\p{Script=Hangul}]/gu) ?? []).length;
  if (cjkOrHangulCount < 6 && trimmed.length < 18) {
    return { pass: false, reason: "短句或语气词，跳过自动查证" };
  }
  if (SMALL_TALK_PATTERNS.some((regex) => regex.test(trimmed))) {
    return { pass: false, reason: "寒暄或设备确认，跳过自动查证" };
  }
  for (const prev of checkedTopics) {
    if (textSimilarity(trimmed, prev) >= 0.56) {
      return { pass: false, reason: "与本场已查证议题重复，不重复搜索" };
    }
  }
  return { pass: true, reason: "通过本地初筛" };
}

/**
 * Stage B lightweight non-reasoning gatekeeper:
 * Checks relevance against the project folder's pre-filled meeting brief, rejects small talk
 * & internal scheduling chatter, and produces minimal anonymized search keywords.
 */
export async function gateAutoVerification(
  req: AutoVerifyGateRequest,
  settings: Settings,
  signal?: AbortSignal,
): Promise<AutoVerifyGateResponse> {
  const local = prefilterAutoVerify(req.original, req.checkedTopics);
  if (!local.pass) {
    return { shouldVerify: false, reason: local.reason };
  }

  const hasTopicScope = !!(req.brief?.topic?.trim() || req.brief?.focusPoints?.length);
  const prompt = `你是会议自动查证的轻量闸门（Gatekeeper）。判断最新这句发言是否包含值得联网核实的外部事实、政策、价格或专业技术主张。
判断规则：
1. 只要满足以下条件就设 shouldVerify=true：
   - 发言包含需要外部核实的【政策/法规/平台规则/合规要求】、【报价/费率/税率/市场价格/收费标准】、【专业技术/产品参数/行业标准/客观事实】或具体的外部数字、日期、机构说法；
   - 不在「本场已查证过的问题」列表中（同义重复设 false）。
   ${hasTopicScope ? "- 会议主题和关注重点仅作优先参考，不要因为主题写得宽泛就误杀明确的外部政策、价格或专业事实。" : ""}
2. 仅以下情况设 shouldVerify=false：
   - 纯寒暄、客套、设备测试、语气词、纯主观感受；
   - 纯内部排期/分工琐事（如“下周三交初稿”“发群里看看”）且不涉及任何外部事实、规则或价格。
3. 若 shouldVerify=true，给出 category（"policy"|"price"|"knowledge"）、简短议题键 topicKey（12字内），以及 1-2 条极简脱敏搜索关键词 queries（严禁包含人名、公司内部代号或整句原话）。

只返回 JSON：
{"shouldVerify":false,"reason":"原因","category":"policy","topicKey":"","queries":[]}

会议主题：${req.brief?.topic?.trim() || "未限定（通用事实/政策/价格/技术查证）"}
关注重点：${req.brief?.focusPoints?.join("、") || "无（遇到政策、价格、平台规则或专业事实即触发）"}
本场已查证过的问题：${req.checkedTopics.slice(-20).join("；") || "暂无"}
最新发言：${req.original}
${req.translation ? `译文：${req.translation}` : ""}
${req.recentContext ? `紧邻上一句（仅用于指代消歧）：${req.recentContext.slice(-240)}` : ""}`;

  try {
    const raw = await requestAIText(prompt, settings, "只返回合法 JSON。默认关闭推理解释。", signal, { disableReasoning: true });
    const parsed = extractJsonObject<{
      shouldVerify?: boolean;
      reason?: string;
      category?: string;
      topicKey?: string;
      queries?: unknown;
    }>(raw);
    if (!parsed?.shouldVerify) {
      return { shouldVerify: false, reason: parsed?.reason?.trim() || "与查证重点无关或无需联网核实" };
    }
    const topicKey = (parsed.topicKey ?? "").trim().slice(0, 40);
    if (topicKey && req.checkedTopics.some((prev) => textSimilarity(topicKey, prev) >= 0.6)) {
      return { shouldVerify: false, reason: "议题已查证过" };
    }
    const category: VerifyCategory =
      parsed.category === "policy" || parsed.category === "price" || parsed.category === "knowledge"
        ? parsed.category
        : "knowledge";
    const queries = Array.isArray(parsed.queries)
      ? parsed.queries
          .filter((q): q is string => typeof q === "string")
          .map(sanitizeSearchQuery)
          .filter(Boolean)
          .slice(0, 2)
      : [];
    return {
      shouldVerify: true,
      reason: parsed.reason?.trim() || "命中会议主题关键事实核查",
      category,
      topicKey: topicKey || req.original.slice(0, 24),
      queries,
    };
  } catch {
    return { shouldVerify: false, reason: "自动闸门暂不可用" };
  }
}

function sourceTypeLabel(source: VerifySource, scoped: boolean): string {
  if (!scoped) return source.official ? "官方" : "一般来源";
  const role = source.sourceRole === "community" ? "市场口碑" : source.official ? "官方依据" : "一般来源";
  return source.sourceLabel ? `${role} · ${source.sourceLabel}` : role;
}

/** 品牌方会议模式：只有市场口碑（达人/用户内容）时不能标为已核实。 */
export function applyCommunityGuardrail(status: VerifyStatus, sources: VerifySource[]): VerifyStatus {
  if (status === "verified" && !sources.some((s) => s.official || s.sourceRole === "official")) return "needs_confirm";
  return status;
}

type PlanResult = {
  category: VerifyCategory;
  queries: string[];
  exceptionQuery?: string;
  jurisdiction?: "kr" | "cn" | "global";
  verbalPrice?: string;
};

async function planVerification(request: VerifyRequest, depth: VerifyDepth, settings: Settings, signal?: AbortSignal): Promise<PlanResult> {
  const fallbackQuery = sanitizeSearchQuery(request.original || request.translation || "").slice(0, 72);
  if (request.preplannedCategory && request.preplannedQueries?.length && depth !== "strong") {
    return {
      category: request.preplannedCategory,
      queries: request.preplannedQueries.map(sanitizeSearchQuery).filter(Boolean).slice(0, depth === "weak" ? 1 : 2),
      jurisdiction: /\p{Script=Hangul}/u.test(request.original + (request.translation ?? "")) ? "kr" : "global",
    };
  }

  const maxQueries = depth === "weak" ? 1 : 2;
  const briefHint = request.meetingBrief?.topic
    ? `会议主题背景（仅供消歧，禁止大段放进搜索词）：${request.meetingBrief.topic}（重点：${request.meetingBrief.focusPoints.join("、")}）`
    : "";

  const prompt = `你是一个会议查证路由助手。分析下面这句会议字幕，只输出 JSON，不要输出多余文字。
规则：
1. category 只能是 "policy"（法律法规/政府政策/监管规定/平台规则/税务合规）、"price"（报价/费用/费率/市场价/收费标准）、"knowledge"（专业概念/术语/技术常识/科普事实）或 "other"。
2. queries 给出 ${maxQueries} 个简短精准的网页搜索关键词（仅含必要主题词，绝对不要包含参会人姓名、公司机密、文件路径或整段对话）。${depth !== "weak" ? "中/强档需给出互补交叉核对词（涉及韩国政策或市场至少含一条韩语词）。" : "弱档只给最核心的 1 条关键词。"}
${depth === "strong" ? '3. exceptionQuery 额外给出 1 条专门核查「例外条款、适用范围、最新生效/修订日期」的搜索词（韩国议题用韩语加 예외 적용범위 시행일，中国议题加 例外 适用范围 生效日期）。' : ""}
4. 如果原句里提到口头价格或估价，填入 verbalPrice，否则留空字符串。
5. jurisdiction 填 "kr"、"cn" 或 "global"。

只返回如下 JSON：
{"category":"policy|price|knowledge|other","queries":["关键词1"],"exceptionQuery":"","jurisdiction":"kr|cn|global","verbalPrice":""}

${briefHint}
触发原句：${request.original}
${request.translation ? `对应译文：${request.translation}` : ""}
${request.recentContext ? `紧邻上下文（仅供消歧，禁止原样放进搜索词）：\n${request.recentContext.slice(-500)}` : ""}`;

  try {
    const raw = await requestAIText(prompt, settings, "只返回合法 JSON。不要解释，不要使用推理过程。", signal, { disableReasoning: true });
    const parsed = extractJsonObject<{
      category?: string;
      queries?: unknown;
      exceptionQuery?: string;
      jurisdiction?: string;
      verbalPrice?: string;
    }>(raw);
    const category: VerifyCategory =
      request.preplannedCategory ??
      (parsed?.category === "policy" || parsed?.category === "price" || parsed?.category === "knowledge" || parsed?.category === "other"
        ? parsed.category
        : "knowledge");
    const rawQueries = Array.isArray(parsed?.queries)
      ? parsed.queries.filter((q): q is string => typeof q === "string").map(sanitizeSearchQuery).filter(Boolean)
      : [];
    const mergedQueries = [...new Set([...(request.preplannedQueries?.map(sanitizeSearchQuery).filter(Boolean) ?? []), ...rawQueries])].slice(0, maxQueries);
    const jurisdiction: "kr" | "cn" | "global" =
      parsed?.jurisdiction === "kr" || parsed?.jurisdiction === "cn" ? parsed.jurisdiction : "global";
    let exceptionQuery = depth === "strong" && typeof parsed?.exceptionQuery === "string"
      ? sanitizeSearchQuery(parsed.exceptionQuery)
      : undefined;
    if (depth === "strong" && !exceptionQuery && (mergedQueries[0] || fallbackQuery)) {
      const seed = mergedQueries[0] || fallbackQuery;
      exceptionQuery = sanitizeSearchQuery(
        jurisdiction === "kr"
          ? `${seed} 예외 적용범위 시행일`
          : jurisdiction === "cn"
            ? `${seed} 例外 适用范围 生效日期`
            : `${seed} exceptions scope effective date`,
      );
    }
    return {
      category,
      queries: mergedQueries.length ? mergedQueries : [fallbackQuery],
      exceptionQuery,
      jurisdiction,
      verbalPrice: typeof parsed?.verbalPrice === "string" && parsed.verbalPrice.trim() ? parsed.verbalPrice.trim() : undefined,
    };
  } catch {
    return { category: request.preplannedCategory ?? "knowledge", queries: [fallbackQuery], jurisdiction: "global" };
  }
}

export async function verifyUtterance(
  request: VerifyRequest,
  settings: Settings,
  options: {
    /** scope 为 undefined 时表示不限定来源（全网）。 */
    search?: (query: string, category: VerifyCategory, signal?: AbortSignal, scope?: SourceScope) => Promise<VerifySource[]>;
    signal?: AbortSignal;
  } = {},
): Promise<VerifyCardResult> {
  const signal = options.signal;
  const scope = normalizeSourceScope(request.sourceScope);
  const depth: VerifyDepth = request.depth ?? settings.verifyDepth ?? "medium";
  const briefStance = [
    request.meetingBrief?.ourEntity && `我方身份：${request.meetingBrief.ourEntity}`,
    request.meetingBrief?.ourBoundary && `职责边界：${request.meetingBrief.ourBoundary}`,
  ].filter(Boolean).join("；");
  const ourRole = (briefStance || request.ourRole || settings.ourRole || settings.role || "").trim();
  const speakerStatus = request.speakerStatus?.trim() || undefined;

  const plan = await planVerification(request, depth, settings, signal);
  const perQueryLimit = depth === "weak" ? 3 : depth === "strong" ? 6 : 5;
  const runSearch = options.search ?? ((query: string, category: VerifyCategory, sig?: AbortSignal, searchScope?: SourceScope) =>
    searchWeb(query, settings, { limit: perQueryLimit, category, depth, signal: sig, scope: searchScope }));

  const queriesToRun = depth === "weak" ? plan.queries.slice(0, 1) : [...plan.queries];
  if (depth === "strong" && plan.exceptionQuery && !queriesToRun.includes(plan.exceptionQuery)) {
    queriesToRun.push(plan.exceptionQuery);
  }

  const usedQueries: string[] = [];
  let collected: VerifySource[] = [];
  const cleanQueries = queriesToRun.map(sanitizeSearchQuery).filter(Boolean);
  if (depth === "weak") {
    for (const cleanQ of cleanQueries) {
      usedQueries.push(cleanQ);
      const found = await runSearch(cleanQ, plan.category, signal, scope).catch(() => []);
      collected.push(...found);
      if (plan.category === "policy" ? collected.some((s) => s.official) : collected.length > 0) {
        break;
      }
    }
  } else {
    usedQueries.push(...cleanQueries);
    const batches = await Promise.all(
      cleanQueries.map((cleanQ) => runSearch(cleanQ, plan.category, signal, scope).catch(() => [])),
    );
    for (const found of batches) collected.push(...found);
  }
  collected = dedupeSources(collected);
  const scopeEmpty = !!scope && collected.length === 0;

  // If policy query returned no official source yet, run one targeted official-domain query.
  // 品牌方会议模式下，政策类问题也放行政府网站：这一轮补查不限定来源，只收政府/监管/平台官方页面。
  if (plan.category === "policy" && !collected.some((s) => s.official) && usedQueries[0]) {
    const siteHint = sanitizeSearchQuery(
      plan.jurisdiction === "kr"
        ? `${usedQueries[0]} site:go.kr`
        : plan.jurisdiction === "cn"
          ? `${usedQueries[0]} site:gov.cn`
          : `${usedQueries[0]} official policy`,
    );
    usedQueries.push(siteHint);
    const officialPass = await runSearch(siteHint, "policy", signal).catch(() => []);
    collected = dedupeSources([...collected, ...(scope ? officialPass.filter((s) => isOfficialSource(s.url)) : officialPass)]);
  }

  const maxCandidateCount = depth === "weak" ? 2 : depth === "strong" ? 7 : 5;
  const candidateSources = plan.category === "policy"
    ? collected.filter((s) => s.official).slice(0, maxCandidateCount)
    : collected.slice(0, maxCandidateCount);

  const sourceBlock = candidateSources.length
    ? candidateSources.map((s, idx) => `[${idx}] (${sourceTypeLabel(s, !!scope)} · ${s.domain}) ${s.title}\nURL: ${s.url}\n摘录: ${s.snippet || "无摘录"}`).join("\n\n")
    : "（未检索到符合要求的可验证外部来源）";

  const depthInstruction = depth === "weak"
    ? "当前为【弱档 · 快速单源出卡】：依据最相关的 1 份权威来源快速给出核心结论与应对建议，保持精炼。"
    : depth === "strong"
      ? "当前为【强档 · 深查例外与时效】：除交叉核对外，必须重点核查并填写 exceptionsZh / exceptionsKo（例外条款、豁免或限制条件）、scope（适用范围/对象）以及 effectiveDate（生效或最新修订日期；若来源未注明则明确写“来源未注明具体生效日”）。"
      : "当前为【中档 · 多源交叉核对】：对比多份独立来源的一致性；若不同来源的数字、门槛或口径不一致，status 必须设为 \"conflict\" 并在结论中点明差异。";

  const speakerInstruction = !speakerStatus || speakerStatus.includes("未确认")
    ? "本句声纹发言归属为「未确认」：不要猜测这句话是谁说的，但【对我方影响】和【建议应对】必须严格站在已确认的【我方身份与职责边界】立场给出。"
    : `本句发言归属已识别为「${speakerStatus}」，请结合我方角色与职责边界给出针对性建议。`;

  const synthesisPrompt = `你是严谨的会议现场中韩双语查证 Bot。请严格依据提供的检索结果核对触发原句，并只返回 JSON。
查证档位要求：${depthInstruction}
发言归属说明：${speakerInstruction}

硬性规则（必须遵守）：
1. 绝不编造任何 URL、法律条文、价格或生效日期。只能引用下方带编号的来源索引（usedSourceIndexes）。
2. 政策类（category="policy"）：只能使用政府、监管机构或平台官方来源。如果下方没有任何官方来源，status 必须为 "unverified"，conclusionZh/conclusionKo 必须明确说明「未查到官方依据，暂标为未核实」，绝对不能写成「不允许」「禁止」或「违法」！
3. 价格类（category="price"）：必须给出 priceInfo（amount 金额、currency 币种、region 地区、spec 规格、date 日期、taxCondition 税费条件、verbalMention 会中口头提及）。严禁把会上口头估价当成已核实事实；缺少任何条件或无外部报价来源时，status 必须为 "needs_confirm" 或 "unverified"。
4. 知识/科普类（category="knowledge"）：可使用可靠公开来源；若无检索结果则标 "unverified" 并说明需要进一步确认。
5. 结合「我方角色与职责边界」给出简明、可落地的「对我方的影响（impactZh / impactKo）」和「建议说法或动作（adviceZh / adviceKo）」。中韩内容事实必须一致，每项 1-3 句。
${scope ? `6. 本场是品牌方会议，来源已限定为小红书、Naver、天猫/淘宝、品牌官网等平台。标为「市场口碑」的来源（达人笔记、博客、短视频）只能写进 communityZh / communityKo，作为市场声音参考，绝不能单独支撑 status="verified"；只有「官方依据」来源能作为核实依据。没有官方依据时 status 最多为 "needs_confirm"。
7. 只返回如下 JSON 格式：` : "6. 只返回如下 JSON 格式："}
{
  "status": "verified|unverified|needs_confirm|conflict",
  "conclusionZh": "中文结论",
  "conclusionKo": "한국어 결론",
  "impactZh": "对我方的影响（中文）",
  "impactKo": "당사에 미치는 영향 (한국어)",
  "adviceZh": "建议应对或确认问法（中文）",
  "adviceKo": "권장 대응 또는 확인 질문 (한국어)",
  "exceptionsZh": "${depth === "strong" ? "例外条款或限制条件（中文，无明确例外写“来源未提及特殊例外”）" : ""}",
  "exceptionsKo": "${depth === "strong" ? "예외 조항 또는 제한 조건 (한국어)" : ""}",
  "effectiveDate": "生效或更新日期（仅来源明确写明时填写，否则空字符串）",
  "scope": "适用范围或地区（仅来源明确写明时填写，否则空字符串）",${scope ? `
  "communityZh": "市场口碑小结（中文，只概括达人/用户怎么说，没有口碑来源就写空字符串）",
  "communityKo": "시장 반응 요약 (한국어)",` : ""}
  "priceInfo": {
    "amount": "", "currency": "", "region": "", "spec": "", "date": "", "taxCondition": "", "verbalMention": ""
  },
  "usedSourceIndexes": [0]
}

查证类型：${plan.category}
我方角色与职责边界：${ourRole || "未指定（请保持审慎中立立场，给出确认式建议）"}
触发原句：${request.original}
${request.translation ? `译文：${request.translation}` : ""}
${plan.verbalPrice ? `原句口头提及价格：${plan.verbalPrice}` : ""}

检索到的来源：
${sourceBlock}`;

  const raw = await requestAIText(synthesisPrompt, settings, "只返回合法 JSON。严禁编造事实或把未核实政策写成不允许。", signal, { disableReasoning: true });
  const parsed = extractJsonObject<{
    status?: string;
    conclusionZh?: string;
    conclusionKo?: string;
    impactZh?: string;
    impactKo?: string;
    adviceZh?: string;
    adviceKo?: string;
    exceptionsZh?: string;
    exceptionsKo?: string;
    effectiveDate?: string;
    scope?: string;
    communityZh?: string;
    communityKo?: string;
    priceInfo?: VerifyPriceInfo;
    usedSourceIndexes?: unknown;
  }>(raw) ?? {};

  const chosenIndexes = Array.isArray(parsed.usedSourceIndexes)
    ? parsed.usedSourceIndexes.filter((idx): idx is number => typeof idx === "number" && Number.isInteger(idx) && !!candidateSources[idx])
    : [];
  const defaultSliceCount = depth === "weak" ? 1 : depth === "strong" ? 5 : 3;
  const chosenSources = chosenIndexes.length
    ? chosenIndexes.map((idx) => candidateSources[idx]).slice(0, depth === "weak" ? 1 : 6)
    : candidateSources.slice(0, defaultSliceCount);

  const normalizedPrice: VerifyPriceInfo | undefined = plan.category === "price" ? {
    amount: parsed.priceInfo?.amount?.trim() || undefined,
    currency: parsed.priceInfo?.currency?.trim() || undefined,
    region: parsed.priceInfo?.region?.trim() || undefined,
    spec: parsed.priceInfo?.spec?.trim() || undefined,
    date: parsed.priceInfo?.date?.trim() || undefined,
    taxCondition: parsed.priceInfo?.taxCondition?.trim() || undefined,
    verbalMention: parsed.priceInfo?.verbalMention?.trim() || plan.verbalPrice || undefined,
  } : undefined;

  const guarded = applyPolicyAndPriceGuardrails({
    category: plan.category,
    rawStatus: parsed.status ?? "needs_confirm",
    sources: chosenSources,
    priceInfo: normalizedPrice,
  });
  if (scope) guarded.status = applyCommunityGuardrail(guarded.status, guarded.sources);

  const fallbackUnverifiedZh = scopeEmpty
    ? "限定来源（小红书、Naver、天猫/淘宝、品牌官网等）内未查到相关内容，可点「扩大到全网」再查。"
    : plan.category === "policy"
    ? "暂未检索到政府、监管机构或平台官方依据，标记为「未核实」（不代表不允许），建议会后向官方渠道核实。"
    : "暂未检索到足够的外部可靠来源，标记为「未核实」，建议进一步核对。";
  const fallbackUnverifiedKo = scopeEmpty
    ? "지정된 출처(샤오홍슈, 네이버, 티몰/타오바오, 브랜드 공식 사이트 등)에서 관련 내용을 찾지 못했습니다. '전체 웹으로 확대'로 다시 검색할 수 있습니다."
    : plan.category === "policy"
    ? "정부·규제기관 또는 플랫폼 공식 근거를 찾지 못해 '미확인'으로 표시합니다(불가 판정이 아닙니다). 공식 채널을 통해 추가 확인이 필요합니다."
    : "충분한 외부 신뢰 출처를 찾지 못해 '미확인'으로 표시합니다. 추가 확인이 필요합니다.";

  const conclusionZh = parsed.conclusionZh?.trim() || fallbackUnverifiedZh;
  const conclusionKo = parsed.conclusionKo?.trim() || fallbackUnverifiedKo;

  return {
    id: randomUUID(),
    turnId: request.turnId,
    timestamp: request.timestamp,
    triggerOriginal: request.original,
    triggerTranslation: request.translation,
    category: plan.category,
    status: guarded.status,
    depth,
    autoTriggered: request.autoTriggered === true,
    speakerStatus,
    tags: buildCardTags(plan.category, guarded.status, guarded.sources, guarded.priceInfo, {
      depth,
      autoTriggered: request.autoTriggered,
      scoped: !!scope,
    }),
    searchQueries: usedQueries,
    conclusionZh,
    conclusionKo,
    impactZh: parsed.impactZh?.trim() || "需结合我方具体合同与职责边界进一步评估。",
    impactKo: parsed.impactKo?.trim() || "당사의 계약 조건 및 역할 범위에 맞춰 추가 검토가 필요합니다.",
    adviceZh: parsed.adviceZh?.trim() || "建议当场以确认式问法核实具体依据、适用范围和最新条款，暂不贸然承诺。",
    adviceKo: parsed.adviceKo?.trim() || "구체적인 근거와 적용 범위, 최신 기준을 먼저 확인하는 질문으로 대응하시고 섣부른 확답은 피하시는 것이 좋습니다.",
    exceptionsZh: parsed.exceptionsZh?.trim() || undefined,
    exceptionsKo: parsed.exceptionsKo?.trim() || undefined,
    priceInfo: guarded.priceInfo,
    effectiveDate: parsed.effectiveDate?.trim() || undefined,
    scope: parsed.scope?.trim() || undefined,
    sources: guarded.sources,
    ...(scope ? {
      sourceScope: scope,
      communityZh: parsed.communityZh?.trim() || undefined,
      communityKo: parsed.communityKo?.trim() || undefined,
      scopeEmpty,
    } : {}),
    model: settings.aiModel,
    createdAt: Date.now(),
  };
}

export async function followUpVerification(
  request: VerifyFollowUpRequest,
  settings: Settings,
  options: {
    search?: (query: string, category: VerifyCategory, signal?: AbortSignal, scope?: SourceScope) => Promise<VerifySource[]>;
    signal?: AbortSignal;
  } = {},
): Promise<VerifyFollowUpResponse> {
  const signal = options.signal;
  const { card, question, forceSearch } = request;
  const ourRole = (request.ourRole ?? settings.ourRole ?? settings.role ?? "").trim();
  const scope = normalizeSourceScope(card.sourceScope);
  const runSearch = options.search ?? ((query: string, category: VerifyCategory, sig?: AbortSignal, searchScope?: SourceScope) =>
    searchWeb(query, settings, { limit: 4, category, depth: card.depth, signal: sig, scope: searchScope }));

  const formatSources = (sources: VerifySource[]) =>
    sources.length
      ? sources.map((s, idx) => `[${idx}] (${sourceTypeLabel(s, !!scope)}) ${s.title}\nURL: ${s.url}\n摘录: ${s.snippet || "无摘录"}`).join("\n\n")
      : "（当前无已保存的外部来源）";

  const historyText = (request.history ?? []).slice(-4)
    .map((item) => `追问：${item.question}\n中文答复：${item.answerZh ?? ""}`).join("\n\n");

  const baseContext = `原查证卡信息：
- 类别：${card.category}（状态：${card.status}）
- 触发原句：${card.triggerOriginal}
${card.triggerTranslation ? `- 译文：${card.triggerTranslation}` : ""}
- 原结论（中）：${card.conclusionZh}
- 我方角色与职责边界：${ourRole || "未指定"}
${historyText ? `\n历史追问：\n${historyText}` : ""}`;

  let addedSources: VerifySource[] = [];
  let searchedAgain = false;
  let searchQueries: string[] = [];

  if (!forceSearch) {
    const firstPassPrompt = `你是会议查证卡片的追问助手。先判断下方「已有依据」是否足以回答用户的追问。
规则：
1. 如果已有依据够用，直接给出简明、准确的中韩双语答复，设 needMoreSearch 为 false，不要重复搜索。
2. 只有在已有依据确实不足以回答关键事实时，才设 needMoreSearch 为 true，并给出 1-2 个简短脱敏搜索词（searchQueries）。
3. 政策类如果缺乏官方依据，不得编造或断言「不允许」，应标明未核实。
只返回 JSON：
{"needMoreSearch":false,"searchQueries":[],"answerZh":"中文答复","answerKo":"한국어 답변"}

${baseContext}

已有依据：
${formatSources(card.sources)}

本次追问：${question}`;

    const raw = await requestAIText(firstPassPrompt, settings, "只返回合法 JSON。", signal, { disableReasoning: true });
    const parsed = extractJsonObject<{
      needMoreSearch?: boolean;
      searchQueries?: unknown;
      answerZh?: string;
      answerKo?: string;
    }>(raw);

    if (parsed && !parsed.needMoreSearch && (parsed.answerZh?.trim() || parsed.answerKo?.trim())) {
      return {
        answerZh: parsed.answerZh?.trim() || parsed.answerKo?.trim() || "",
        answerKo: parsed.answerKo?.trim() || parsed.answerZh?.trim() || "",
        searchedAgain: false,
        searchQueries: [],
        addedSources: [],
        model: settings.aiModel,
      };
    }

    if (Array.isArray(parsed?.searchQueries)) {
      searchQueries = parsed.searchQueries
        .filter((q): q is string => typeof q === "string" && q.trim().length > 0)
        .map(sanitizeSearchQuery)
        .filter(Boolean)
        .slice(0, 2);
    }
  }

  if (!searchQueries.length) {
    searchQueries = [sanitizeSearchQuery(`${card.searchQueries[0] ?? card.triggerOriginal.slice(0, 32)} ${question.slice(0, 32)}`)].filter(Boolean);
  }

  searchedAgain = true;
  let found: VerifySource[] = [];
  for (const query of searchQueries) {
    found.push(...await runSearch(query, card.category, signal, scope).catch(() => []));
  }
  found = dedupeSources(found);
  if (card.category === "policy") {
    found = found.filter((s) => s.official);
  }
  const existingUrls = new Set(card.sources.map((s) => s.url.replace(/#.*$/, "")));
  addedSources = found.filter((s) => !existingUrls.has(s.url.replace(/#.*$/, ""))).slice(0, 3);
  const mergedSources = dedupeSources([...card.sources, ...addedSources]);

  const secondPassPrompt = `你是会议查证卡片的追问助手。结合原依据和本次补查到的来源，回答用户追问，给出简明准确的中韩双语答复。
规则：
1. 只依据提供的来源，绝不编造链接或条款。
2. 政策类若依然没有官方依据，明确说明「未核实」，不写成「不允许」。
3. 价格类若缺少币种/地区/规格/日期/税费条件，明确指出缺少什么条件。
4. 结合我方角色与边界给出清晰建议。${scope ? "\n5. 标为「市场口碑」的来源只能作为达人/用户的说法引用，要写明是口碑，不能当作已核实事实。" : ""}
只返回 JSON：
{"answerZh":"中文答复","answerKo":"한국어 답변"}

${baseContext}

合并后的全部来源：
${formatSources(mergedSources)}

本次追问：${question}`;

  const rawFinal = await requestAIText(secondPassPrompt, settings, "只返回合法 JSON。", signal, { disableReasoning: true });
  const parsedFinal = extractJsonObject<{ answerZh?: string; answerKo?: string }>(rawFinal);

  return {
    answerZh: parsedFinal?.answerZh?.trim() || "暂未查到更多可核实依据，建议进一步核对官方渠道后再做决定。",
    answerKo: parsedFinal?.answerKo?.trim() || "추가로 확인할 수 있는 근거를 찾지 못했습니다. 공식 경로를 통해 확인한 뒤 결정하시는 것이 좋습니다.",
    searchedAgain,
    searchQueries,
    addedSources,
    model: settings.aiModel,
  };
}
