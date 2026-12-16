import { DEFAULT_SCOPED_SOURCES, extractDomain, isOfficialSource, normalizeDomainInput, searchWeb } from "./verify.js";
import type { Settings, VerifySource } from "./types.js";

/** 这些站点不会是某个品牌自己的官网（平台、社交、百科、电商、新闻门户）。 */
const NOT_BRAND_SITE = [
  ...DEFAULT_SCOPED_SOURCES.map((entry) => entry.domain),
  "instagram.com", "facebook.com", "youtube.com", "youtu.be", "x.com", "twitter.com", "linkedin.com",
  "weibo.com", "weixin.qq.com", "qq.com", "baidu.com", "zhihu.com", "bilibili.com", "jd.com", "pinduoduo.com",
  "1688.com", "alibaba.com", "aliexpress.com", "amazon.com", "amazon.co.jp", "coupang.com", "gmarket.co.kr",
  "11st.co.kr", "ssg.com", "oliveyoung.co.kr", "musinsa.com", "kakao.com", "daum.net", "namu.wiki",
  "wikipedia.org", "google.com", "apple.com", "duckduckgo.com",
];

function matchesDomain(domain: string, host: string): boolean {
  return domain === host || domain.endsWith(`.${host}`);
}

function isExcluded(domain: string): boolean {
  return NOT_BRAND_SITE.some((host) => matchesDomain(domain, host)) || isOfficialSource(`https://${domain}`);
}

/** 从项目资料文本里找出现过的网站域名（去重，最多 40 个）。 */
export function extractUrlDomains(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/https?:\/\/[^\s"'<>）)】]+|\bwww\.[a-z0-9.-]+\.[a-z]{2,}\b/gi)) {
    const domain = normalizeDomainInput(match[0]);
    if (domain) found.add(domain);
    if (found.size >= 40) break;
  }
  return [...found];
}

/** 品牌名里的拉丁字母或数字片段，用来和域名比对（例如「메디킹덤 MEDIKINGDOM」→ medikingdom）。 */
export function brandTokens(brandName: string): string[] {
  const words = brandName.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
  const joined = words.join("");
  return [...new Set(joined.length >= 3 && words.length > 1 ? [...words, joined] : words)];
}

/**
 * 给官网候选打分：项目文件夹里出现过 +3，域名含品牌名 +2，搜索排在前三 +1。
 * 只返回 3 分以上的前两个，避免把代理商或测评站当成官网。
 */
export function rankOfficialSiteCandidates(brandName: string, results: VerifySource[], folderDomains: string[]): string[] {
  const tokens = brandTokens(brandName);
  const scores = new Map<string, number>();
  const bump = (domain: string, points: number) => scores.set(domain, (scores.get(domain) ?? 0) + points);
  const seen: string[] = [];
  for (const result of results) {
    const domain = extractDomain(result.url);
    if (domain && !seen.includes(domain)) seen.push(domain);
  }
  const candidates = new Set([...seen, ...folderDomains.filter((domain) => tokens.some((t) => domain.includes(t)))]);
  for (const domain of candidates) {
    if (isExcluded(domain)) continue;
    bump(domain, 0);
    if (folderDomains.some((f) => matchesDomain(f, domain) || matchesDomain(domain, f))) bump(domain, 3);
    if (tokens.some((t) => domain.replace(/\./g, "").includes(t))) bump(domain, 2);
    const rank = seen.indexOf(domain);
    if (rank >= 0 && rank < 3) bump(domain, 1);
  }
  return [...scores.entries()]
    .filter(([, score]) => score >= 3)
    .sort((a, b) => b[1] - a[1])
    .map(([domain]) => domain)
    .slice(0, 2);
}

/** 按品牌名搜索官网，再用项目文件夹里出现过的网址核对。 */
export async function findBrandOfficialSites(
  brandName: string,
  settings: Pick<Settings, "searchProvider" | "searchApiKey" | "scopedSources">,
  folderText = "",
  search: (query: string) => Promise<VerifySource[]> = (query) => searchWeb(query, settings, { limit: 8 }),
): Promise<string[]> {
  const name = brandName.trim().slice(0, 60);
  if (!name) return [];
  const queries = [`${name} official website`, `${name} 공식 홈페이지`];
  const results: VerifySource[] = [];
  for (const query of queries) {
    results.push(...await search(query).catch(() => []));
  }
  return rankOfficialSiteCandidates(name, results, extractUrlDomains(folderText));
}
