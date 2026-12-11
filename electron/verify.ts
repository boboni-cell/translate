import { randomUUID } from "node:crypto";
import { requestAIText } from "./ai.js";
import type {
  Settings,
  VerifyCardResult,
  VerifyCategory,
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

export function extractJsonObject<T = Record<string, unknown>>(raw: string): T | undefined {
  const cleaned = raw.replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi, "").trim();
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

async function searchWithTavily(query: string, apiKey: string, limit: number, signal?: AbortSignal): Promise<VerifySource[]> {
  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: limit,
      search_depth: "basic",
      include_answer: false,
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
      snippet: (item.content ?? "").trim().slice(0, 500),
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

export async function searchWeb(
  query: string,
  settings: Pick<Settings, "searchProvider" | "searchApiKey">,
  options: { limit?: number; category?: VerifyCategory; signal?: AbortSignal } = {},
): Promise<VerifySource[]> {
  const limit = options.limit ?? 5;
  const deadline = AbortSignal.timeout(15_000);
  const signal = options.signal ? AbortSignal.any([deadline, options.signal]) : deadline;
  const provider = settings.searchProvider ?? "auto";
  const key = settings.searchApiKey?.trim() ?? "";

  if (key) {
    if (provider === "tavily" || (provider === "auto" && key.startsWith("tvly-"))) {
      return searchWithTavily(query, key, limit, signal);
    }
    if (provider === "brave") {
      return searchWithBrave(query, key, limit, signal);
    }
    if (provider === "serper") {
      return searchWithSerper(query, key, limit, signal);
    }
    if (provider === "auto") {
      try { return await searchWithTavily(query, key, limit, signal); } catch { /* fallback */ }
    }
  }

  let results: VerifySource[] = [];
  try {
    results = await searchWithDuckDuckGo(query, limit, signal);
  } catch {
    results = [];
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

type PlanResult = {
  category: VerifyCategory;
  queries: string[];
  jurisdiction?: "kr" | "cn" | "global";
  verbalPrice?: string;
};

async function planVerification(request: VerifyRequest, settings: Settings, signal?: AbortSignal): Promise<PlanResult> {
  const fallbackQuery = (request.original || request.translation || "").trim().slice(0, 80);
  const prompt = `你是一个会议查证路由助手。分析下面这句会议字幕，只输出 JSON，不要输出多余文字。
规则：
1. category 只能是 "policy"（法律法规/政府政策/监管规定/平台规则/税务合规）、"price"（报价/费用/费率/市场价/收费标准）、"knowledge"（专业概念/术语/技术常识/科普事实）或 "other"。
2. queries 给出 1 到 2 个简短精准的网页搜索关键词（仅含必要主题词，绝对不要包含参会人姓名、公司机密或整段对话）。如果涉及韩国政策或市场，至少包含一条韩语搜索词；如果涉及中国政策，包含中文搜索词。
3. 如果原句里提到口头价格或估价，填入 verbalPrice，否则留空字符串。
4. jurisdiction 填 "kr"、"cn" 或 "global"。

只返回如下 JSON：
{"category":"policy|price|knowledge|other","queries":["关键词1"],"jurisdiction":"kr|cn|global","verbalPrice":""}

触发原句：${request.original}
${request.translation ? `对应译文：${request.translation}` : ""}
${request.recentContext ? `紧邻上下文（仅供消歧，禁止原样放进搜索词）：\n${request.recentContext.slice(-600)}` : ""}`;

  try {
    const raw = await requestAIText(prompt, settings, "只返回合法 JSON。不要解释，不要使用推理过程。", signal);
    const parsed = extractJsonObject<{ category?: string; queries?: unknown; jurisdiction?: string; verbalPrice?: string }>(raw);
    const category: VerifyCategory =
      parsed?.category === "policy" || parsed?.category === "price" || parsed?.category === "knowledge" || parsed?.category === "other"
        ? parsed.category
        : "knowledge";
    const queries = Array.isArray(parsed?.queries)
      ? parsed.queries.filter((q): q is string => typeof q === "string" && q.trim().length > 0).map((q) => q.trim().slice(0, 100)).slice(0, 2)
      : [];
    return {
      category,
      queries: queries.length ? queries : [fallbackQuery],
      jurisdiction: parsed?.jurisdiction === "kr" || parsed?.jurisdiction === "cn" ? parsed.jurisdiction : "global",
      verbalPrice: typeof parsed?.verbalPrice === "string" && parsed.verbalPrice.trim() ? parsed.verbalPrice.trim() : undefined,
    };
  } catch {
    return { category: "knowledge", queries: [fallbackQuery], jurisdiction: "global" };
  }
}

export async function verifyUtterance(
  request: VerifyRequest,
  settings: Settings,
  options: {
    search?: (query: string, category: VerifyCategory, signal?: AbortSignal) => Promise<VerifySource[]>;
    signal?: AbortSignal;
  } = {},
): Promise<VerifyCardResult> {
  const signal = options.signal;
  const ourRole = (request.ourRole ?? settings.ourRole ?? settings.role ?? "").trim();
  const plan = await planVerification(request, settings, signal);
  const runSearch = options.search ?? ((query: string, category: VerifyCategory, sig?: AbortSignal) =>
    searchWeb(query, settings, { limit: 5, category, signal: sig }));

  const usedQueries = [...plan.queries];
  let collected: VerifySource[] = [];
  for (const query of plan.queries) {
    const found = await runSearch(query, plan.category, signal).catch(() => []);
    collected.push(...found);
  }
  collected = dedupeSources(collected);

  // If policy query returned no official source yet, run one targeted official-domain query.
  if (plan.category === "policy" && !collected.some((s) => s.official) && plan.queries[0]) {
    const siteHint = plan.jurisdiction === "kr"
      ? `${plan.queries[0]} site:go.kr`
      : plan.jurisdiction === "cn"
        ? `${plan.queries[0]} site:gov.cn`
        : `${plan.queries[0]} official policy`;
    usedQueries.push(siteHint);
    const officialPass = await runSearch(siteHint, "policy", signal).catch(() => []);
    collected = dedupeSources([...collected, ...officialPass]);
  }

  const candidateSources = plan.category === "policy"
    ? collected.filter((s) => s.official).slice(0, 5)
    : collected.slice(0, 5);

  const sourceBlock = candidateSources.length
    ? candidateSources.map((s, idx) => `[${idx}] (${s.official ? "官方" : "一般来源"}) ${s.title}\nURL: ${s.url}\n摘录: ${s.snippet || "无摘录"}`).join("\n\n")
    : "（未检索到符合要求的可验证外部来源）";

  const synthesisPrompt = `你是严谨的会议现场中韩双语查证 Bot。请严格依据提供的检索结果核对触发原句，并只返回 JSON。
硬性规则（必须遵守）：
1. 绝不编造任何 URL、法律条文、价格或生效日期。只能引用下方带编号的来源索引（usedSourceIndexes）。
2. 政策类（category="policy"）：只能使用政府、监管机构或平台官方来源。如果下方没有任何官方来源，status 必须为 "unverified"，conclusionZh/conclusionKo 必须明确说明「未查到官方依据，暂标为未核实」，绝对不能写成「不允许」「禁止」或「违法」！
3. 价格类（category="price"）：必须给出 priceInfo（amount 金额、currency 币种、region 地区、spec 规格、date 日期、taxCondition 税费条件、verbalMention 会中口头提及）。严禁把会上口头估价当成已核实事实；缺少任何条件或无外部报价来源时，status 必须为 "needs_confirm" 或 "unverified"。
4. 知识/科普类（category="knowledge"）：可使用可靠公开来源；若无检索结果则标 "unverified" 并说明需要进一步确认。
5. 结合「我方角色与职责边界」给出简明、可落地的「对我方的影响（impactZh / impactKo）」和「建议说法或动作（adviceZh / adviceKo）」。中韩内容事实必须一致，简短清晰，每项 1-3 句。
6. 只返回如下 JSON 格式：
{
  "status": "verified|unverified|needs_confirm|conflict",
  "conclusionZh": "中文结论",
  "conclusionKo": "한국어 결론",
  "impactZh": "对我方的影响（中文）",
  "impactKo": "당사에 미치는 영향 (한국어)",
  "adviceZh": "建议应对或确认问法（中文）",
  "adviceKo": "권장 대응 또는 확인 질문 (한국어)",
  "effectiveDate": "生效或更新日期（仅来源明确写明时填写，否则空字符串）",
  "scope": "适用范围或地区（仅来源明确写明时填写，否则空字符串）",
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

  const raw = await requestAIText(synthesisPrompt, settings, "只返回合法 JSON。严禁编造事实或把未核实政策写成不允许。", signal);
  const parsed = extractJsonObject<{
    status?: string;
    conclusionZh?: string;
    conclusionKo?: string;
    impactZh?: string;
    impactKo?: string;
    adviceZh?: string;
    adviceKo?: string;
    effectiveDate?: string;
    scope?: string;
    priceInfo?: VerifyPriceInfo;
    usedSourceIndexes?: unknown;
  }>(raw) ?? {};

  const chosenIndexes = Array.isArray(parsed.usedSourceIndexes)
    ? parsed.usedSourceIndexes.filter((idx): idx is number => typeof idx === "number" && Number.isInteger(idx) && !!candidateSources[idx])
    : [];
  const chosenSources = chosenIndexes.length ? chosenIndexes.map((idx) => candidateSources[idx]) : candidateSources.slice(0, 3);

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

  const fallbackUnverifiedZh = plan.category === "policy"
    ? "暂未检索到政府、监管机构或平台官方依据，标记为「未核实」（不代表不允许），建议会后向官方渠道核实。"
    : "暂未检索到足够的外部可靠来源，标记为「未核实」，建议进一步核对。";
  const fallbackUnverifiedKo = plan.category === "policy"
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
    tags: buildCardTags(plan.category, guarded.status, guarded.sources, guarded.priceInfo),
    searchQueries: usedQueries,
    conclusionZh,
    conclusionKo,
    impactZh: parsed.impactZh?.trim() || "需结合我方具体合同与职责边界进一步评估。",
    impactKo: parsed.impactKo?.trim() || "당사의 계약 조건 및 역할 범위에 맞춰 추가 검토가 필요합니다.",
    adviceZh: parsed.adviceZh?.trim() || "建议当场以确认式问法核实具体依据、适用范围和最新条款，暂不贸然承诺。",
    adviceKo: parsed.adviceKo?.trim() || "구체적인 근거와 적용 범위, 최신 기준을 먼저 확인하는 질문으로 대응하시고 섣부른 확답은 피하시는 것이 좋습니다.",
    priceInfo: guarded.priceInfo,
    effectiveDate: parsed.effectiveDate?.trim() || undefined,
    scope: parsed.scope?.trim() || undefined,
    sources: guarded.sources,
    model: settings.aiModel,
    createdAt: Date.now(),
  };
}

export async function followUpVerification(
  request: VerifyFollowUpRequest,
  settings: Settings,
  options: {
    search?: (query: string, category: VerifyCategory, signal?: AbortSignal) => Promise<VerifySource[]>;
    signal?: AbortSignal;
  } = {},
): Promise<VerifyFollowUpResponse> {
  const signal = options.signal;
  const { card, question, forceSearch } = request;
  const ourRole = (request.ourRole ?? settings.ourRole ?? settings.role ?? "").trim();
  const runSearch = options.search ?? ((query: string, category: VerifyCategory, sig?: AbortSignal) =>
    searchWeb(query, settings, { limit: 4, category, signal: sig }));

  const formatSources = (sources: VerifySource[]) =>
    sources.length
      ? sources.map((s, idx) => `[${idx}] (${s.official ? "官方" : "一般来源"}) ${s.title}\nURL: ${s.url}\n摘录: ${s.snippet || "无摘录"}`).join("\n\n")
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

    const raw = await requestAIText(firstPassPrompt, settings, "只返回合法 JSON。", signal);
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
        .map((q) => q.trim().slice(0, 100))
        .slice(0, 2);
    }
  }

  if (!searchQueries.length) {
    searchQueries = [`${card.searchQueries[0] ?? card.triggerOriginal.slice(0, 40)} ${question.slice(0, 40)}`.trim().slice(0, 100)];
  }

  searchedAgain = true;
  let found: VerifySource[] = [];
  for (const query of searchQueries) {
    found.push(...await runSearch(query, card.category, signal).catch(() => []));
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
4. 结合我方角色与边界给出清晰建议。
只返回 JSON：
{"answerZh":"中文答复","answerKo":"한국어 답변"}

${baseContext}

合并后的全部来源：
${formatSources(mergedSources)}

本次追问：${question}`;

  const rawFinal = await requestAIText(secondPassPrompt, settings, "只返回合法 JSON。", signal);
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
