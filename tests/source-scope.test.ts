import test from "node:test";
import assert from "node:assert/strict";
import {
  applyCommunityGuardrail,
  balanceSourcesByLabel,
  buildScopedSiteQuery,
  classifyScopedSource,
  DEFAULT_SCOPED_SOURCES,
  filterSourcesToScope,
  normalizeDomainInput,
  normalizeScopedSources,
  normalizeSourceScope,
  rootDomains,
  scopeEntries,
  searchWeb,
} from "../electron/verify.js";
import { brandTokens, extractUrlDomains, findBrandOfficialSites, rankOfficialSiteCandidates } from "../electron/brand-site.js";
import { normalizeMeetingBrief } from "../electron/meeting-brief.js";
import type { VerifySource } from "../electron/types.js";

const source = (url: string, extra: Partial<VerifySource> = {}): VerifySource => ({
  title: url,
  url,
  domain: new URL(url).hostname.replace(/^www\./, ""),
  snippet: "",
  official: false,
  fetchedAt: 0,
  ...extra,
});

const fakeSettings = {
  sonioxKey: "",
  role: "",
  terms: "",
  aiProvider: "ollama" as const,
  aiBaseUrl: "http://127.0.0.1:11434/v1",
  aiModel: "solar-test",
  aiApiKey: "",
  ourRole: "中方运营方",
};

test("default brand-meeting sources cover 小红书, 蒲公英, 聚光, Naver, 天猫淘宝, 灰豚, 抖音 and TikTok", () => {
  const domains = DEFAULT_SCOPED_SOURCES.map((entry) => entry.domain);
  for (const domain of ["xiaohongshu.com", "pgy.xiaohongshu.com", "ad.xiaohongshu.com", "naver.com", "tmall.com", "taobao.com", "huitun.com", "douyin.com", "tiktok.com"]) {
    assert.ok(domains.includes(domain), `missing ${domain}`);
  }
});

test("classifyScopedSource picks the most specific entry and the brand site", () => {
  const scope = normalizeSourceScope({ mode: "brand", brandDomains: ["https://www.MediKingdom.co.kr/about"] })!;
  assert.deepEqual(scope.brandDomains, ["medikingdom.co.kr"]);
  const entries = scopeEntries(scope, DEFAULT_SCOPED_SOURCES);
  assert.equal(classifyScopedSource("https://pgy.xiaohongshu.com/solar/pre-trade", entries)?.label, "蒲公英");
  assert.equal(classifyScopedSource("https://pgy.xiaohongshu.com/x", entries)?.role, "official");
  assert.equal(classifyScopedSource("https://www.xiaohongshu.com/explore/abc", entries)?.role, "community");
  assert.equal(classifyScopedSource("https://m.blog.naver.com/user/1", entries)?.role, "community");
  assert.equal(classifyScopedSource("https://smartstore.naver.com/brand", entries)?.role, "official");
  assert.equal(classifyScopedSource("https://www.douyin.com/video/1", entries)?.label, "抖音");
  assert.equal(classifyScopedSource("https://shop.medikingdom.co.kr/item", entries)?.label, "品牌官网");
  assert.equal(classifyScopedSource("https://zhuanlan.zhihu.com/p/1", entries), undefined);
  assert.equal(classifyScopedSource("https://evilxiaohongshu.com/p/1", entries), undefined);
});

test("normalizeScopedSources keeps user edits, drops invalid rows, and falls back to defaults", () => {
  assert.equal(normalizeScopedSources(undefined).length, DEFAULT_SCOPED_SOURCES.length);
  const edited = normalizeScopedSources([
    { label: "小红书", domain: "https://www.xiaohongshu.com/explore", role: "community" },
    { label: "", domain: "kuaishou.com", role: "community" },
    { label: "坏数据", domain: "not a domain", role: "official" },
    { label: "重复", domain: "xiaohongshu.com", role: "official" },
    { label: "未知类别", domain: "weibo.com", role: "whatever" },
  ]);
  assert.deepEqual(edited, [
    { label: "小红书", domain: "xiaohongshu.com", role: "community" },
    { label: "kuaishou.com", domain: "kuaishou.com", role: "community" },
    { label: "未知类别", domain: "weibo.com", role: "community" },
  ]);
  assert.equal(normalizeDomainInput("javascript:alert(1)"), "");
});

test("filterSourcesToScope removes out-of-scope links and marks official-role sources", () => {
  const entries = scopeEntries({ mode: "brand", brandDomains: [] }, DEFAULT_SCOPED_SOURCES);
  const filtered = filterSourcesToScope([
    source("https://www.xiaohongshu.com/explore/1"),
    source("https://www.tmall.com/store"),
    source("https://www.reddit.com/r/kbeauty"),
  ], entries);
  assert.equal(filtered.length, 2);
  assert.equal(filtered[0].sourceRole, "community");
  assert.equal(filtered[0].official, false);
  assert.equal(filtered[1].sourceLabel, "天猫");
  assert.equal(filtered[1].official, true);
});

test("site query uses root domains only and balances platforms", () => {
  const entries = scopeEntries({ mode: "brand", brandDomains: ["brand.co.kr"] }, DEFAULT_SCOPED_SOURCES);
  const roots = rootDomains(entries);
  assert.ok(roots.includes("xiaohongshu.com"));
  assert.ok(!roots.includes("pgy.xiaohongshu.com"));
  assert.ok(!roots.includes("blog.naver.com"));
  assert.match(buildScopedSiteQuery("面霜 成分", entries), /^面霜 成分 \(site:brand\.co\.kr OR site:xiaohongshu\.com/);

  const many = [
    ...Array.from({ length: 5 }, (_, i) => source(`https://blog.naver.com/u/${i}`, { sourceLabel: "Naver 博客", sourceRole: "community" })),
    source("https://www.xiaohongshu.com/explore/1", { sourceLabel: "小红书", sourceRole: "community" }),
    source("https://brand.co.kr/", { sourceLabel: "品牌官网", sourceRole: "official", official: true }),
  ];
  const balanced = balanceSourcesByLabel(many, 3);
  assert.deepEqual(balanced.map((s) => s.sourceLabel), ["品牌官网", "Naver 博客", "小红书"]);
});

test("community-only evidence can never mark a card verified", () => {
  assert.equal(applyCommunityGuardrail("verified", [source("https://www.xiaohongshu.com/explore/1", { sourceRole: "community" })]), "needs_confirm");
  assert.equal(applyCommunityGuardrail("verified", [source("https://brand.co.kr/", { sourceRole: "official", official: true })]), "verified");
  assert.equal(applyCommunityGuardrail("conflict", []), "conflict");
});

test("scoped searchWeb sends include_domains to Tavily and drops out-of-scope results", async (t) => {
  let sentBody: Record<string, unknown> = {};
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    sentBody = JSON.parse(String(init?.body ?? "{}"));
    return Response.json({
      results: [
        { title: "笔记", url: "https://www.xiaohongshu.com/explore/1", content: "好用" },
        { title: "知乎", url: "https://zhuanlan.zhihu.com/p/1", content: "无关" },
        { title: "官网", url: "https://brand.co.kr/product", content: "成分" },
      ],
    });
  });
  const results = await searchWeb("面霜 site:go.kr", { searchProvider: "tavily", searchApiKey: "tvly-test" }, {
    scope: { mode: "brand", brandDomains: ["brand.co.kr"] },
  });
  assert.ok(Array.isArray(sentBody.include_domains));
  assert.ok((sentBody.include_domains as string[]).includes("brand.co.kr"));
  assert.ok((sentBody.include_domains as string[]).includes("douyin.com"));
  assert.equal(sentBody.query, "面霜");
  assert.deepEqual(results.map((r) => r.sourceLabel), ["品牌官网", "小红书"]);
});

test("verifyUtterance in brand mode keeps scope, returns 市场口碑, and refuses verified from notes alone", async (t) => {
  const { verifyUtterance } = await import("../electron/verify.js");
  let synthesisPrompt = "";
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    const prompt = String(body.messages?.[1]?.content ?? "");
    if (prompt.includes("查证路由助手")) {
      return Response.json({ message: { content: JSON.stringify({ category: "knowledge", queries: ["面霜 口碑"], jurisdiction: "cn" }) } });
    }
    synthesisPrompt = prompt;
    return Response.json({
      message: {
        content: JSON.stringify({
          status: "verified",
          conclusionZh: "用户普遍说保湿好。",
          conclusionKo: "보습력이 좋다는 평이 많습니다.",
          communityZh: "小红书达人多提到保湿。",
          communityKo: "샤오홍슈 인플루언서들이 보습을 많이 언급합니다.",
          usedSourceIndexes: [0],
        }),
      },
    });
  });
  const scopes: unknown[] = [];
  const card = await verifyUtterance(
    { turnId: "t1", timestamp: 1, original: "이 크림 중국에서 반응이 어때요?", depth: "weak", sourceScope: { mode: "brand", brandDomains: ["brand.co.kr"] } },
    fakeSettings,
    {
      search: async (_q, _c, _s, scope) => {
        scopes.push(scope);
        return [source("https://www.xiaohongshu.com/explore/1", { sourceLabel: "小红书", sourceRole: "community" })];
      },
    },
  );
  assert.deepEqual(scopes[0], { mode: "brand", brandDomains: ["brand.co.kr"] });
  assert.match(synthesisPrompt, /市场口碑 · 小红书/);
  assert.equal(card.status, "needs_confirm");
  assert.equal(card.communityZh, "小红书达人多提到保湿。");
  assert.ok(card.tags.includes("限定来源"));
  assert.equal(card.scopeEmpty, false);
  assert.deepEqual(card.sourceScope, { mode: "brand", brandDomains: ["brand.co.kr"] });
});

test("verifyUtterance policy questions in brand mode also check government sites", async (t) => {
  const { verifyUtterance } = await import("../electron/verify.js");
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    const prompt = String(body.messages?.[1]?.content ?? "");
    if (prompt.includes("查证路由助手")) {
      return Response.json({ message: { content: JSON.stringify({ category: "policy", queries: ["화장품 광고 규정"], jurisdiction: "kr" }) } });
    }
    return Response.json({ message: { content: JSON.stringify({ status: "verified", conclusionZh: "需遵守化妆品广告规定。", conclusionKo: "화장품 광고 규정을 지켜야 합니다.", usedSourceIndexes: [0] }) } });
  });
  const calls: { query: string; scoped: boolean }[] = [];
  const card = await verifyUtterance(
    { turnId: "t2", timestamp: 1, original: "화장품 광고 규정 괜찮나요?", depth: "weak", sourceScope: { mode: "brand", brandDomains: [] } },
    fakeSettings,
    {
      search: async (query, _c, _s, scope) => {
        calls.push({ query, scoped: !!scope });
        if (scope) return [];
        return [
          source("https://www.mfds.go.kr/rule", { official: true }),
          source("https://blog.example.com/ad-rules"),
        ];
      },
    },
  );
  assert.equal(calls[0].scoped, true);
  assert.equal(calls.at(-1)?.scoped, false);
  assert.match(calls.at(-1)?.query ?? "", /site:go\.kr/);
  assert.deepEqual(card.sources.map((s) => s.domain), ["mfds.go.kr"]);
  assert.equal(card.status, "verified");
  assert.equal(card.scopeEmpty, true);
});

test("brand official site finder prefers domains confirmed by the project folder and brand name", async () => {
  assert.deepEqual(brandTokens("메디킹덤 MEDIKINGDOM"), ["medikingdom"]);
  assert.deepEqual(extractUrlDomains("官网 https://www.medikingdom.co.kr/ko 以及 www.example.org"), ["medikingdom.co.kr", "example.org"]);
  const ranked = rankOfficialSiteCandidates(
    "메디킹덤 MEDIKINGDOM",
    [
      source("https://blog.naver.com/x/1"),
      source("https://www.medikingdom.co.kr/"),
      source("https://reseller-shop.com/medikingdom"),
      source("https://namu.wiki/w/메디킹덤"),
    ],
    ["medikingdom.co.kr"],
  );
  assert.deepEqual(ranked, ["medikingdom.co.kr"]);

  const queries: string[] = [];
  const found = await findBrandOfficialSites("COSRX", {}, "", async (q) => {
    queries.push(q);
    return [source("https://www.cosrx.com/"), source("https://www.tmall.com/cosrx")];
  });
  assert.equal(queries.length, 2);
  assert.deepEqual(found, ["cosrx.com"]);
});

test("meeting brief keeps brand mode fields and cleans domains", () => {
  const brief = normalizeMeetingBrief({ topic: "品牌会", sourceMode: "brand", brandName: " COSRX ", brandDomains: ["https://www.cosrx.com/", "bad domain"] });
  assert.equal(brief.sourceMode, "brand");
  assert.equal(brief.brandName, "COSRX");
  assert.deepEqual(brief.brandDomains, ["cosrx.com"]);
  assert.equal(normalizeMeetingBrief({}).sourceMode, "open");
});
