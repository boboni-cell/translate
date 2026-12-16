import { test, expect, _electron as electron } from "@playwright/test";
import path from "node:path";
import os from "node:os";
import { mkdtemp, mkdir, rm, readFile, writeFile, realpath } from "node:fs/promises";

test("browser preview is explicit and service settings never start recording", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByText("当前为浏览器界面预览。实时翻译请运行桌面应用。"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "开始翻译", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "配置翻译服务" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("button", { name: "保存设置" })).toBeDisabled();
  await page.getByLabel("职业 / 专业（可选）").selectOption("academic");
  await page.getByRole("button", { name: "点开查看专业术语" }).click();
  await expect(page.getByLabel("专业术语（可选）")).toHaveValue(/thesis/);
  await page.getByLabel("职业 / 专业（可选）").selectOption("visual");
  await expect(page.getByText("本地专业词库")).toBeVisible();
  await expect(page.getByLabel("专业术语（可选）")).toHaveValue(/ビジュアルデザイン/);
  await expect(page.getByLabel("专业术语（可选）")).toHaveValue(/visual communication/);
  await page.getByLabel("职业 / 专业（可选）").selectOption("custom");
  await expect(page.getByLabel("自定义职业 / 专业名称")).toBeVisible();
  await page.screenshot({ path: "test-results/settings.png" });
  await page.getByRole("button", { name: "关闭设置" }).click();
  await page.getByRole("button", { name: /AI 模型/ }).click();
  await expect(page.getByRole("heading", { name: "AI 模型设置" })).toBeVisible();
  await expect(page.getByLabel("模型厂商")).toBeVisible();
  await expect(page.getByLabel("模型名称")).toHaveValue("qwen3.8:27b");
  await page.getByLabel("模型厂商").selectOption("xai");
  await expect(page.getByLabel("API Base URL")).toBeVisible();
  await expect(page.getByLabel("API Base URL")).toHaveValue("https://api.x.ai/v1");
  await expect(page.getByLabel("AI API Key")).toBeVisible();
  await page.getByLabel("模型厂商").selectOption("anthropic");
  await expect(page.getByLabel("API Base URL")).toHaveValue("https://api.anthropic.com/v1");
  await expect(page.getByLabel("模型名称")).toHaveValue("claude-sonnet-5");
  await page.getByLabel("模型厂商").selectOption("siliconflow");
  await expect(page.getByLabel("API Base URL")).toHaveValue("https://api.siliconflow.cn/v1");
  await page.getByLabel("模型厂商").selectOption("nanogpt");
  await expect(page.getByLabel("API Base URL")).toHaveValue("https://api.nano-gpt.com/api/v1");
  await expect(page.getByLabel("模型名称")).toHaveValue("auto-model");
  await page.getByRole("button", { name: "关闭设置" }).click();
  await page.screenshot({ path: "test-results/workspace.png" });
});

test("stream updates retain one row and clear discards the session", async ({
  page,
}) => {
  await page.addInitScript(() => {
    let listener: (event: unknown) => void;
    Object.assign(window, {
      testEmit: (event: unknown) => listener(event),
      desktop: {
        settings: async () => ({
          soniox: true,
          secureStorage: true,
        }),
        onEvent: (fn: typeof listener) => {
          listener = fn;
          return () => {};
        },
        pause: async () => listener({ type: "status", state: "paused" }),
        clear: async () => {},
        askConversation: async () => ({
          answer: "对方希望你确认修改期限。建议回答：我确认一下，明天完成可以吗？",
          source: "当前对话", model: "qwen3.8:27b",
        }),
      },
    });
  });
  await page.goto("/");
  await page.evaluate(() => {
    const emit = (window as any).testEmit;
    emit({
      type: "segment",
      id: "a",
      original: "안녕하세요.",
      timestamp: Date.now(),
      confidence: 0.95,
    });
    emit({
      type: "segment",
      id: "b",
      original: "감사합니다.",
      timestamp: Date.now(),
      confidence: 0.6,
    });
    emit({ type: "translation", id: "b", text: "谢谢。", latency: 100 });
    emit({ type: "translation", id: "a", text: "你好。", latency: 0 });
    emit({ type: "segment", id: "a", original: "안녕하세요. 반갑습니다.", timestamp: Date.now(), confidence: 0.95 });
  });
  const rows = page.locator(".transcript-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("你好。");
  await expect(rows.nth(0)).toContainText("반갑습니다.");
  await expect(rows.nth(1)).toContainText("감사합니다.");
  await expect(rows.nth(1)).toContainText("谢谢。");
  await expect(rows.nth(1)).toContainText("识别待确认");
  await page.getByLabel("翻译方向").selectOption("zh");
  await expect(page.locator(".column-head")).toContainText("自动识别语言");
  await expect(page.locator(".column-head")).toContainText("翻译为中文");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("原文");
  await page.getByLabel("翻译方向").selectOption("ko");
  await expect(page.getByLabel("翻译方向")).toHaveValue("ko");
  await page.getByRole("button", { name: "帮我回答" }).click();
  await expect(page.getByText(/对方希望你确认修改期限/)).toBeVisible();
  await expect(page.getByText(/来源：当前对话/)).toBeVisible();
  await page.screenshot({ path: "test-results/subtitles.png" });
  await page.evaluate(() => {
    const emit = (window as any).testEmit;
    emit({ type: "turn", id: "one", original: "안녕하세요.", translation: "你好。",
      timestamp: Date.now(), final: true, speaker: "1" });
    emit({ type: "turn", id: "two", original: "谢谢。", translation: "감사합니다.",
      timestamp: Date.now(), final: true, speaker: "1" });
  });
  await expect(rows.nth(0)).toContainText("说话人 1 · 身份未确认");
  await page.evaluate(() => (window as any).testEmit({ type: "speaker-match", turnId: "one", name: "我" }));
  await expect(rows.nth(0).getByText("说话人 1 · 我", { exact: true })).toBeVisible();
  await expect(rows.nth(0)).toContainText("你好。");
  await expect(rows.nth(1)).toContainText("说话人 1 · 身份未确认");
  await page.getByRole("button", { name: "清除字幕", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "清除字幕", exact: true })
    .click();
  await expect(rows).toHaveCount(0);
  await expect(page.getByText("准备好，开始一段对话")).toBeVisible();
});

test("live assistance switches triggers and summarizes the transcript captured at each click", async ({ page }) => {
  await page.addInitScript(() => {
    let listener: (event: unknown) => void;
    const answers: string[] = [];
    const summaries: { transcript: string; mode: string }[] = [];
    let finishSummary: () => void;
    Object.assign(window, {
      testEmit: (event: unknown) => listener(event),
      answers, summaries, finishSummary: () => finishSummary(),
      desktop: {
        settings: async () => ({ soniox: true, secureStorage: true }),
        onEvent: (fn: typeof listener) => { listener = fn; return () => {}; },
        askConversation: async (_transcript: string, question: string) => {
          answers.push(question);
          return { answer: question, source: "当前对话", model: "测试模型" };
        },
        summarizeMeeting: async (transcript: string, mode: string) => {
          summaries.push({ transcript, mode });
          if (summaries.length === 1) await new Promise<void>((resolve) => { finishSummary = resolve; });
          return { sections: mode === "live"
            ? [{ title: "当前议题", items: ["样本量"] }, { title: "已确认事项", items: [] }, { title: "未回答的问题", items: [] }]
            : [{ title: "结论", items: [] }, { title: "待办", items: [] }, { title: "反复追问", items: ["样本量"] }] };
        },
      },
    });
  });
  await page.goto("/");
  const emitTurn = (id: string, original: string, final = true) => page.evaluate(({ id, original, final }) => {
    (window as any).testEmit({ type: "turn", id, original, timestamp: Date.now(), final });
  }, { id, original, final });
  const getAnswers = () => page.evaluate(() => (window as any).answers as string[]);
  await page.evaluate(() => (window as any).testEmit({ type: "status", state: "listening" }));
  const mode = page.getByLabel("回答触发方式");
  await expect(mode).toHaveValue("manual");
  await emitTurn("1", "样本量是多少？");
  await expect(page.getByRole("button", { name: "帮我回答" })).toBeEnabled();
  expect(await getAnswers()).toEqual([]);
  await page.keyboard.press("Control+Enter");
  await expect(page.locator(".conversation-answer")).toContainText("样本量是多少？");
  await mode.selectOption("auto");
  await emitTurn("2", "您好？");
  await emitTurn("3", "然后接下来我们说一下数据。");
  await emitTurn("4", "那对照组", false);
  await page.getByRole("button", { name: "总结到目前为止" }).click();
  await expect(page.getByRole("button", { name: "生成会后纪要" })).toBeDisabled();
  expect(await getAnswers()).toEqual(["样本量是多少？"]);
  await emitTurn("4", "那对照组的样本量呢？");
  await expect.poll(getAnswers).toEqual(["样本量是多少？", "那对照组的样本量呢？"]);
  await emitTurn("5", "新议题：访谈。");
  await page.evaluate(() => (window as any).finishSummary());
  await expect(page.getByRole("region", { name: "会议总结" })).toContainText("当前议题");
  await page.getByRole("button", { name: "总结到目前为止" }).click();
  await mode.selectOption("manual");
  await emitTurn("6", "访谈时长是多少？");
  await page.evaluate(() => (window as any).testEmit({ type: "status", state: "paused" }));
  await page.getByRole("button", { name: "生成会后纪要" }).click();
  await expect(page.getByRole("region", { name: "会议总结" })).toContainText("反复追问");

  const summaries = await page.evaluate(() => (window as any).summaries as { transcript: string; mode: string }[]);
  expect(summaries.map((item) => item.mode)).toEqual(["live", "live", "final"]);
  expect(summaries[0].transcript).toContain("[未定稿] 那对照组");
  expect(summaries[0].transcript).not.toContain("新议题：访谈");
  expect(summaries[1].transcript).toContain("新议题：访谈");
  expect(summaries[2].transcript).toContain("访谈时长是多少？");
  expect(await getAnswers()).toHaveLength(2);
});

test("caption history scrolls independently while the bilingual assistant streams, follows up, and can close", async ({ page }) => {
  await page.addInitScript(() => {
    const listeners = new Set<(event: unknown) => void>();
    const emit = (event: unknown) => listeners.forEach((listener) => listener(event));
    let finish: (() => void) | undefined;
    const requests: { question: string; history: string; id: string }[] = [];
    const cancelled: string[] = [];
    Object.assign(window, {
      testEmit: emit, requests, cancelled, finishAnswer: () => finish?.(),
      desktop: {
        settings: async () => ({ soniox: true, secureStorage: true }),
        onEvent: (listener: (event: unknown) => void) => { listeners.add(listener); return () => listeners.delete(listener); },
        async askConversation(_transcript: string, question: string, _translation: string, id: string, history: string) {
          requests.push({ question, history, id });
          emit({ type: "answer-progress", requestId: id, answer: { ko: "표본 수는", source: "当前对话", model: "测试" } });
          await new Promise<void>((resolve) => { finish = resolve; });
          return { answer: "有 37 人。", ko: "37명입니다.", zh: "有 37 人。", source: "当前对话", model: "测试" };
        },
        async cancelAnswer(id: string) { cancelled.push(id); finish?.(); },
      },
    });
  });
  await page.goto("/");
  await page.evaluate(() => {
    const emit = (window as any).testEmit;
    for (let i = 0; i < 40; i++) {
      emit({ type: "turn", id: String(i), original: i % 2 ? `中文发言 ${i}` : `한국어 발언 ${i}`,
        translation: i % 2 ? `한국어 번역 ${i}` : `中文翻译 ${i}`, sourceLanguage: i % 2 ? "zh" : "ko",
        targetLanguage: i % 2 ? "ko" : "zh", timestamp: Date.now() + i * 1000, final: true });
    }
  });
  const transcript = page.getByLabel("字幕时间线");
  const rows = transcript.locator(".transcript-row");
  await expect(rows).toHaveCount(40);
  await expect(rows.nth(0)).toContainText("中文翻译 0");
  await expect(rows.nth(1)).toContainText("한국어 번역 1");
  const height = (await transcript.boundingBox())!.height;
  expect(height).toBeGreaterThan(490);
  await transcript.evaluate((el) => { el.scrollTop = 0; });
  await expect(page.getByRole("button", { name: "回到最新" })).toBeVisible();
  await page.evaluate(() => (window as any).testEmit({ type: "turn", id: "40", original: "最新发言", final: true, timestamp: Date.now() }));
  await expect(rows).toHaveCount(41);
  expect(await transcript.evaluate((el) => el.scrollTop)).toBe(0);
  await page.getByRole("button", { name: "回到最新" }).click();
  expect(await transcript.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

  await page.getByRole("button", { name: "AI 建议", exact: true }).click();
  const pane = page.getByRole("complementary", { name: "AI 建议" });
  await expect(pane.getByText("AI 建议 · 中韩双语", { exact: true })).toBeVisible();
  const question = pane.getByLabel("输入现场问题");
  await question.fill("样本量是多少？");
  await question.press("Enter");
  await expect(pane.locator('[lang="ko"]')).toHaveText("표본 수는");
  await expect(pane.locator('[lang="zh"]')).toHaveCount(0);
  expect((await transcript.boundingBox())!.height).toBe(height);
  await page.evaluate(() => (window as any).finishAnswer());
  await expect(pane.locator('[lang="zh"]')).toHaveText("有 37 人。");
  await question.fill("那对照组呢？");
  await pane.getByRole("button", { name: "发送" }).click();
  await expect(pane.locator(".conversation-answer")).toHaveCount(2);
  const requests = await page.evaluate(() => (window as any).requests);
  expect(requests[1].history).toContain("样本量是多少？");
  expect(requests[1].history).toContain("有 37 人。");
  await pane.getByRole("button", { name: "关闭 AI 建议" }).click();
  await expect(pane).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).cancelled)).toEqual([requests[1].id]);
  expect(await page.evaluate(() => document.documentElement.scrollTop)).toBe(0);
  await page.setViewportSize({ width: 850, height: 640 });
  expect((await transcript.boundingBox())!.height).toBeGreaterThan(310);
  await expect(page.getByRole("button", { name: "开始翻译", exact: true })).toBeInViewport();
});

test("the assistant divider resizes both layouts and remembers them", async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, {
    desktop: { settings: async () => ({ soniox: true }), onEvent: () => () => {} },
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "AI 建议", exact: true }).click();
  const pane = page.getByRole("complementary", { name: "AI 建议" });
  const transcript = page.getByLabel("字幕时间线");
  const width = (await pane.boundingBox())!.width;
  const transcriptHeight = (await transcript.boundingBox())!.height;
  const vertical = page.getByRole("separator", { name: "调整 AI 侧栏宽度" });
  const rightHandle = (await vertical.boundingBox())!;
  await page.mouse.move(rightHandle.x + rightHandle.width / 2, rightHandle.y + 80);
  await page.mouse.down();
  await page.mouse.move(rightHandle.x - 118, rightHandle.y + 80, { steps: 6 });
  await page.mouse.up();
  const widened = (await pane.boundingBox())!.width;
  expect(widened).toBeGreaterThan(width + 85);
  expect((await transcript.boundingBox())!.height).toBe(transcriptHeight);

  await pane.getByRole("button", { name: "移到上方" }).click();
  const horizontal = page.getByRole("separator", { name: "调整 AI 面板高度" });
  const topHandle = (await horizontal.boundingBox())!;
  const upperPane = (await pane.boundingBox())!;
  expect(upperPane.y).toBeLessThan((await transcript.boundingBox())!.y);
  await page.mouse.move(topHandle.x + 110, topHandle.y + topHandle.height / 2);
  await page.mouse.down();
  await page.mouse.move(topHandle.x + 110, topHandle.y + 75, { steps: 6 });
  await page.mouse.up();
  const taller = (await pane.boundingBox())!.height;
  expect(taller).toBeGreaterThan(upperPane.height + 45);
  await horizontal.press("ArrowUp");
  expect((await pane.boundingBox())!.height).toBeLessThan(taller);

  const savedHeight = await horizontal.getAttribute("aria-valuenow");
  await page.reload();
  await page.getByRole("button", { name: "AI 建议", exact: true }).click();
  await expect(horizontal).toHaveAttribute("aria-valuenow", savedHeight!);
  await pane.getByRole("button", { name: "移到右侧" }).click();
  expect((await pane.boundingBox())!.width).toBeCloseTo(widened);
  await pane.getByRole("button", { name: "关闭 AI 建议" }).click();
  await expect(vertical).toHaveCount(0);
});

test("connected local work files render structured daily content", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { desktop: {
      settings: async () => ({ soniox: true, secureStorage: true, voiceprint: false, workSource: "/vault" }),
      onEvent: () => () => {},
      readWorkContext: async () => ({
        folder: "/vault", source: "每日记录/2026-11-23 日报.md", modifiedAt: Date.now(),
        sections: [
          { title: "工作内容", content: "完成官网首页修改" },
          { title: "阻塞/风险", content: "等待老板确认视频" },
        ],
        recentSources: ["每日记录/2026-11-23 日报.md"],
      }),
      localModelStatus: async () => ({ available: true, model: "qwen3.8:27b", message: "本地模型已就绪" }),
      analyzeWorkContext: async () => ({
        overview: "正在修改官网并准备视频交付。", completed: ["完成官网首页修改"],
        decisions: [], risks: ["等待老板确认视频"], nextSteps: ["检查预览站"],
        needsConfirmation: ["老板确认视频版本"], source: "每日记录/2026-11-23 日报.md",
      }),
      askWorkContext: async () => ({
        answer: "老板希望先确认视频版本，再继续交付。", model: "qwen3.8:27b",
        source: "每日记录/2026-11-23 日报.md",
      }),
      disconnectWorkSource: async () => ({ soniox: true, secureStorage: true, voiceprint: false }),
      chooseWorkSource: async () => ({ soniox: true, secureStorage: true, voiceprint: false, workSource: "/vault" }),
    } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /工作文件/ }).click();
  await expect(page.getByRole("dialog")).toContainText("每日记录/2026-11-23 日报.md");
  await expect(page.getByRole("dialog")).toContainText("完成官网首页修改");
  await expect(page.getByRole("dialog")).toContainText("等待老板确认视频");
  await page.getByRole("button", { name: "本地 AI 总结" }).click();
  await expect(page.getByRole("dialog")).toContainText("正在修改官网并准备视频交付");
  await expect(page.getByRole("dialog")).toContainText("老板确认视频版本");
  await page.getByLabel("根据工作资料提问").fill("老板让我做什么？");
  await page.getByRole("button", { name: "提问", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("老板希望先确认视频版本");
  await page.getByLabel("根据工作资料提问").fill("那交付时间呢？");
  await page.getByLabel("根据工作资料提问").press("Enter");
  await expect(page.getByRole("dialog").locator(".conversation-answer")).toHaveCount(2);
  await page.getByRole("button", { name: "关闭资料回答" }).click();
  await expect(page.getByRole("dialog").locator(".conversation-answer")).toHaveCount(0);
});

test("Electron opens with sandboxed preload and denies start without consent", async () => {
  const profile = await mkdtemp(path.join(os.tmpdir(), "translate-smoke-"));
  const app = await electron.launch({
    args: [".", `--user-data-dir=${profile}`],
    timeout: 60_000,
  });
  try {
    const page = await app.firstWindow();
    await expect(
      page.getByRole("heading", { name: "现场翻译" }),
    ).toBeVisible();
    const result = await page.evaluate(async () => {
      const desktop = (window as any).desktop;
      const settings = await desktop.settings();
      let error = "";
      try {
        await desktop.start(48000, false);
      } catch (err) {
        error = String(err);
      }
      return {
        settings,
        error,
        nodeExposed: typeof (window as any).require !== "undefined",
      };
    });
    expect(result.error).toContain("请先确认对方同意");
    expect(result.nodeExposed).toBe(false);
    expect(result.settings).not.toHaveProperty("sonioxKey");
    await page.getByRole("button", { name: "打开设置" }).click();
    await page.getByLabel("Soniox API Key").fill("test-not-a-real-key");
    await page.getByLabel("职业 / 专业（可选）").selectOption("custom");
    await page.getByLabel("自定义职业 / 专业名称").fill("AI 产品经理");
    await page.getByRole("button", { name: "点开查看专业术语" }).click();
    await page.getByLabel("专业术语（可选）").fill("RAG，Figma");
    await page.getByRole("button", { name: "保存设置" }).click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await page.getByRole("button", { name: "打开设置" }).click();
    await expect(page.getByLabel("Soniox API Key")).toHaveValue("");
    await expect(page.getByLabel("自定义职业 / 专业名称")).toHaveValue("AI 产品经理");
    await page.getByRole("button", { name: "点开查看专业术语" }).click();
    await expect(page.getByLabel("专业术语（可选）")).toHaveValue("RAG，Figma");
    await app.evaluate(({ app }, documents) => app.setPath("documents", documents), profile);
    const archived = await page.evaluate(async () => window.desktop!.archiveRecording(new Uint8Array([26, 69, 223, 163]).buffer));
    expect(archived).toContain(path.join(profile, "听译记录"));
    expect([...await readFile(archived)]).toEqual([26, 69, 223, 163]);
    const recordingPath = path.join(profile, "recording.webm");
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, recordingPath);
    const saved = await page.evaluate(async () => window.desktop!.saveRecording(new Uint8Array([26, 69, 223, 163]).buffer));
    expect(saved).toBe(true);
    expect([...await readFile(recordingPath)]).toEqual([26, 69, 223, 163]);
    await app.evaluate(({ dialog }) => {
      dialog.showSaveDialog = async () => ({ canceled: true, filePath: undefined });
    });
    expect(await page.evaluate(async () => window.desktop!.saveRecording(new Uint8Array([1]).buffer))).toBe(false);
    await page.screenshot({ path: "test-results/electron.png" });
  } finally {
    await app.close();
    await rm(profile, { recursive: true, force: true });
  }
});

test("Electron prereads and answers with the selected model and refreshes changed notes", async () => {
  const profile = await mkdtemp(path.join(os.tmpdir(), "translate-index-smoke-"));
  const folder = path.join(profile, "vault");
  await mkdir(folder);
  const waitingFolder = path.join(profile, "slow");
  const nextFolder = path.join(profile, "new-vault");
  await mkdir(waitingFolder);
  await mkdir(nextFolder);
  await writeFile(path.join(waitingFolder, "等待.md"), "等待索引");
  await writeFile(path.join(nextFolder, "新答辩.md"), "## 研究数据\n对照组共纳入 61 人。");
  const note = path.join(folder, "答辩.md");
  await writeFile(note, "## 研究数据\n对照组共纳入 37 人。");
  const app = await electron.launch({ args: [".", `--user-data-dir=${profile}`], timeout: 60_000 });
  try {
    await app.evaluate(({ dialog }, directories) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directories.shift()!] });
      const fetch = globalThis.fetch;
      const counters = { started: 0, paused: 0 };
      Object.assign(globalThis, { preReadTest: counters });
      globalThis.fetch = async (input, options) => {
        if (input === "http://127.0.0.1:41873/v1/chat/completions") {
          const body = JSON.parse(options!.body as string);
          if (body.model !== "my-test-model") throw new Error("Wrong pre-read model");
          const prompt = body.messages[1].content as string;
          if (prompt.includes("等待索引")) {
            counters.started++;
            await new Promise<void>((_resolve, reject) => options!.signal!.addEventListener("abort", () => {
              counters.paused++;
              reject(options!.signal!.reason);
            }, { once: true }));
          }
          const size = prompt.match(/对照组共纳入 (\d+) 人/)?.[1];
          const answer = size ? `${size} 人（答辩.md · 研究数据）` : "未找到资料";
          const preread = prompt.includes("<file_material>");
          const bilingual = `<ko>${size}명입니다.</ko><zh>${answer}</zh>`;
          return body.stream
            ? new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: bilingual } }] })}\n\ndata: [DONE]\n\n`, {
              headers: { "Content-Type": "text/event-stream" },
            })
            : Response.json({ choices: [{ message: { content: preread ? `已用测试模型预读 ${size} 人` : bilingual } }] });
        }
        return fetch(input, options);
      };
    }, [folder, waitingFolder, nextFolder]);
    const page = await app.firstWindow();
    await page.evaluate(() => window.desktop!.saveSettings({
      sonioxKey: "", role: "", terms: "", aiProvider: "compatible",
      aiBaseUrl: "http://127.0.0.1:41873/v1", aiModel: "my-test-model", aiApiKey: "test-key",
    }));
    await page.reload();
    await page.getByRole("button", { name: /工作文件/ }).click();
    await page.getByRole("button", { name: "选择文件夹" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("索引可用 · 1 个文件");
    await expect(dialog).toContainText("对照组共纳入 37 人");
    await expect(dialog).toContainText("模型已预读 1 个文件");
    await expect(dialog).toContainText("已用测试模型预读 37 人");
    await page.getByRole("button", { name: "关闭工作文件" }).click();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send("session:event", {
      type: "turn", id: "rehearsal-0", original: "对照组人数是多少？", timestamp: Date.now(), final: true,
    }));
    await expect(page.getByRole("button", { name: "帮我回答" })).toBeEnabled();
    await page.keyboard.press("Control+Enter");
    await expect(page.locator(".conversation-answer")).toContainText("37 人（答辩.md · 研究数据）");
    await page.getByRole("button", { name: /工作文件/ }).click();
    await writeFile(note, "## 研究数据\n对照组共纳入 48 人。");
    await expect(dialog).toContainText("对照组共纳入 48 人");
    await page.getByRole("button", { name: "关闭工作文件" }).click();
    await page.getByRole("button", { name: "帮我回答" }).click();
    await expect(page.locator(".conversation-answer").last()).toContainText("48 人（答辩.md · 研究数据）");
    await page.getByRole("button", { name: /工作文件/ }).click();
    const change = dialog.getByRole("button", { name: "更换文件夹" });
    await change.click();
    await expect(dialog.getByText(/\/slow$/)).toBeVisible();
    await expect(dialog).toContainText("正在用当前模型预读");
    await expect.poll(() => app.evaluate(() => (globalThis as any).preReadTest.started)).toBe(1);
    await page.getByRole("button", { name: "关闭工作文件" }).click();
    await page.getByRole("button", { name: "帮我回答" }).click();
    await expect(page.locator(".conversation-answer").last()).toContainText("未找到资料");
    await expect.poll(() => app.evaluate(() => (globalThis as any).preReadTest.started)).toBe(2);
    expect(await app.evaluate(() => (globalThis as any).preReadTest.paused)).toBe(1);
    await page.getByRole("button", { name: /工作文件/ }).click();
    await expect(change).toBeEnabled();
    await change.click();
    await expect(dialog.getByText(/\/new-vault$/)).toBeVisible();
    await expect(dialog).toContainText("对照组共纳入 61 人");
    expect(JSON.parse(await readFile(path.join(profile, "work-source.json"), "utf8")).path).toBe(await realpath(nextFolder));
  } finally {
    await app.close();
    await rm(profile, { recursive: true, force: true });
  }
});

test("microphone produces PCM frames and stopping releases every track", async ({
  browser,
}) => {
  const context = await browser.newContext({ permissions: ["microphone"] });
  const page = await context.newPage();
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const { Microphone } = await import("/src/audio.ts");
    let frames = 0;
    let bytes = 0;
    let lastFrame = 0;
    const mic = new Microphone(
      (frame: ArrayBuffer) => {
        frames++;
        bytes += frame.byteLength;
        lastFrame = performance.now();
      },
      () => {},
      () => {},
    );
    const rate = await mic.prepare("");
    const recorded = new Promise<Blob>((resolve) => mic.startRecording(resolve));
    await mic.resume();
    await new Promise((resolve) => setTimeout(resolve, 600));
    mic.stop();
    const blob = await recorded;
    const decoded = new AudioContext();
    const audio = await decoded.decodeAudioData(await blob.arrayBuffer());
    const duration = audio.duration;
    await decoded.close();
    const stoppedFrames = frames;
    await new Promise((resolve) => setTimeout(resolve, 200));
    return { rate, frames, bytes, stoppedFrames, lastFrame, recordingSize: blob.size, duration };
  });
  expect(result.rate).toBeGreaterThanOrEqual(8000);
  expect(result.frames).toBeGreaterThan(0);
  expect(result.bytes).toBe(result.frames * 8192);
  expect(result.frames).toBe(result.stoppedFrames);
  expect(result.recordingSize).toBeGreaterThan(0);
  expect(result.duration).toBeGreaterThan(0.3);
  await context.close();
});

test("local recording is opt-in, can be previewed and saved after pause", async ({ browser }) => {
  const context = await browser.newContext({ permissions: ["microphone"] });
  const page = await context.newPage();
  await page.addInitScript(() => {
    let listener: (event: unknown) => void;
    Object.assign(window, { desktop: {
      settings: async () => ({ soniox: true, secureStorage: true, role: "", terms: "" }),
      onEvent: (fn: typeof listener) => { listener = fn; return () => {}; },
      start: async () => { listener({ type: "status", state: "listening" }); return "recorded-session"; },
      audio: () => {}, pause: async () => {}, clear: async () => {},
      archiveRecording: async (_data: ArrayBuffer, sessionId: string) => {
        listener({ type: "recording-review", sessionId, review: {
          speakers: [{ number: "6", excerpt: "会议样本", sampleCount: 3 }],
          glossary: { state: "ready", suggestions: [{ source: "토스", target: "Toss", evidence: "토스 공식 계정", offset: 0 }] },
        } });
        return "saved.webm";
      },
      confirmSpeaker: async (_sessionId: string, _number: string, name: string) => {
        (window as any).confirmedSpeaker = name;
      },
      applyGlossary: async (_sessionId: string, indexes: number[]) => {
        (window as any).appliedGlossary = indexes;
        return { soniox: true, secureStorage: true, terms: "토스 → Toss" };
      },
      saveRecording: async (data: ArrayBuffer) => data.byteLength > 0,
    } });
  });
  await page.goto("/");
  const recording = page.getByRole("checkbox", { name: "同时录音（本地）" });
  await expect(recording).not.toBeChecked();
  await recording.check();
  await page.getByRole("checkbox", { name: /我已获得对方/ }).check();
  await page.getByRole("button", { name: "开始翻译", exact: true }).click();
  await expect(recording).toBeDisabled();
  await expect.poll(() => page.locator(".recording-panel").textContent()).toContain("正在录音");
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "暂停翻译", exact: true }).click();
  await page.getByRole("button", { name: /录音列表/ }).click();
  await expect(page.locator(".recording-item audio")).toBeVisible();
  await page.getByRole("button", { name: "保存录音", exact: true }).click();
  await expect(page.locator(".recording-item")).toContainText("已保存");
  await page.getByRole("button", { name: "录音复盘" }).click();
  await expect(page.getByText("说话人 6", { exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: "姓名或代号" }).fill("同事");
  const saveSpeaker = page.getByRole("button", { name: "保存此人声纹" });
  await expect(saveSpeaker).toBeDisabled();
  await page.getByRole("checkbox", { name: /已获得此人同意/ }).check();
  await saveSpeaker.click();
  expect(await page.evaluate(() => (window as any).confirmedSpeaker)).toBe("同事");
  await page.getByRole("checkbox", { name: /토스 → Toss/ }).check();
  await page.getByRole("button", { name: "更新选中词条" }).click();
  expect(await page.evaluate(() => (window as any).appliedGlossary)).toEqual([0]);
  await page.getByRole("button", { name: "移除", exact: true }).click();
  await expect(page.locator(".recording-item")).toHaveCount(0);
  await context.close();
});

test("skin switcher toggles between custom themes and persists", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "切换皮肤" }).click();
  await page.getByRole("menuitemradio", { name: /丘比特粉/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-skin", "cupid");
  await page.screenshot({ path: "test-results/cupid.png" });
  await page.getByRole("button", { name: "切换皮肤" }).click();
  await page.getByRole("menuitemradio", { name: /研究手账/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-skin", "lab-log");
  await page.screenshot({ path: "test-results/lab-log.png" });
  await page.getByRole("button", { name: "切换皮肤" }).click();
  await page.getByRole("menuitemradio", { name: /手绘小怪/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-skin", "zine-doodle");
  await page.screenshot({ path: "test-results/zine-doodle.png" });
});

test("the fullscreen workspace follows the viewport width on large displays", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("translate.skin", "zine-doodle");
    Object.assign(window, {
      desktop: { settings: async () => ({ soniox: true }), onEvent: () => () => {} },
    });
  });
  await page.setViewportSize({ width: 3008, height: 1692 });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-skin", "zine-doodle");

  const transcript = page.locator(".transcript-card");
  const controls = page.locator(".control-panel");
  const fullWidth = (await transcript.boundingBox())!;
  expect(fullWidth.x).toBeLessThan(32);
  expect(fullWidth.width).toBeGreaterThan(3008 - 64);
  expect((await controls.boundingBox())!.width).toBeCloseTo(fullWidth.width);

  await page.getByRole("button", { name: "AI 建议", exact: true }).click();
  const pane = page.getByRole("complementary", { name: "AI 建议" });
  const paneBounds = (await pane.boundingBox())!;
  expect(paneBounds.x + paneBounds.width).toBeCloseTo(fullWidth.x + fullWidth.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(3008);

  await page.getByRole("button", { name: "关闭 AI 建议" }).click();
  await page.setViewportSize({ width: 1240, height: 850 });
  const windowed = (await transcript.boundingBox())!;
  expect(windowed.width).toBeGreaterThan(1240 - 64);
  const helpBox = (await page.getByRole("button", { name: "使用说明" }).boundingBox())!;
  expect(helpBox.x + helpBox.width).toBeLessThanOrEqual(1240);
  await expect(page.getByRole("button", { name: "开始翻译", exact: true })).toBeInViewport();
});


test("verification cards support bilingual output, timestamp jump, inline follow-up, and pure recording minutes flow", async ({ page }) => {
  await page.addInitScript(() => {
    let listener: (event: unknown) => void;
    const pureRecordings = [{
      id: "rec-1",
      createdAt: Date.now() - 60000,
      durationSec: 125,
      sizeBytes: 204800,
      folderPath: "/tmp/pure-rec-1",
      audioPath: "/tmp/pure-rec-1/recording.webm",
    }];
    Object.assign(window, {
      testEmit: (event: unknown) => listener(event),
      desktop: {
        settings: async () => ({
          soniox: true,
          secureStorage: true,
          aiProvider: "compatible",
          aiBaseUrl: "https://api.upstage.ai/v1",
          aiModel: "solar-pro2",
          aiApiKey: true,
          ourRole: "中方运营团队，不负责韩国本地清关",
        }),
        onEvent: (fn: typeof listener) => { listener = fn; return () => {}; },
        verifyUtterance: async (req: { turnId: string; timestamp: number; original: string; translation?: string }) => ({
          id: "card-1",
          turnId: req.turnId,
          timestamp: req.timestamp,
          triggerOriginal: req.original,
          triggerTranslation: req.translation,
          category: "policy",
          status: "verified",
          tags: ["政策", "官方已核实"],
          searchQueries: ["한국 화장품 수입 통관 식약처"],
          conclusionZh: "进口化妆品需完成韩国食药处标准通关预审。",
          conclusionKo: "수입 화장품은 식약처 표준통관예정보고 절차가 필요합니다.",
          impactZh: "需提前配合韩方进口商准备成分与检测文件。",
          impactKo: "한국 수입사와 사전에 성분표 및 시험성적서를 준비해야 합니다.",
          adviceZh: "建议确认由韩方进口责任主体提交申报。",
          adviceKo: "한국 측 수입 책임 주체가 신고를 진행하는지 확인하시는 것이 좋습니다.",
          sources: [{
            title: "식약처 화장품 수입 안내",
            url: "https://www.mfds.go.kr/index.do",
            domain: "mfds.go.kr",
            snippet: "화장품 수입 시 표준통관예정보고 필요",
            official: true,
            fetchedAt: Date.now(),
          }],
          model: "solar-pro2",
          createdAt: Date.now(),
        }),
        followUpVerification: async () => ({
          answerZh: "补充确认：小样同样受限，需按正式规则备齐标签。",
          answerKo: "추가 확인: 샘플 역시 표시 기준을 충족해야 합니다.",
          searchedAgain: true,
          searchQueries: ["화장품 샘플 통관 식약처"],
          addedSources: [{
            title: "관세청 화장품 샘플 안내",
            url: "https://www.customs.go.kr/kcs/main.do",
            domain: "customs.go.kr",
            snippet: "샘플 통관 기준",
            official: true,
            fetchedAt: Date.now(),
          }],
          model: "solar-pro2",
        }),
        pureRecordingList: async () => pureRecordings,
        pureRecordingMinutesPlan: async () => ({
          localTranscriptionAvailable: true,
          willUploadAudio: false,
          willUploadTranscript: true,
          modelName: "solar-pro2",
          provider: "compatible",
          notice: "将先在本机离线转写录音，再将转写文本发送至云端模型（solar-pro2）生成会议纪要。是否继续？",
        }),
        pureRecordingGenerateMinutes: async () => ({
          ...pureRecordings[0],
          transcript: "[00:00] 本次会议确认了下季度上线计划。",
          summary: {
            sections: [
              { title: "结论", items: ["确认下季度上线计划"] },
              { title: "待办", items: ["周三前提交合规清单"] },
              { title: "反复追问", items: [] },
            ],
          },
          summaryModel: "solar-pro2",
          summaryCreatedAt: Date.now(),
        }),
      },
    });
  });

  await page.goto("/");
  await page.evaluate(() => {
    const emit = (window as any).testEmit;
    for (let i = 0; i < 12; i++) {
      emit({
        type: "turn",
        id: `t-${i}`,
        original: i === 2 ? "화장품 수입할 때 식약처 통관 신고가 꼭 필요한가요?" : `테스트 발언 ${i}`,
        translation: i === 2 ? "进口化妆品时必须做食药处通关申报吗？" : `测试发言 ${i}`,
        timestamp: Date.now() + i * 1000,
        final: true,
        sourceLanguage: "ko",
        targetLanguage: "zh",
      });
    }
  });

  const targetRow = page.locator('[data-turn-id="t-2"]');
  await targetRow.getByRole("button", { name: "查这句" }).click();

  const verifyCard = page.locator(".verify-card").first();
  await expect(verifyCard).toContainText("政策");
  await expect(verifyCard).toContainText("官方已核实");
  await expect(verifyCard).toContainText("进口化妆品需完成韩国食药处标准通关预审");
  await expect(verifyCard).toContainText("mfds.go.kr");

  // Click timestamp to jump back to original caption row
  await verifyCard.locator(".verify-time-btn").click();
  await expect(targetRow).toHaveClass(/is-highlighted/);
  await expect(page.getByRole("button", { name: "回到最新" })).toBeVisible();

  // Inline follow-up expands inside card and merges newly found source back into original card
  await verifyCard.getByRole("button", { name: /问这条/ }).click();
  const followInput = verifyCard.locator(".verify-followup-form textarea");
  await followInput.fill("那试用装小样也需要吗？");
  await verifyCard.locator(".verify-followup-form button[type='submit']").click();
  await expect(verifyCard).toContainText("小样同样受限");
  await expect(verifyCard).toContainText("customs.go.kr");
  await expect(verifyCard).toContainText("已补查 +1 来源");

  // Switch to Pure Recording mode and verify upload confirmation gate before generating minutes
  await page.getByRole("button", { name: "仅录音", exact: true }).click();
  await expect(page.getByRole("heading", { name: "纯录音模式（用于会后纪要）" })).toBeVisible();
  await expect(page.getByRole("button", { name: "开始录音", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "生成会议纪要" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("发送至云端模型（solar-pro2）");
  await page.getByRole("button", { name: "确认并生成会议纪要" }).click();
  await expect(page.getByRole("region", { name: "会议总结" })).toContainText("确认下季度上线计划");
});


test("stage 2 pre-meeting brief, auto-verify gate, depth tiers, and 3-part custom glossary work end-to-end", async ({ page }) => {
  await page.addInitScript(() => {
    let listener: (event: unknown) => void;
    let savedSettings: Record<string, any> = {
      soniox: true,
      secureStorage: true,
      role: "跨境品牌运营",
      terms: "",
      aiProvider: "compatible",
      aiBaseUrl: "https://inference-api.nousresearch.com/v1",
      aiModel: "upstage/solar-mini-4-5:free",
      aiApiKey: true,
      searchProvider: "tavily",
      searchApiKey: true,
      ourRole: "中方品牌方 · 不负责韩国清关",
      verifyDepth: "medium",
      workSource: "/mock/project-kr",
      workIndex: { state: "ready", done: 3, total: 3, unreadable: 0 },
      customGlossary: { asrFixes: [], translations: [], slangs: [] },
    };
    let currentBrief: Record<string, any> = {
      folder: "/mock/project-kr",
      topic: "",
      focusPoints: [],
      extractedTerms: [],
      ourEntity: "",
      ourBoundary: "",
      confirmed: false,
      autoVerify: false,
      updatedAt: 0,
    };
    const verifyCalls: any[] = [];

    Object.assign(window, {
      testEmit: (event: unknown) => listener(event),
      getVerifyCalls: () => verifyCalls,
      desktop: {
        settings: async () => savedSettings,
        saveSettings: async (next: Record<string, any>) => {
          savedSettings = {
            ...savedSettings,
            ...next,
            soniox: true,
            aiApiKey: true,
            searchApiKey: true,
          };
          return savedSettings;
        },
        onEvent: (fn: typeof listener) => { listener = fn; return () => {}; },
        listHermesProfiles: async () => [
          {
            id: "hermes-default-solar",
            label: "Hermes 默认 · upstage/solar-mini-4-5:free",
            provider: "compatible",
            baseUrl: "https://inference-api.nousresearch.com/v1",
            model: "upstage/solar-mini-4-5:free",
            source: "Hermes Auth (Nous)",
          },
        ],
        applyHermesProfile: async () => savedSettings,
        getMeetingBrief: async () => currentBrief,
        saveMeetingBrief: async (b: Record<string, any>) => {
          currentBrief = b;
          return currentBrief;
        },
        extractMeetingBrief: async () => ({
          folder: "/mock/project-kr",
          topic: "韩国美妆入驻与食药处通关对齐",
          focusPoints: ["食药处标准通关预审", "Olive Young 阶梯供货价"],
          extractedTerms: ["올리브영 → Olive Young", "Boboni"],
          ourEntity: "中方品牌运营方",
          ourBoundary: "负责FOB供货，不承担韩国清关与KC/食药处申报",
          confirmed: false,
          autoVerify: true,
          updatedAt: Date.now(),
        }),
        gateAutoVerify: async (input: { original: string }) => {
          if (input.original.includes("안녕하세요")) {
            return { shouldVerify: false, reason: "寒暄跳过" };
          }
          return {
            shouldVerify: true,
            reason: "命中会议主题合规问题",
            category: "policy",
            topicKey: "化妆品小样食药处通关豁免",
            queries: ["화장품 샘플 통관 식약처 예외"],
          };
        },
        verifyUtterance: async (req: any) => {
          verifyCalls.push(req);
          return {
            id: `card-${verifyCalls.length}`,
            turnId: req.turnId,
            timestamp: req.timestamp,
            triggerOriginal: req.original,
            triggerTranslation: req.translation,
            category: "policy",
            status: "verified",
            depth: req.depth,
            autoTriggered: req.autoTriggered,
            tags: ["政策", "官方已核实", req.depth === "strong" ? "强档" : "中档", ...(req.autoTriggered ? ["自动查证"] : [])],
            searchQueries: ["화장품 샘플 통관 식약처 예외"],
            conclusionZh: "商业促销小样仍须满足韩国食药处进口申报要求。",
            conclusionKo: "판촉용 샘플 역시 식약처 수입 신고 기준을 충족해야 합니다.",
            impactZh: "我方仅配合提供成分英文资料，不作为韩国申报主体。",
            impactKo: "당사는 성분 자료만 협조하며 한국 내 신고 주체가 아닙니다.",
            adviceZh: "按已确认FOB边界回复：由韩方进口商提交申报。",
            adviceKo: "확인된 FOB 역할 범위에 따라 한국 수입사가 신고하도록 안내하세요.",
            exceptionsZh: "仅限展会现场非卖品小额展示样在特定额度内可申请豁免。",
            exceptionsKo: "박람회 현장 전시용 비매품 소량에 한해 예외 신청이 가능합니다.",
            effectiveDate: "2026-03-01",
            scope: "韩国进口化妆品及赠品小样",
            sources: [{
              title: "식약처 화장품 수입 통관 가이드",
              url: "https://www.mfds.go.kr/guide",
              domain: "mfds.go.kr",
              snippet: "화장품 샘플 통관 규정",
              official: true,
              fetchedAt: Date.now(),
            }],
            model: "upstage/solar-mini-4-5:free",
            createdAt: Date.now(),
          };
        },
      },
    });
  });

  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-skin", "mint-workbench");

  // 1. Add a Korean slang entry via 3-part Custom Glossary modal
  await page.getByRole("button", { name: /^词库/ }).click();
  const glossaryDialog = page.getByRole("dialog", { name: /自定义词库/ });
  await expect(glossaryDialog).toBeVisible();
  await glossaryDialog.getByRole("tab", { name: /网络流行语/ }).click();
  await glossaryDialog.getByRole("button", { name: "+ 내돈내산" }).click();
  await expect(glossaryDialog).toContainText("我自己花钱买的");
  await glossaryDialog.getByRole("button", { name: "保存词库" }).click();
  await expect(glossaryDialog).toHaveCount(0);

  // 2. Configure Pre-Meeting Brief from project folder and enable auto-verify
  await page.getByRole("button", { name: /会前简报/ }).click();
  const briefDialog = page.getByRole("dialog", { name: /项目文件夹与自动查证简报/ });
  await briefDialog.getByRole("button", { name: "从资料预填简报" }).click();
  await expect(briefDialog.getByLabel("2. 本场会议主题")).toHaveValue("韩国美妆入驻与食药处通关对齐");
  await briefDialog.getByRole("button", { name: "一键并入词库" }).click();
  await expect(briefDialog).toContainText("已并入词库");
  await briefDialog.getByRole("button", { name: "确认简报并应用" }).click();
  await expect(briefDialog).toHaveCount(0);

  // 3. Switch Verification Depth to Strong ("强") in VerifyPanel
  const depthGroup = page.getByRole("group", { name: "查证深度档位" });
  await depthGroup.getByRole("button", { name: "强", exact: true }).click();
  await expect(page.locator(".verify-depth-hint")).toContainText("深查例外、范围与生效日");

  // 4. Emit a greeting (skipped) + a topic-relevant utterance with slang & unconfirmed speaker
  await page.evaluate(() => {
    const emit = (window as any).testEmit;
    emit({
      type: "turn",
      id: "auto-1",
      original: "안녕하세요!",
      translation: "你好！",
      timestamp: Date.now(),
      final: true,
      sourceLanguage: "ko",
      targetLanguage: "zh",
      speaker: "2",
    });
    emit({
      type: "turn",
      id: "auto-2",
      original: "내돈내산 리뷰용 샘플도 한국 식약처 통관 예외가 되나요?",
      translation: "自费测评用的小样也能走韩国食药处通关豁免吗？",
      timestamp: Date.now() + 1000,
      final: true,
      sourceLanguage: "ko",
      targetLanguage: "zh",
      speaker: "2",
    });
  });

  // Inline slang explanation appears on the caption without hard-replacing translation
  const captionRow = page.locator('[data-turn-id="auto-2"]');
  await expect(captionRow).toContainText("说话人 2 · 身份未确认");
  await expect(captionRow.locator(".caption-slang-notes")).toContainText("流行语 · 내돈내산");
  await expect(captionRow.locator(".caption-slang-notes")).toContainText("我自己花钱买的");

  // Auto-verify card arrives in right panel with Strong tier exceptions & auto tag
  const autoCard = page.locator(".verify-card").first();
  await expect(autoCard).toContainText("自动查证");
  await expect(autoCard).toContainText("强档");
  await expect(autoCard).toContainText("仅限展会现场非卖品小额展示样");
  await expect(autoCard).toContainText("2026-03-01");

  const calls = await page.evaluate(() => (window as any).getVerifyCalls());
  expect(calls).toHaveLength(1);
  expect(calls[0].depth).toBe("strong");
  expect(calls[0].speakerStatus).toBe("身份未确认");
});


test("Magpie local gateway keyless connect and Stage 3 per-meeting export with session isolation work end-to-end", async ({ page }) => {
  await page.addInitScript(() => {
    let listener: (event: unknown) => void;
    let savedSettings: Record<string, any> = {
      soniox: true,
      secureStorage: true,
      role: "",
      terms: "",
      aiProvider: "ollama",
      aiBaseUrl: "http://127.0.0.1:11434/v1",
      aiModel: "qwen3.8:27b",
      aiApiKey: false,
    };
    const exports: any[] = [];
    Object.assign(window, {
      testEmit: (event: unknown) => listener(event),
      getExports: () => exports,
      desktop: {
        settings: async () => savedSettings,
        saveSettings: async (next: Record<string, any>) => {
          savedSettings = { ...savedSettings, ...next, soniox: true };
          return savedSettings;
        },
        onEvent: (fn: typeof listener) => { listener = fn; return () => {}; },
        pause: async () => {},
        clear: async () => {},
        magpieStatus: async () => ({
          running: true,
          baseUrl: "http://127.0.0.1:3425/v1",
          version: "0.1.6059",
          models: ["group/bilingual-fast", "upstage/solar-pro2"],
          cliAvailable: true,
          pluginRegistered: false,
          bridgeConnected: false,
        }),
        registerMagpieAgent: async () => ({
          running: true,
          baseUrl: "http://127.0.0.1:3425/v1",
          version: "0.1.6059",
          models: ["group/bilingual-fast", "upstage/solar-pro2"],
          cliAvailable: true,
          pluginRegistered: true,
          bridgeConnected: false,
        }),
        listAIModels: async () => ["group/bilingual-fast", "upstage/solar-pro2"],
        verifyUtterance: async (req: any) => ({
          id: "card-exp-1",
          turnId: req.turnId,
          timestamp: req.timestamp,
          triggerOriginal: req.original,
          triggerTranslation: req.translation,
          category: "policy",
          status: "verified",
          tags: ["政策", "官方已核实"],
          searchQueries: ["관세청 통관 고유부호"],
          conclusionZh: "个人通关固有符号需与收件人实名一致。",
          conclusionKo: "개인통관고유부호는 수령인 실명과 일치해야 합니다.",
          impactZh: "需在结账页增加校验提示。",
          impactKo: "결제 페이지에 검증 안내를 추가해야 합니다.",
          adviceZh: "确认接口校验方式。",
          adviceKo: "API 검증 방식을 확인하세요.",
          sources: [{
            title: "관세청 개인통관고유부호 안내",
            url: "https://www.customs.go.kr/pccc",
            domain: "customs.go.kr",
            snippet: "수령인 실명 일치 필수",
            official: true,
            fetchedAt: Date.now(),
          }],
          model: "group/bilingual-fast",
          createdAt: Date.now(),
        }),
        exportMeetingSession: async (input: any) => {
          exports.push(input);
          return {
            folderPath: "/tmp/听译记录/会议-20261212-165500-跨境结账合规",
            meetingJsonPath: "/tmp/听译记录/会议-20261212-165500-跨境结账合规/meeting.json",
            transcriptPath: "/tmp/听译记录/会议-20261212-165500-跨境结账合规/transcript.md",
            cardsPath: "/tmp/听译记录/会议-20261212-165500-跨境结账合规/cards.md",
            summaryPath: "/tmp/听译记录/会议-20261212-165500-跨境结账合规/summary.md",
            utteranceCount: input.utterances.length,
            cardCount: input.cards.length,
            sourceCount: 1,
            copiedAudioCount: 0,
          };
        },
        openFolderPath: async () => "",
      },
    });
  });

  await page.goto("/");

  // 1. Connect to local Magpie gateway without needing an API Key + register agent plugin
  await page.getByRole("button", { name: /AI 模型/ }).click();
  const aiDialog = page.getByRole("dialog");
  await expect(aiDialog).toContainText("Magpie 本地统一模型网关");
  await expect(aiDialog).toContainText("网关在线 v0.1.6059");
  await aiDialog.getByRole("button", { name: /使用 Magpie 本地网关/ }).click();
  await expect(aiDialog.getByLabel("模型名称")).toHaveValue("group/bilingual-fast");
  await aiDialog.getByRole("button", { name: /注册「听译」到 Magpie Agents 面板/ }).click();
  await expect(aiDialog).toContainText("已注册到 Magpie Agents 面板");
  await aiDialog.getByRole("button", { name: "保存设置" }).click();
  await expect(aiDialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: /AI 模型/ })).toContainText("Magpie");

  // 2. Emit utterance, generate verification card, and export independent meeting folder
  await page.evaluate(() => {
    (window as any).testEmit({
      type: "turn",
      id: "m-1",
      original: "개인통관고유부호가 수령인 이름과 달라도 통관이 되나요?",
      translation: "个人通关固有符号和收件人姓名不一致也能通关吗？",
      timestamp: Date.now(),
      final: true,
      sourceLanguage: "ko",
      targetLanguage: "zh",
    });
  });
  await page.locator('[data-turn-id="m-1"]').getByRole("button", { name: "查这句" }).click();
  await expect(page.locator(".verify-card")).toContainText("个人通关固有符号需与收件人实名一致");

  await page.getByRole("button", { name: "导出本场" }).click();
  await expect(page.locator(".export-notice")).toContainText("1 条对话 · 1 张查证卡 · 1 条来源已建立双向对应");

  const exportedCalls = await page.evaluate(() => (window as any).getExports());
  expect(exportedCalls).toHaveLength(1);
  expect(exportedCalls[0].cards[0].card.turnId).toBe("m-1");

  // 3. Click "开启下一场" to verify clean session isolation (no leftover captions or cards)
  await page.getByRole("button", { name: "开启下一场" }).click();
  await expect(page.locator(".transcript-row")).toHaveCount(0);
  await expect(page.locator(".verify-card")).toHaveCount(0);
  await expect(page.getByText("准备好，开始一段对话")).toBeVisible();
});

test("brand-meeting source scope, official site discovery, and widen-to-web work end-to-end", async ({ page }) => {
  await page.addInitScript(() => {
    let listener: (event: unknown) => void;
    let savedSettings: Record<string, any> = {
      soniox: true,
      secureStorage: true,
      role: "品牌方会议参谋",
      terms: "",
      aiProvider: "compatible",
      aiBaseUrl: "https://inference-api.nousresearch.com/v1",
      aiModel: "upstage/solar-mini-4-5:free",
      aiApiKey: true,
      searchProvider: "tavily",
      searchApiKey: true,
      ourRole: "中方品牌方",
      verifyDepth: "medium",
      scopedSources: [
        { label: "小红书", domain: "xiaohongshu.com", role: "community" },
        { label: "蒲公英", domain: "pgy.xiaohongshu.com", role: "official" },
        { label: "Naver", domain: "naver.com", role: "community" },
      ],
    };
    let currentBrief: Record<string, any> = {
      folder: "",
      topic: "韩国代理商年度对齐会",
      focusPoints: ["控价与窜货治理"],
      extractedTerms: [],
      ourEntity: "中方品牌方",
      ourBoundary: "负责品牌与物料，不参与二级分销",
      confirmed: true,
      autoVerify: false,
      sourceMode: "open",
      brandName: "",
      brandDomains: [],
      updatedAt: Date.now(),
    };
    const verifyInputs: any[] = [];

    Object.assign(window, {
      testEmit: (event: unknown) => listener(event),
      getVerifyInputs: () => verifyInputs,
      desktop: {
        settings: async () => savedSettings,
        saveSettings: async (next: Record<string, any>) => {
          savedSettings = { ...savedSettings, ...next };
          return savedSettings;
        },
        saveScopedSources: async (sources: any[]) => {
          savedSettings.scopedSources = sources;
          return sources;
        },
        onEvent: (fn: typeof listener) => {
          listener = fn;
          return () => {};
        },
        getMeetingBrief: async () => currentBrief,
        saveMeetingBrief: async (b: Record<string, any>) => {
          currentBrief = b;
          return currentBrief;
        },
        findBrandOfficialSites: async (brandName: string) => {
          if (brandName.includes("MEDIKINGDOM") || brandName.includes("메디킹덤")) {
            return ["medikingdom.co.kr"];
          }
          return ["brand-sample.com"];
        },
        verifyUtterance: async (input: any) => {
          verifyInputs.push(input);
          if (input.sourceScope) {
            // Limited scope verification result
            return {
              id: "card-scoped-1",
              turnId: input.turnId,
              timestamp: input.timestamp,
              category: "knowledge",
              status: "needs_confirm",
              tags: ["限定来源", "待确认"],
              conclusionZh: "限定渠道内暂未检索到该型号官方授权记录。",
              conclusionKo: "지정 채널 내 해당 모델 공식 승인 기록이 확인되지 않았습니다.",
              impactZh: "对方可能在水货渠道进货，需核对进货凭证。",
              impactKo: "비공식 유통 가능성이 있으므로 공급 증빙 확인이 필요합니다.",
              adviceZh: "根据你的资料，我建议你这样说：请出示该批次采购的发票或授权函。",
              adviceKo: "자료를 바탕으로 이렇게 말씀하시면 됩니다: 해당 제품의 구매 영수증 또는 승인 문서를 확인해 주십시오.",
              sources: [],
              searchQueries: ["MEDIKINGDOM 授权渠道"],
              usedSourceIndexes: [],
              scopeEmpty: true,
              sourceScope: input.sourceScope,
            };
          }
          // Open web verification result
          return {
            id: "card-widen-1",
            turnId: input.turnId,
            timestamp: input.timestamp,
            category: "knowledge",
            status: "verified",
            tags: ["全网已核实"],
            conclusionZh: "全网公开信息显示该型号已于今年初完成官方备案。",
            conclusionKo: "웹 전반의 공개 정보에 따르면 해당 모델은 올해 초 공식 등록을 마쳤습니다.",
            impactZh: "产品确实存在合规备案，可进入正式谈判。",
            impactKo: "제품 규정 등록이 확인되어 정식 협의가 가능합니다.",
            adviceZh: "我建议你这样说：我们确认过公开备案信息，可以按正品流程推进。",
            adviceKo: "이렇게 말씀하시면 됩니다: 등록 내역을 확인했습니다. 정상 절차로 진행하겠습니다.",
            sources: [
              {
                title: "国家药监局备案公示",
                url: "https://www.nmpa.gov.cn/record/123",
                domain: "nmpa.gov.cn",
                snippet: "备案号已公示",
                official: true,
                fetchedAt: Date.now(),
              },
            ],
            searchQueries: ["MEDIKINGDOM 备案"],
            usedSourceIndexes: [0],
            scopeEmpty: false,
          };
        },
      },
    });
  });

  await page.goto("/");

  // 1. Open Meeting Brief Modal
  await page.getByRole("button", { name: /会前简报/ }).click();
  const briefDialog = page.getByRole("dialog", { name: /项目文件夹与自动查证简报/ });
  await expect(briefDialog).toBeVisible();

  // 2. Enable "4. 品牌方会议：查证只搜指定来源"
  const scopeCheckbox = briefDialog.getByRole("checkbox", { name: /品牌方会议：查证只搜指定来源/ });
  await scopeCheckbox.check();

  // 3. Fill brand name and auto-find official site
  const brandInput = briefDialog.getByLabel("品牌名（中/韩文名 + 英文名更准）");
  await brandInput.fill("메디킹덤 MEDIKINGDOM");
  await briefDialog.getByRole("button", { name: "自动找官网" }).click();

  const domainInput = briefDialog.getByLabel("品牌官网（可填多个，用逗号分开）");
  await expect(domainInput).toHaveValue("medikingdom.co.kr");

  // 4. Save the brief
  await briefDialog.getByRole("button", { name: "确认简报并应用" }).click();
  await expect(briefDialog).toHaveCount(0);

  // 5. Emit speech turn and verify
  await page.evaluate(() => {
    (window as any).testEmit({
      type: "turn",
      id: "brand-turn-1",
      original: "이 제품 본사 공급 정품 맞나요?",
      translation: "这批产品确实是总公司供货的正品吗？",
      timestamp: Date.now(),
      final: true,
      sourceLanguage: "ko",
      targetLanguage: "zh",
    });
  });

  await page.locator('[data-turn-id="brand-turn-1"]').getByRole("button", { name: "查这句" }).click();

  // 6. Verify scoped card rendering
  const scopedCard = page.locator(".verify-card");
  await expect(scopedCard).toContainText("限定来源");
  await expect(scopedCard).toContainText("限定来源（小红书、Naver、天猫淘宝、品牌官网等）内未查到相关内容。");
  await expect(scopedCard.getByRole("button", { name: "扩大到全网再查" })).toBeVisible();

  // Verify that the first verifyUtterance call included the brand sourceScope
  const verifyInputs = await page.evaluate(() => (window as any).getVerifyInputs());
  expect(verifyInputs).toHaveLength(1);
  expect(verifyInputs[0].sourceScope).toEqual({
    mode: "brand",
    brandName: "메디킹덤 MEDIKINGDOM",
    brandDomains: ["medikingdom.co.kr"],
  });

  // 7. Click "扩大到全网再查"
  await scopedCard.getByRole("button", { name: "扩大到全网再查" }).click();

  // Card updates to open-web verified results
  const cards = page.locator(".verify-card");
  await expect(cards).toHaveCount(2);
  await expect(cards.last()).toContainText("全网已核实");
  await expect(cards.last()).toContainText("全网公开信息显示该型号已于今年初完成官方备案。");

  // Verify that the second verifyUtterance call had NO sourceScope (widened to full web)
  const updatedInputs = await page.evaluate(() => (window as any).getVerifyInputs());
  expect(updatedInputs).toHaveLength(2);
  expect(updatedInputs[1].sourceScope).toBeUndefined();
});
