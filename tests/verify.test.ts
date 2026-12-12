import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import {
  applyPolicyAndPriceGuardrails,
  buildCardTags,
  extractJsonObject,
  isOfficialSource,
  parseDuckDuckGoHtml,
} from "../electron/verify.js";
import {
  appendPureRecordingChunk,
  formatSummaryMarkdown,
  listPureRecordings,
  readPureRecordingAudio,
  startPureRecording,
  stopPureRecording,
} from "../electron/pure-recording.js";

test("isOfficialSource distinguishes government/regulator/platform official portals from general blogs", () => {
  assert.equal(isOfficialSource("https://www.law.go.kr/lsInfoP.do?lsiSeq=123"), true);
  assert.equal(isOfficialSource("https://www.customs.go.kr/kcs/main.do"), true);
  assert.equal(isOfficialSource("https://www.samr.gov.cn/zw/zfxxgk/"), true);
  assert.equal(isOfficialSource("https://developers.weixin.qq.com/doc/"), true);
  assert.equal(isOfficialSource("https://wing.coupang.com/tenants/seller-web/"), true);
  assert.equal(isOfficialSource("https://blog.naver.com/randomuser/12345"), false);
  assert.equal(isOfficialSource("https://zhuanlan.zhihu.com/p/12345"), false);
  assert.equal(isOfficialSource("not-a-url"), false);
});

test("policy guardrails strip non-official links and force unverified when no official source exists", () => {
  const nonOfficial = [
    {
      title: "某博主解读韩国清关政策",
      url: "https://blog.example.com/customs",
      domain: "blog.example.com",
      snippet: "听说不允许进口",
      official: false,
      fetchedAt: Date.now(),
    },
  ];
  const guarded = applyPolicyAndPriceGuardrails({
    category: "policy",
    rawStatus: "verified",
    sources: nonOfficial,
  });
  assert.equal(guarded.status, "unverified");
  assert.equal(guarded.sources.length, 0);
  assert.deepEqual(buildCardTags("policy", guarded.status, guarded.sources), ["政策", "未核实"]);
});

test("price guardrails require full conditions and preserve verbal estimates without marking verified", () => {
  const source = {
    title: "Official Rate Sheet",
    url: "https://docs.stripe.com/pricing",
    domain: "docs.stripe.com",
    snippet: "2.9% + $0.30",
    official: true,
    fetchedAt: Date.now(),
  };
  const incomplete = applyPolicyAndPriceGuardrails({
    category: "price",
    rawStatus: "verified",
    sources: [source],
    priceInfo: { amount: "50000", currency: "KRW", verbalMention: "会上估价约 5 万韩元" },
  });
  assert.equal(incomplete.status, "needs_confirm");
  assert.deepEqual(
    buildCardTags("price", incomplete.status, incomplete.sources, incomplete.priceInfo),
    ["价格", "待确认", "口头估价"],
  );
});

test("parseDuckDuckGoHtml unwraps uddg redirect links and classifies official domains", () => {
  const html = `
    <div class="result">
      <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.mfds.go.kr%2Findex.do">식약처 공식 안내</a>
      <a class="result__snippet">화장품 수입 기준 및 공식 규정 안내입니다.</a>
    </div>
    <div class="result">
      <a class="result__a" href="https://example.org/blog">일반 블로그 글</a>
      <div class="result__snippet">참고용 블로그 요약</div>
    </div>
  `;
  const results = parseDuckDuckGoHtml(html, 5);
  assert.equal(results.length, 2);
  assert.equal(results[0].url, "https://www.mfds.go.kr/index.do");
  assert.equal(results[0].official, true);
  assert.equal(results[1].official, false);
});

test("extractJsonObject recovers JSON wrapped in markdown fences or surrounding text", () => {
  const parsed = extractJsonObject<{ status: string }>("好的，结果如下：\n```json\n{\"status\":\"unverified\"}\n```");
  assert.deepEqual(parsed, { status: "unverified" });
});

test("pure recording streams chunks to a dedicated folder and persists metadata and markdown summary", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pure-rec-test-"));
  try {
    const started = await startPureRecording(root);
    const chunk1 = Uint8Array.from([1, 2, 3, 4]).buffer;
    const chunk2 = Uint8Array.from([5, 6, 7, 8]).buffer;
    await appendPureRecordingChunk(started.id, chunk1);
    await appendPureRecordingChunk(started.id, chunk2);
    const saved = await stopPureRecording(started.id, 75);

    assert.equal(saved.durationSec, 75);
    assert.equal(saved.sizeBytes, 8);

    const listed = await listPureRecordings(root);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, started.id);

    const audio = new Uint8Array(await readPureRecordingAudio(root, started.id));
    assert.deepEqual([...audio], [1, 2, 3, 4, 5, 6, 7, 8]);

    const md = formatSummaryMarkdown(saved, {
      sections: [
        { title: "结论", items: ["确认采用 A 方案"] },
        { title: "待办", items: ["周五前提交报价"] },
      ],
    });
    assert.match(md, /# 会议纪要（纯录音）/);
    assert.match(md, /确认采用 A 方案/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});


test("sanitizeSearchQuery strips PII, file paths, URLs, and verbose punctuation", async () => {
  const { sanitizeSearchQuery } = await import("../electron/verify.js");
  const cleaned = sanitizeSearchQuery(
    '请查一下 /Users/alice/secret/报价单.pdf 里 user@company.com 说的 https://internal.corp/doc 韩国食药处 化妆品 通关 申报 010-1234-5678 site:go.kr',
  );
  assert.doesNotMatch(cleaned, /Users|secret|company\.com|internal\.corp|1234/);
  assert.match(cleaned, /韩国食药处/);
  assert.match(cleaned, /site:go\.kr$/);
});

test("prefilterAutoVerify skips greetings, short filler, and duplicate checked topics", async () => {
  const { prefilterAutoVerify } = await import("../electron/verify.js");
  assert.equal(prefilterAutoVerify("안녕하세요!").pass, false);
  assert.equal(prefilterAutoVerify("好的收到").pass, false);
  assert.equal(
    prefilterAutoVerify("韩国化妆品进口食药处标准通关预审流程是什么？", ["韩国化妆品进口食药处标准通关预审流程"]).pass,
    false,
  );
  assert.equal(
    prefilterAutoVerify("今年跨境电商个人通关固有符号是不是必须实名验证？", ["首单批发阶梯价格含税条件"]).pass,
    true,
  );
});

test("three-part custom glossary separates ASR fixes, fixed translations, and slang context", async () => {
  const { applyAsrFixes, findMatchingSlangs } = await import("../electron/glossary.js");
  const { sonioxContext } = await import("../electron/soniox.js");

  const glossary = {
    asrFixes: [{ id: "1", wrongVariants: ["보보니", "博博尼"], correctForm: "Boboni", note: "主品牌" }],
    translations: [{ id: "2", source: "올리브영", target: "Olive Young", kind: "brand" as const }],
    slangs: [{ id: "3", term: "내돈내산", definition: "自费购买真实测评", example: "진짜 내돈내산이에요." }],
  };

  const fixed = applyAsrFixes("이번에 보보니 신제품을 올리브영에 입점합니다.", glossary.asrFixes);
  assert.equal(fixed.text, "이번에 Boboni 신제품을 올리브영에 입점합니다.");
  assert.deepEqual(fixed.fixed, ["Boboni"]);

  const matchedSlang = findMatchingSlangs("이 후기는 협찬 아니고 내돈내산입니다.", glossary.slangs);
  assert.equal(matchedSlang.length, 1);
  assert.equal(matchedSlang[0].term, "내돈내산");

  const ctx = sonioxContext("跨境电商", "", "bilingual", glossary);
  assert.ok(ctx.terms?.includes("Boboni"));
  assert.ok(ctx.terms?.includes("올리브영"));
  assert.ok(ctx.terms?.includes("Olive Young"));
  assert.ok(ctx.terms?.includes("내돈내산"));
  // Only fixed translations enter translation_terms — NEVER asrFixes or slangs!
  assert.deepEqual(ctx.translation_terms, [{ source: "올리브영", target: "Olive Young" }]);
});

test("verifyUtterance weak vs strong depth tiers control search depth and exception extraction", async (t) => {
  const { verifyUtterance } = await import("../electron/verify.js");
  const fakeSettings = {
    sonioxKey: "",
    role: "",
    terms: "",
    aiProvider: "ollama" as const,
    aiBaseUrl: "http://127.0.0.1:11434/v1",
    aiModel: "solar-test",
    aiApiKey: "",
    ourRole: "中方供货方",
  };

  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    const prompt = String(body.messages?.[1]?.content ?? "");
    if (prompt.includes("查证路由助手")) {
      return Response.json({
        message: {
          content: JSON.stringify({
            category: "policy",
            queries: ["식약처 화장품 수입 통관", "화장품 표준통관예정보고"],
            exceptionQuery: "화장품 수입 통관 예외 적용범위 시행일",
            jurisdiction: "kr",
            verbalPrice: "",
          }),
        },
      });
    }
    return Response.json({
      message: {
        content: JSON.stringify({
          status: "verified",
          conclusionZh: "需办理标准通关预审。",
          conclusionKo: "표준통관예정보고가 필요합니다.",
          impactZh: "需配合提供成分表。",
          impactKo: "성분표를 제공해야 합니다.",
          adviceZh: "确认韩方进口责任商资质。",
          adviceKo: "한국 수입책임판매업자 자격을 확인하세요.",
          exceptionsZh: "自用小额直邮或特定样品满足豁免定量时可免除部分程序。",
          exceptionsKo: "자가사용 소액 직구 또는 특정 샘플은 일부 절차가 면제될 수 있습니다.",
          effectiveDate: "2026-01-01",
          scope: "韩国商业进口化妆品",
          usedSourceIndexes: [0],
        }),
      },
    });
  });

  const weakQueries: string[] = [];
  const weakCard = await verifyUtterance(
    { turnId: "t1", timestamp: Date.now(), original: "화장품 통관 규정이 어떻게 되나요?", depth: "weak" },
    fakeSettings,
    {
      search: async (q) => {
        weakQueries.push(q);
        return [{
          title: "식약처 안내",
          url: "https://www.mfds.go.kr/rule",
          domain: "mfds.go.kr",
          snippet: "공식 안내",
          official: true,
          fetchedAt: Date.now(),
        }];
      },
    },
  );
  assert.equal(weakQueries.length, 1);
  assert.ok(weakCard.tags.includes("弱档"));

  const strongQueries: string[] = [];
  const strongCard = await verifyUtterance(
    { turnId: "t2", timestamp: Date.now(), original: "화장품 통관 규정이 어떻게 되나요?", depth: "strong" },
    fakeSettings,
    {
      search: async (q) => {
        strongQueries.push(q);
        return [{
          title: "식약처 안내",
          url: "https://www.mfds.go.kr/rule",
          domain: "mfds.go.kr",
          snippet: "공식 안내 및 예외",
          official: true,
          fetchedAt: Date.now(),
        }];
      },
    },
  );
  assert.equal(strongQueries.length, 3);
  assert.ok(strongCard.tags.includes("强档"));
  assert.match(strongCard.exceptionsZh ?? "", /豁免/);
  assert.equal(strongCard.effectiveDate, "2026-01-01");
});

test("discoverHermesProfiles reads local Hermes config without exposing secrets in summary", async () => {
  const { writeFile, mkdir } = await import("node:fs/promises");
  const { discoverHermesProfiles } = await import("../electron/hermes.js");
  const home = await mkdtemp(path.join(os.tmpdir(), "hermes-fixture-"));
  try {
    const hermesDir = path.join(home, ".hermes");
    await mkdir(hermesDir, { recursive: true });
    await writeFile(
      path.join(hermesDir, "config.yaml"),
      "model:\n  default: upstage/solar-mini-4-5:free\n  provider: nous\n  base_url: https://inference-api.nousresearch.com/v1\n",
    );
    await writeFile(
      path.join(hermesDir, "auth.json"),
      JSON.stringify({ providers: { nous: { agent_key: "secret-nous-token" } } }),
    );
    await writeFile(path.join(hermesDir, ".env"), "OPENROUTER_API_KEY=sk-or-secret\n");

    const profiles = await discoverHermesProfiles(home);
    assert.ok(profiles.length >= 2);
    assert.equal(profiles[0].summary.model, "upstage/solar-mini-4-5:free");
    assert.equal("apiKey" in profiles[0].summary, false);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});


test("exportLiveMeetingFolder writes independent meeting folder preserving utterance <-> card <-> source links", async () => {
  const { writeFile, readFile } = await import("node:fs/promises");
  const { exportLiveMeetingFolder } = await import("../electron/meeting-export.js");
  const root = await mkdtemp(path.join(os.tmpdir(), "meeting-export-test-"));
  try {
    const fakeAudio = path.join(root, "raw-live.webm");
    await writeFile(fakeAudio, Buffer.from([26, 69, 223, 163]));

    const exported = await exportLiveMeetingFolder(
      root,
      {
        sessionKey: "sess-abc12345",
        startedAt: 1765500000000,
        brief: {
          topic: "韩国美妆渠道首单对齐",
          focusPoints: ["食药处通关", "首单MOQ"],
          extractedTerms: ["Olive Young"],
          ourEntity: "中方品牌方",
          ourBoundary: "FOB供货，不含韩国本地清关",
          confirmed: true,
          autoVerify: true,
          updatedAt: 1765500000000,
        },
        verifyDepth: "strong",
        utterances: [
          {
            turnId: "turn-1",
            timestamp: 1765500010000,
            original: "화장품 샘플도 식약처 신고 대상인가요?",
            translation: "化妆品小样也属于食药处申报对象吗？",
            sourceLanguage: "ko",
            targetLanguage: "zh",
            speaker: "2",
          },
        ],
        cards: [
          {
            card: {
              id: "uuid-card-1",
              turnId: "turn-1",
              timestamp: 1765500010000,
              triggerOriginal: "화장품 샘플도 식약처 신고 대상인가요?",
              triggerTranslation: "化妆品小样也属于食药处申报对象吗？",
              category: "policy",
              status: "verified",
              depth: "strong",
              tags: ["政策", "官方已核实", "强档"],
              searchQueries: ["화장품 샘플 식약처 통관"],
              conclusionZh: "促销赠品小样仍需办理标准通关预审。",
              conclusionKo: "판촉용 샘플도 표준통관예정보고 대상입니다.",
              impactZh: "需提前备齐成分文件。",
              impactKo: "성분 서류를 미리 준비해야 합니다.",
              adviceZh: "确认韩方进口商申报进度。",
              adviceKo: "한국 수입사의 신고 일정을 확인하세요.",
              exceptionsZh: "仅限展会展示非卖品满足限量时豁免。",
              sources: [
                {
                  title: "식약처 공식 안내",
                  url: "https://www.mfds.go.kr/sample-policy",
                  domain: "mfds.go.kr",
                  snippet: "샘플 통관 안내",
                  official: true,
                  fetchedAt: 1765500012000,
                },
              ],
              model: "solar-pro2",
              createdAt: 1765500013000,
            },
            followUps: [
              { question: "需要几天？", answerZh: "一般 3-5 个工作日。", answerKo: "보통 3~5영업일 소요됩니다." },
            ],
          },
        ],
        summary: {
          sections: [
            { title: "结论", items: ["由韩方负责食药处通关预审"] },
            { title: "待办", items: ["中方周五前提供英文INCI成分表"] },
          ],
        },
      },
      [fakeAudio],
    );

    assert.equal(exported.utteranceCount, 1);
    assert.equal(exported.cardCount, 1);
    assert.equal(exported.sourceCount, 1);
    assert.equal(exported.copiedAudioCount, 1);
    assert.match(path.basename(exported.folderPath), /^会议-\d{8}-\d{6}-韩国美妆渠道首单对齐$/);

    const bundle = JSON.parse(await readFile(exported.meetingJsonPath, "utf8"));
    assert.deepEqual(bundle.utterances[0].cardLabels, ["CARD-1"]);
    assert.deepEqual(bundle.cards[0].sourceIds, ["SRC-1"]);
    assert.deepEqual(bundle.sources[0].referencedByCardIds, ["CARD-1"]);
    assert.deepEqual(bundle.sources[0].referencedByTurnIds, ["turn-1"]);
    assert.deepEqual(bundle.links[0], {
      turnId: "turn-1",
      turnTime: bundle.utterances[0].time,
      triggerOriginal: "화장품 샘플도 식약처 신고 대상인가요?",
      cardLabel: "CARD-1",
      cardId: "uuid-card-1",
      sourceIds: ["SRC-1"],
      sourceUrls: ["https://www.mfds.go.kr/sample-policy"],
    });

    const transcriptMd = await readFile(exported.transcriptPath, "utf8");
    const cardsMd = await readFile(exported.cardsPath, "utf8");
    const summaryMd = await readFile(exported.summaryPath, "utf8");
    assert.match(transcriptMd, /\[CARD-1\]\(\.\/cards\.md#card-1\)/);
    assert.match(cardsMd, /\.\/transcript\.md#turn-turn-1/);
    assert.match(cardsMd, /\[SRC-1\].*https:\/\/www\.mfds\.go\.kr\/sample-policy/);
    assert.match(summaryMd, /由韩方负责食药处通关预审/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Magpie loopback detection, bridge config parser, and agent plugin contract work cleanly", async () => {
  const { writeFile, mkdir } = await import("node:fs/promises");
  const { isLocalLoopbackUrl, readMagpieBridgeConnection } = await import("../electron/magpie.js");
  const plugin = await import("../magpie/translate.agent.js");

  assert.equal(isLocalLoopbackUrl("http://127.0.0.1:3425/v1"), true);
  assert.equal(isLocalLoopbackUrl("http://localhost:3425/v1"), true);
  assert.equal(isLocalLoopbackUrl("https://api.openai.com/v1"), false);

  assert.equal(plugin.agent.id, "translate");
  const connected = plugin.connect({
    model: "group/default",
    gateway: { v1: "http://127.0.0.1:3425/v1", key: "mgp-local" },
  });
  assert.equal(connected.model, "group/default");
  assert.equal(connected.connection.baseURL, "http://127.0.0.1:3425/v1");

  const home = await mkdtemp(path.join(os.tmpdir(), "magpie-bridge-test-"));
  try {
    const dir = path.join(home, ".config", "translate-magpie");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "connection.json"), JSON.stringify(connected));
    const parsed = await readMagpieBridgeConnection(home);
    assert.deepEqual(parsed, {
      model: "group/default",
      baseUrl: "http://127.0.0.1:3425/v1",
      apiKey: "mgp-local",
    });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});


test("parseGlossaryMarkdown parses headings, tables, arrows, and slang definitions into 3 categories", async () => {
  const { parseGlossaryMarkdown } = await import("../electron/glossary.js");
  const md = `
## 名字/专名听错纠偏
- 보보니, 博博尼 -> Boboni | 主品牌
| 错词 | 正确写法 | 备注 |
| --- | --- | --- |
| 酷庞, 쿠방 | Coupang | 韩国平台 |

## 固定译法
- 올리브영 → Olive Young | 品牌
- 식약처 -> 韩国食药处 | 术语

## 网络流行语
- 내돈내산：我自己花钱买的（非广告） | 例句：진짜 내돈내산 후기예요.
`;
  const parsed = parseGlossaryMarkdown(md);
  assert.equal(parsed.asrFixes.length, 2);
  assert.deepEqual(parsed.asrFixes[0].wrongVariants, ["보보니", "博博尼"]);
  assert.equal(parsed.asrFixes[0].correctForm, "Boboni");
  assert.equal(parsed.asrFixes[1].correctForm, "Coupang");

  assert.equal(parsed.translations.length, 2);
  assert.equal(parsed.translations[0].source, "올리브영");
  assert.equal(parsed.translations[0].target, "Olive Young");
  assert.equal(parsed.translations[0].kind, "brand");

  assert.equal(parsed.slangs.length, 1);
  assert.equal(parsed.slangs[0].term, "내돈내산");
  assert.match(parsed.slangs[0].definition, /我自己花钱买的/);
  assert.match(parsed.slangs[0].example ?? "", /진짜 내돈내산/);
});
