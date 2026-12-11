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
