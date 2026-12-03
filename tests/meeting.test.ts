import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { analyzeConversation, askWorkQuestion, buildMeetingSummaryPrompt, summarizeMeeting } from "../electron/ai.js";
import { SonioxTurns } from "../electron/soniox.js";
import { WorkIndex } from "../electron/work-context.js";
import { isQuestion } from "../src/meeting.js";

test("preindex searches older files without touching disk and updates changed or removed files", async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), "translate-index-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(path.join(folder, "资料"));
  const evidence = path.join(folder, "资料", "2024-02-01 答辩.md");
  const sections = Array.from({ length: 25 }, (_, i) => `## 说明 ${i}\n日常材料\n`).join("\n");
  await writeFile(evidence, sections + "\n## 样本量\n留存分组样本量为 37 人。");
  for (let i = 10; i < 19; i++) await writeFile(path.join(folder, `2026-11-${i} 日报.md`), "今天完成视频剪辑。");

  const index = new WorkIndex(folder);
  const progress: number[] = [];
  assert.deepEqual(await index.refresh((done) => progress.push(done)), { total: 10, unreadable: 0 });
  assert.deepEqual(progress, [0, 10]);
  assert.ok(index.latest().recentSources.every((source) => !source.includes("答辩")));

  await rm(evidence);
  const start = performance.now();
  const match = index.search("留存分组的样本量是多少？");
  t.diagnostic(`Cached lookup: ${(performance.now() - start).toFixed(2)} ms (10 fixture files, no model)`);
  assert.equal(match?.sections[0].title, "资料/2024-02-01 答辩.md · 样本量");
  assert.match(match!.sections[0].content, /37 人/);

  await writeFile(evidence, "\n## 样本量\n留存分组样本量已改为 48 人。");
  await index.refresh();
  assert.match(index.search("留存分组样本量")!.sections[0].content, /48 人/);
  await rm(evidence);
  await index.refresh();
  assert.equal(index.search("留存分组样本量"), undefined);
});

test("Soniox pairs delayed translations with chronological speech turns across language changes", () => {
  const turns = new SonioxTurns();
  const token = (text: string, language: string, is_final = true) => ({ text, language, is_final });
  const end = { text: "<end>", is_final: true };
  const translated = (text: string, source_language: string, is_final = true) =>
    ({ text, source_language, is_final, translation_status: "translation" });
  const first = turns.accept({ tokens: [token("표본이", "ko", false)] });
  assert.equal(first[0].original, "표본이");
  const second = turns.accept({ tokens: [
    { ...token("표본은 몇 명인가요?", "ko"), start_ms: 200 }, end,
    token("有三十七人。", "zh"), end,
    translated("样本有多少人？", "ko"), translated("37명입니다.", "zh"),
    token("다음 질문입니다.", "ko", false),
  ] });
  assert.deepEqual(second.map(({ id, original, translation, final, sourceLanguage }) => [id, original, translation, final, sourceLanguage]), [
    [0, "표본은 몇 명인가요?", "样本有多少人？", true, "ko"],
    [1, "有三十七人。", "37명입니다.", true, "zh"],
    [2, "다음 질문입니다.", "", false, "ko"],
  ]);
  assert.equal(second[0].startMs, 200);
  const partial = turns.accept({ tokens: [translated("下一个", "ko", false)] });
  assert.equal(partial[0].id, 2);
  assert.equal(partial[0].original, "다음 질문입니다.");
  assert.equal(partial[0].translation, "下一个");
  const last = turns.accept({ tokens: [token("다음 질문입니다.", "ko"), end, translated("这是下一个问题。", "ko")] });
  assert.equal(last[0].final, true);
  assert.equal(last[0].translation, "这是下一个问题。");
});

test("automatic question filter rejects greetings and transitions while allowing follow-ups", () => {
  for (const text of ["您好？", "안녕하십니까?", "Can you hear me?", "然后接下来我们说一下数据。", "我也不知道为什么。", "谢谢。"])
    assert.equal(isQuestion(text), false, text);
  for (const text of ["能否说明数据来源", "那误差呢", "样本量是多少？", "감사합니다. 표본 수는 몇인가요", "How was the sample selected?", "So how did you validate this?"])
    assert.equal(isQuestion(text), true, text);
});

test("meeting summaries use distinct structures and review the beginning of long transcripts", async (t) => {
  assert.match(buildMeetingSummaryPrompt("第一轮追问", "live"), /当前议题.*已确认事项.*未回答的问题/);
  assert.match(buildMeetingSummaryPrompt("第二轮追问", "final"), /结论.*待办.*反复追问/);
  const prompts: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    const body = JSON.parse(options.body as string);
    const prompt = body.messages[1].content;
    prompts.push(prompt);
    const content = prompt.startsWith("把下面") ? "阶段笔记" :
      JSON.stringify({ 结论: ["保留对照组"], 待办: [], 反复追问: ["样本量"] });
    return Response.json({ message: { content } });
  });
  const result = await summarizeMeeting("最初提问\n" + "中途发言资料\n".repeat(3000) + "最后一次追问", "final", {
    sonioxKey: "", role: "", terms: "", aiProvider: "ollama", aiBaseUrl: "", aiModel: "fake", aiApiKey: "",
  });
  assert.match(prompts[0], /最初提问/);
  assert.match(prompts.at(-2)!, /最后一次追问/);
  assert.match(prompts.at(-1)!, /阶段笔记/);
  assert.deepEqual(result.sections.map(({ items }) => items), [["保留对照组"], [], ["样本量"]]);
});

test("live answers stream Ollama and SSE fragments before the request completes", async (t) => {
  const settings = { sonioxKey: "", role: "", terms: "", aiBaseUrl: "https://example.test", aiModel: "fake", aiApiKey: "" };
  const responses = {
    ollama: ['{"message":{"content":"<ko>37명입니다."}}\n', '{"message":{"content":"</ko><zh>37 人。</zh>"}}\n'],
    compatible: ['data: {"choices":[{"delta":{"content":"<ko>37명입니다."}}]}\n\n', 'data: {"choices":[{"delta":{"content":"</ko><zh>37 人。</zh>"}}]}\n\ndata: [DONE]\n\n'],
    anthropic: ['event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"text":"<ko>37명입니다."}}\n\n',
      'data: {"type":"content_block_delta","delta":{"text":"</ko><zh>37 人。</zh>"}}\n\n'],
  } as const;

  for (const aiProvider of ["ollama", "compatible", "anthropic"] as const) {
    const encoder = new TextEncoder();
    const partials: string[] = [];
    let deliverRest: () => void;
    const first = new Promise<void>((resolve) => {
      deliverRest = resolve;
    });
    const mock = t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
      assert.equal(JSON.parse(options.body as string).stream, true);
      const [initial, rest] = responses[aiProvider].map((part) => encoder.encode(part));
      const body = new ReadableStream({
        async start(controller) {
          controller.enqueue(initial.slice(0, initial.length - 3));
          controller.enqueue(initial.slice(-3));
          await first;
          controller.enqueue(rest);
          if (aiProvider !== "compatible") controller.close();
        },
      });
      return new Response(body, { headers: { "Content-Type": aiProvider === "ollama" ? "application/x-ndjson" : "text/event-stream" } });
    });
    try {
      const answer = await analyzeConversation("样本量是多少？", { ...settings, aiProvider }, undefined, undefined, ({ answer }) => {
        partials.push(answer);
        if (partials.length === 1) deliverRest();
      });
      assert.equal(answer.answer, "37 人。");
      assert.equal(answer.ko, "37명입니다.");
      assert.deepEqual(partials, ["37명입니다.", "37 人。"]);
    } finally {
      mock.mock.restore();
    }
  }
});

test("live and work answers both send the two-part bilingual rules as a system message", async (t) => {
  const messagesReceived: { role: string; content: string }[][] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    messagesReceived.push(JSON.parse(options.body as string).messages);
    return Response.json({ message: { content: [
      "<ko>언급률은 15.5%이며 비교 기준이 필요합니다.",
      "이렇게 말씀하시면 됩니다. 같은 기준의 수치가 있는지 확인하겠습니다.</ko>",
      "<zh>目前提及率是 15.5%，还需确认比较基准。",
      "我建议你这样说：我先确认有没有同口径的数据。</zh>",
      "<citation>品牌报告.md · 提及率</citation>",
    ].join("\n\n") } });
  });
  const settings = { sonioxKey: "", role: "", terms: "", aiProvider: "ollama" as const, aiBaseUrl: "", aiModel: "test", aiApiKey: "" };
  const context = {
    folder: "/fixture", source: "品牌报告.md", modifiedAt: 1, recentSources: [],
    sections: [{ title: "品牌报告.md · 提及率", content: "品牌提及率 15.5%，未列同口径基准。" }],
  };
  for (const answer of [
    await analyzeConversation("对方：15.5% 算好吗？", settings, context),
    await askWorkQuestion(context, "15.5% 算好吗？", settings),
  ]) {
    assert.match(answer.ko!, /15\.5%[^]+자료를 바탕으로 이렇게 말씀하시면 됩니다/);
    assert.match(answer.zh!, /15\.5%[^]+根据你的资料，我建议你这样说：/);
    assert.equal(answer.citation, "品牌报告.md · 提及率");
  }
  const withoutFiles = await analyzeConversation("15.5% 算好吗？", settings);
  assert.match(withoutFiles.zh!, /我建议你这样说：/);
  assert.doesNotMatch(withoutFiles.zh!, /根据你的资料/);
  assert.equal(withoutFiles.citation, undefined);
  for (const [system, user] of messagesReceived.slice(0, 2)) {
    assert.equal(system.role, "system");
    assert.match(system.content, /每种语言固定两段/);
    assert.match(system.content, /仅用字幕时.*我建议你这样说/);
    assert.match(system.content, /不要编造行业基准/);
    assert.equal(user.role, "user");
    assert.match(user.content, /未列同口径基准/);
  }
});
