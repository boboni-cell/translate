import {
  app,
  dialog,
  BrowserWindow,
  ipcMain,
  safeStorage,
  systemPreferences,
  session,
  shell,
} from "electron";
import { chmod, copyFile, mkdir, readFile, readdir, writeFile, rm, realpath, rename } from "node:fs/promises";
import { existsSync, mkdirSync, writeFileSync, renameSync, watch, type FSWatcher } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import WebSocket from "ws";
import { serviceError } from "./translation.js";
import { sonioxConfig, sonioxContext, SonioxTurns, type SonioxResponse } from "./soniox.js";
import type { AIModelQuery, AutoVerifyGateRequest, MeetingBrief, MeetingExportInput, Settings, SettingsStatus, SessionEvent, TranslationMode, WorkIndexStatus, WorkAnswer, VerifyDepth, VerifyRequest, VerifyFollowUpRequest } from "./types.js";
import { createVoiceprint, createVoiceprintFromClips, identifyVoice, prepareSpeakerModel, SpeakerAudio, type Voiceprint } from "./speaker.js";
import { WorkIndex } from "./work-context.js";
import { analyzeWorkContext, LOCAL_MODEL, localModelStatus } from "./ollama.js";
import { analyzeConversation, askWorkQuestion, listAIModels, resetMagpieSessionId, summarizeMeeting, readWorkWithAI, readWorkAudio, warmAnswerModel, suggestRecordingGlossary } from "./ai.js";
import { endTrialLease, requestTrialLease, type TrialLease } from "./trial.js";
import { mergeRecordingGlossary, RecordedMeeting, speakerSampleWav } from "./recording-review.js";
import { readRecordingPcm, transcribeRecording } from "./work-files.js";
import { verifyUtterance, followUpVerification, gateAutoVerification, normalizeScopedSources } from "./verify.js";
import { findBrandOfficialSites } from "./brand-site.js";
import { applyAsrFixes, emptyCustomGlossary, normalizeCustomGlossary } from "./glossary.js";
import { discoverHermesProfiles, discoverTavilyKeyFromEnv, hasLocalHermes } from "./hermes.js";
import { defaultMeetingBrief, extractMeetingBriefFromWork, normalizeMeetingBrief } from "./meeting-brief.js";
import { ensureMagpieBridgeDir, isLocalLoopbackUrl, magpieBridgeDir, probeMagpieStatus, readMagpieBridgeConnection, registerTranslateAgentInMagpie } from "./magpie.js";
import { exportLiveMeetingFolder } from "./meeting-export.js";
import {
  abortActivePureRecordings,
  appendPureRecordingChunk,
  generatePureRecordingMinutes,
  listPureRecordings,
  planPureRecordingMinutes,
  readPureRecordingAudio,
  startPureRecording,
  stopPureRecording,
  transcribePureRecording,
} from "./pure-recording.js";
import {
  listSavedSessions,
  loadSavedSession,
  readLastWorkspaceState,
  writeLastWorkspaceState,
} from "./session-history.js";

const here = path.dirname(fileURLToPath(import.meta.url));
let window: BrowserWindow;
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on("second-instance", () => {
  if (window && !window.isDestroyed()) {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  }
});
let settings: Settings = {
  sonioxKey: "", role: "", terms: "", aiProvider: "trial",
  aiBaseUrl: "", aiModel: "upstage/solar-mini-4-5:free", aiApiKey: "",
  searchProvider: "auto", searchApiKey: "", ourRole: "",
  verifyDepth: "medium", customGlossary: emptyCustomGlossary(),
};
let meetingBrief: MeetingBrief = defaultMeetingBrief();
let socket: WebSocket | undefined;
let keepAlive: ReturnType<typeof setInterval> | undefined;
let heartbeat: ReturnType<typeof setInterval> | undefined;
let lastPong = 0;
let active = false;
let connectionGeneration = 0;
let voiceprint: Voiceprint | undefined;
let participantVoiceprints: { name: string; profile: Voiceprint }[] = [];
const recordingReviews = new Map<string, RecordedMeeting>();
let glossaryQueue = Promise.resolve();
let speakerAudio: SpeakerAudio | undefined;
let workSource: {
  index: WorkIndex;
  status: WorkIndexStatus;
  watcher?: FSWatcher;
  timer?: ReturnType<typeof setTimeout>;
  refreshing?: Promise<void>;
  pending: boolean;
  usingModel: boolean;
  controller: AbortController;
} | undefined;
let workIndexRevision = 0;
let trialLease: TrialLease | undefined;
let trialStartedAt = 0;

let archiveId = randomUUID();
const archivedSegments = new Map<string, Record<string, unknown>>();
let archiveTimer: ReturnType<typeof setTimeout> | undefined;
const recordsPath = () => path.join(app.getPath("documents"), "听译记录");
function flushArchive() {
  clearTimeout(archiveTimer);
  archiveTimer = undefined;
  if (!archivedSegments.size) return;
  try {
    mkdirSync(recordsPath(), { recursive: true, mode: 0o700 });
    const destination = path.join(recordsPath(), `${archiveId}.json`);
    writeFileSync(destination + ".tmp", JSON.stringify({ version: 1, segments: [...archivedSegments.values()] }, null, 2), { mode: 0o600 });
    renameSync(destination + ".tmp", destination);
  } catch {
    if (window && !window.isDestroyed()) window.webContents.send("session:event", {
      type: "status", state: active ? "listening" : "paused", message: "本地字幕保存失败，请检查磁盘空间和文件夹权限。",
    });
  }
}
const emit = (event: SessionEvent) => {
  if (event.type === "turn") {
    archivedSegments.set(event.id, { ...archivedSegments.get(event.id), id: event.id, original: event.original, timestamp: event.timestamp,
      sourceLanguage: event.sourceLanguage, translation: event.translation, speaker: event.speaker });
    if (!archiveTimer) archiveTimer = setTimeout(flushArchive, 1000);
  } else if (event.type === "speaker-match") {
    const row = archivedSegments.get(event.turnId);
    if (row) {
      row.speakerName = event.name;
      if (!archiveTimer) archiveTimer = setTimeout(flushArchive, 1000);
    }
  } else if (event.type === "segment" || event.type === "translation") {
    const previous = archivedSegments.get(event.id) ?? {};
    archivedSegments.set(event.id, { ...previous, ...(event.type === "segment"
      ? { id: event.id, original: event.original, timestamp: event.timestamp, sourceLanguage: event.sourceLanguage }
      : { translation: event.text }) });
    if (!archiveTimer) archiveTimer = setTimeout(flushArchive, 1000);
  }
  if (window && !window.isDestroyed()) window.webContents.send("session:event", event);
};
const settingsPath = () =>
  path.join(app.getPath("userData"), "credentials.enc");
const envPath = () => path.join(app.getPath("userData"), ".env");
const voiceprintPath = () => path.join(app.getPath("userData"), "voiceprint.enc");
const participantVoiceprintPath = () => path.join(app.getPath("userData"), "speaker-contacts.enc");
const speakerModelPath = () => path.join(app.getPath("userData"), "speaker-models");
function saveParticipants(next: typeof participantVoiceprints) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("系统安全存储不可用。");
  const file = participantVoiceprintPath();
  writeFileSync(file + ".tmp", safeStorage.encryptString(JSON.stringify(next)), { mode: 0o600 });
  renameSync(file + ".tmp", file);
  participantVoiceprints = next;
}

function savedRecording(sessionId: unknown) {
  const review = typeof sessionId === "string" ? recordingReviews.get(sessionId) : undefined;
  if (!review?.path) throw new Error("这段录音的复盘资料已不可用。");
  return review;
}

function publishReview(sessionId: string, review: RecordedMeeting) {
  if (recordingReviews.get(sessionId) !== review || !review.path) return;
  const file = review.path + ".review.json";
  writeFileSync(file + ".tmp", JSON.stringify(review.metadata(sessionId)), { mode: 0o600 });
  renameSync(file + ".tmp", file);
  emit({ type: "recording-review", sessionId, review: review.snapshot() });
}

function reviewGlossary(sessionId: string, review: RecordedMeeting) {
  if (review.controller || !review.path) return;
  const controller = new AbortController();
  review.controller = controller;
  review.glossary = { state: "pending", suggestions: [] };
  publishReview(sessionId, review);
  const file = review.path;
  glossaryQueue = glossaryQueue.then(() => processGlossary(sessionId, review, file, controller)).catch(() => {});
}

async function processGlossary(sessionId: string, review: RecordedMeeting, file: string, controller: AbortController) {
  const local = { ...settings, aiProvider: "ollama" as const, aiModel: settings.aiProvider === "ollama" ? settings.aiModel : LOCAL_MODEL };
  try {
    const candidates = new Map<string, typeof review.glossary.suggestions[number]>();
    const disputed = new Set<string>();
    for await (const part of transcribeRecording(file, path.join(app.getPath("userData"), "work-speech-model"), controller.signal)) {
      const live = [...review.captions.values()].filter((turn) => {
        const time = turn.startMs ?? 0;
        return time >= part.offset * 1000 && time < (part.offset + 120) * 1000;
      }).map((turn) => `${turn.original}\n${turn.translation}`).join("\n");
      if (!part.text.trim() || !live.trim()) continue;
      for (const item of await suggestRecordingGlossary(live, part.text, part.offset, local, controller.signal)) {
        const key = item.source.toLowerCase();
        const previous = candidates.get(key);
        if (previous && previous.target !== item.target) disputed.add(key);
        else if (!previous) candidates.set(key, item);
      }
    }
    const existing = new Map(sonioxContext("", settings.terms).translation_terms?.map(({ source, target }) =>
      [source.toLowerCase(), target]));
    review.glossary = { state: "ready", suggestions: [...candidates.values()].filter((item) =>
      !disputed.has(item.source.toLowerCase()) && existing.get(item.source.toLowerCase()) !== item.target) };
  } catch {
    if (!controller.signal.aborted)
      review.glossary = { state: "error", suggestions: [], message: "本地复盘失败。检查 FFmpeg 和本机 Ollama 模型后重试。" };
  } finally {
    review.controller = undefined;
    publishReview(sessionId, review);
  }
}

async function restoreRecordingReviews() {
  const names = await readdir(recordsPath()).catch(() => []);
  for (const name of names) {
    if (!/^录音-\d+-[0-9a-f-]+\.webm\.review\.json$/.test(name)) continue;
    const metadata = path.join(recordsPath(), name);
    const file = metadata.slice(0, -".review.json".length);
    if (!existsSync(file)) continue;
    try {
      const { sessionId, review } = RecordedMeeting.restore(await readFile(metadata, "utf8"), file);
      recordingReviews.set(sessionId, review);
      if (review.glossary.state === "pending") reviewGlossary(sessionId, review);
    } catch { /* An unreadable review does not hide the audio file itself. */ }
  }
}

async function reviewSample(review: RecordedMeeting, offset: number) {
  const pcm = await readRecordingPcm(review.path!, offset / 1000, 4);
  const samples = new Float32Array(new Uint8Array(pcm).buffer);
  if (samples.length < 62400) throw new Error("录音中这段试听不完整。");
  // WebM/Opus can trim a few milliseconds of decoder pre-skip at the start.
  const clip = new Float32Array(64000);
  clip.set(samples.subarray(0, clip.length));
  return clip;
}
const workSourcePath = () => path.join(app.getPath("userData"), "work-source.json");
const meetingBriefPath = () => path.join(app.getPath("userData"), "meeting-brief.json");
async function persistSettings(next: Settings) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("系统安全存储不可用，无法保存密钥。");
  const file = settingsPath();
  await writeFile(file + ".tmp", safeStorage.encryptString(JSON.stringify(next)), { mode: 0o600 });
  await rename(file + ".tmp", file);
}
async function persistMeetingBrief(next: MeetingBrief) {
  const file = meetingBriefPath();
  await writeFile(file + ".tmp", JSON.stringify(next, null, 2), { mode: 0o600 });
  await rename(file + ".tmp", file);
  meetingBrief = next;
}
async function ensureEnvFile() {
  if (existsSync(envPath())) return;
  await mkdir(app.getPath("userData"), { recursive: true, mode: 0o700 });
  const template = app.isPackaged
    ? path.join(process.resourcesPath, ".env.example")
    : path.join(app.getAppPath(), ".env.example");
  try { await copyFile(template, envPath()); await chmod(envPath(), 0o600); }
  catch { await writeFile(envPath(), "# Fill only the Soniox API key.\nSONIOX_API_KEY=\n", { mode: 0o600 }); }
}
async function sonioxKeyFromEnv() {
  const direct = process.env.SONIOX_API_KEY?.trim();
  if (direct) return direct;
  try {
    const text = await readFile(envPath(), "utf8");
    const line = text.split(/\r?\n/).find((item) => /^\s*SONIOX_API_KEY\s*=/.test(item));
    return line?.replace(/^\s*SONIOX_API_KEY\s*=\s*/, "").trim().replace(/^(['"])(.*)\1$/, "$2");
  } catch { return ""; }
}
const status = (): SettingsStatus => ({
  soniox: !!settings.sonioxKey,
  trial: true,
  role: settings.role,
  terms: settings.terms,
  secureStorage: safeStorage.isEncryptionAvailable(),
  voiceprint: !!voiceprint,
  workSource: workSource?.index.folder,
  workIndex: workSource?.status,
  workIndexRevision,
  aiProvider: settings.aiProvider,
  aiBaseUrl: settings.aiBaseUrl,
  aiModel: settings.aiModel,
  aiApiKey: !!settings.aiApiKey,
  searchProvider: settings.searchProvider ?? "auto",
  searchApiKey: !!(settings.searchApiKey || process.env.TAVILY_API_KEY),
  ourRole: settings.ourRole ?? "",
  verifyDepth: settings.verifyDepth ?? "medium",
  customGlossary: normalizeCustomGlossary(settings.customGlossary),
  scopedSources: normalizeScopedSources(settings.scopedSources),
  hermesAvailable: hasLocalHermes(),
});
function publishWorkIndex() {
  workIndexRevision++;
  if (window && !window.isDestroyed()) emit({
    type: "work-index", folder: workSource?.index.folder ?? "",
    revision: workIndexRevision, index: workSource?.status,
  });
}
function setWorkSource(folder?: string, usingModel = false) {
  workSource?.controller.abort();
  workSource?.watcher?.close();
  clearTimeout(workSource?.timer);
  const controller = new AbortController();
  const selectedModel = { ...settings };
  let acceptsAudio = selectedModel.aiProvider === "compatible" && !!selectedModel.aiApiKey;
  const cacheKey = createHash("sha256").update(JSON.stringify([
    "work-index-v1", folder, selectedModel.aiProvider, selectedModel.aiBaseUrl, selectedModel.aiModel,
  ])).digest("hex");
  workSource = folder ? {
    index: new WorkIndex(folder, usingModel ? {
      signal: controller.signal,
      cache: path.join(app.getPath("userData"), "work-index", cacheKey),
      modelCache: path.join(app.getPath("userData"), "work-speech-model"),
      readAudio: async (source, wav) => {
        if (!acceptsAudio) return;
        try { return await runIndexRequest(controller.signal, (signal) => readWorkAudio(source, wav, selectedModel, signal)); }
        catch {
          controller.signal.throwIfAborted();
          acceptsAudio = false;
        }
      },
      read: (source, material, visuals) => {
        if (selectedModel.aiProvider !== "ollama" && selectedModel.aiProvider !== "trial" && !selectedModel.aiApiKey && !isLocalLoopbackUrl(selectedModel.aiBaseUrl))
          return Promise.reject(new Error("请在 AI 模型设置中填写 API Key"));
        return runIndexRequest(controller.signal, (signal) => readWorkWithAI(source, material, visuals, selectedModel, signal));
      },
    } : undefined),
    pending: false, usingModel, controller,
    status: { state: "indexing", done: 0, total: 0, unreadable: 0, usingModel },
  } : undefined;
  publishWorkIndex();
  if (workSource) void refreshWorkIndex(workSource);
}
let workSourceChange = Promise.resolve();
function saveWorkSource(folder?: string, expected?: typeof workSource) {
  const change = workSourceChange.then(async () => {
    if (expected && workSource !== expected) return;
    if (folder) {
      const temporary = workSourcePath() + ".tmp";
      await writeFile(temporary, JSON.stringify({ path: folder, usingModel: true }), { mode: 0o600 });
      await rename(temporary, workSourcePath());
    } else {
      await rm(workSourcePath(), { force: true });
    }
    setWorkSource(folder, !!folder);
  });
  workSourceChange = change.catch(() => {});
  return change;
}

function refreshWorkIndex(source: NonNullable<typeof workSource>, retryIncomplete = false): Promise<void> {
  if (source.refreshing) {
    source.pending = true;
    return source.refreshing;
  }
  if (!source.watcher) {
    try {
      const watcher = watch(source.index.folder, { recursive: true }, () => {
        if (workSource !== source) return;
        clearTimeout(source.timer);
        source.timer = setTimeout(() => void refreshWorkIndex(source), 400);
      });
      source.watcher = watcher;
      watcher.on("error", () => {
        watcher.close();
        source.watcher = undefined;
      });
    } catch { /* A manual refresh can retry a folder that is unavailable. */ }
  }
  source.refreshing = (async () => {
    do {
      source.pending = false;
      source.status = { state: "indexing", done: 0, total: 0, unreadable: 0, usingModel: source.usingModel };
      publishWorkIndex();
      try {
        const { total, unreadable, details } = await source.index.refresh((done, total, unreadable, details) => {
          if (workSource !== source) return;
          source.status = { state: "indexing", done, total, unreadable, usingModel: source.usingModel, details };
          publishWorkIndex();
        }, retryIncomplete);
        const result = { done: total, total, unreadable, details, usingModel: source.usingModel };
        source.status = total > unreadable
          ? { state: "ready", ...result }
          : { state: "error", ...result, message: "文件夹中没有可索引的资料。" };
      } catch {
        source.status = { ...source.status, state: "error", message: "无法读取资料文件夹，请检查路径和权限后重试。" };
      }
      if (workSource === source) publishWorkIndex();
    } while (workSource === source && source.pending);
    source.refreshing = undefined;
  })();
  return source.refreshing;
}
function connectedIndex() {
  if (!workSource) throw new Error("请先选择工作记录文件夹。");
  if (workSource.status.state !== "ready") throw new Error(workSource.status.message ?? "正在建立资料索引，请稍候。");
  return workSource.index;
}
/** 给官网核对用的项目资料文本：最近文件摘要 + 与品牌名相关的片段（只在本机使用，不上传）。 */
function brandFolderText(brandName: string): string {
  if (!workSource || workSource.status.state !== "ready") return "";
  try {
    const parts: string[] = [];
    try { parts.push(...workSource.index.latest().sections.map((sec) => sec.content)); } catch { /* empty folder */ }
    const related = workSource.index.search(`${brandName} 官网 홈페이지 website www http`, true);
    if (related) parts.push(...related.sections.map((sec) => sec.content));
    return parts.join("\n").slice(0, 200_000);
  } catch {
    return "";
  }
}
function ensureAIConfigured() {
  if (settings.aiProvider !== "ollama" && settings.aiProvider !== "trial" && !settings.aiApiKey && !isLocalLoopbackUrl(settings.aiBaseUrl))
    throw new Error("请先在服务设置中填写 AI API Key，或切换为「内置免费试用」。");
}

const answerControllers = new Map<string, AbortController>();
let indexRequest: AbortController | undefined;
let resumeIndex: (() => void) | undefined;
let indexMayRun = Promise.resolve();

async function runIndexRequest(signal: AbortSignal, run: (signal: AbortSignal) => Promise<string>) {
  while (true) {
    await indexMayRun;
    signal.throwIfAborted();
    if (answerControllers.size) continue;
    const request = new AbortController();
    indexRequest = request;
    try {
      return await run(AbortSignal.any([signal, request.signal]));
    } catch (error) {
      if (!request.signal.aborted || signal.aborted) throw error;
    } finally {
      if (indexRequest === request) indexRequest = undefined;
    }
  }
}

async function runAnswer(request: unknown, run: (update?: (answer: WorkAnswer) => void, signal?: AbortSignal) => Promise<WorkAnswer>) {
  const publish = typeof request === "string" && !!request && request.length <= 64;
  const id = publish ? request : randomUUID();
  const controller = new AbortController();
  if (!answerControllers.size) indexMayRun = new Promise<void>((resolve) => { resumeIndex = resolve; });
  answerControllers.get(id)?.abort();
  answerControllers.set(id, controller);
  indexRequest?.abort();
  try {
    return await run(publish ? (answer) => {
      if (!controller.signal.aborted) emit({ type: "answer-progress", requestId: id, answer });
    } : undefined, controller.signal);
  } finally {
    if (answerControllers.get(id) === controller) answerControllers.delete(id);
    if (!answerControllers.size) { resumeIndex?.(); resumeIndex = undefined; }
  }
}

let warmingModel: string | undefined;
async function warmLocalAnswer() {
  if (settings.aiProvider !== "ollama" || warmingModel === settings.aiModel) return;
  const config = settings;
  warmingModel = config.aiModel;
  try { await warmAnswerModel(config); }
  catch { /* The first question reports model connection errors. */ }
  finally { if (warmingModel === config.aiModel) warmingModel = undefined; }
}

function stopSocket() {
  connectionGeneration++;
  active = false;
  clearInterval(keepAlive);
  clearInterval(heartbeat);
  const old = socket;
  socket = undefined;
  speakerAudio = undefined;
  old?.terminate();
  if (trialLease) {
    const elapsed = (Date.now() - trialStartedAt) / 1000;
    void endTrialLease(trialLease, elapsed);
    trialLease = undefined;
    trialStartedAt = 0;
  }
}
function pause() {
  stopSocket();
  flushArchive();
  emit({ type: "interim", text: "" });
  emit({ type: "status", state: "paused" });
}
function fail(message: string) {
  stopSocket();
  emit({ type: "interim", text: "" });
  emit({ type: "status", state: "error", message });
}
async function start(sampleRate: number, consent: boolean, mode: TranslationMode = "bilingual", recording = false) {
  if (!["bilingual", "transcribe", "zh", "ko", "en", "ja"].includes(mode)) throw new Error("不支持的翻译目标语言。");
  if (consent !== true) throw new Error("请先确认对方同意收音及云端处理。");
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000)
    throw new Error("不支持的音频采样率。");
  stopSocket();
  const generation = connectionGeneration;
  if (
    process.platform === "darwin" &&
    !(await systemPreferences.askForMediaAccess("microphone"))
  )
    throw new Error(
      "麦克风权限未开启。请在系统设置 → 隐私与安全性 → 麦克风中允许听译。",
    );
  if (generation !== connectionGeneration) throw new Error("连接已取消。");
  let sonioxKey = settings.sonioxKey;
  if (!sonioxKey) {
    trialLease = await requestTrialLease();
    trialStartedAt = Date.now();
    sonioxKey = trialLease.key;
  }
  emit({ type: "status", state: "connecting" });
  const ws = new WebSocket("wss://stt-rt.soniox.com/transcribe-websocket", {
    headers: { Authorization: `Bearer ${sonioxKey}` },
    handshakeTimeout: 10_000,
  });
  socket = ws;
  const turns = new SonioxTurns();
  const id = randomUUID();
  const timestamp = Date.now();
  const review = recording === true ? new RecordedMeeting() : undefined;
  if (review) {
    const unfinished = [...recordingReviews].filter(([, item]) => !item.path);
    for (const [key] of unfinished.slice(0, -2)) recordingReviews.delete(key);
    recordingReviews.set(id, review);
  }
  const participants = participantVoiceprints.map(({ name, profile }) => ({ name, embedding: profile.embedding }));
  if (voiceprint) participants.unshift({ name: "我", embedding: voiceprint.embedding });
  const audio = participants.length ? new SpeakerAudio(sampleRate) : undefined;
  speakerAudio = audio;
  const pendingTurns = new Map<string, { startMs: number; endMs: number }>();
  let checkingTurns = false;
  let speakerModelFailed = false;
  async function identifyTurns() {
    if (!participants.length || !audio || checkingTurns || speakerModelFailed) return;
    checkingTurns = true;
    try {
      for (const [turnId, { startMs, endMs }] of pendingTurns) {
        pendingTurns.delete(turnId);
        if (socket !== ws) break;
        const samples = audio.sample(startMs, endMs);
        if (!samples) continue;
        const embed = await prepareSpeakerModel(speakerModelPath());
        if (socket !== ws) break;
        const name = await identifyVoice(samples, participants, embed);
        if (socket === ws && name) emit({ type: "speaker-match", turnId, name });
      }
    } catch {
      speakerModelFailed = true;
      pendingTurns.clear();
      if (socket === ws) emit({ type: "speaker-error" });
    } finally {
      checkingTurns = false;
    }
  }
  return new Promise<string>((resolve, reject) => {
    let opened = false;
    ws.on("open", () => {
      if (socket !== ws) {
        ws.terminate();
        reject(new Error("连接已取消。"));
        return;
      }
      ws.send(JSON.stringify({
        ...sonioxConfig(sampleRate, mode),
        context: sonioxContext(settings.role, settings.terms, mode, settings.customGlossary),
      }));
      opened = true;
      active = true;
      lastPong = Date.now();
      keepAlive = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN)
          ws.send(JSON.stringify({ type: "keepalive" }));
      }, 4000);
      heartbeat = setInterval(() => {
        if (Date.now() - lastPong > 15_000) {
          fail("识别连接中断，请检查网络并点击继续。");
          return;
        }
        if (ws.readyState === WebSocket.OPEN) ws.ping();
      }, 5000);
      emit({ type: "status", state: "listening" });
      void warmLocalAnswer();
      resolve(id);
    });
    ws.on("pong", () => {
      lastPong = Date.now();
    });
    ws.on("message", (data) => {
      if (!active || socket !== ws) return;
      let result: SonioxResponse;
      try { result = JSON.parse(data.toString()); } catch { return; }
      if (result.error_code) {
        fail(serviceError(result.error_code, "Soniox"));
        return;
      }
      if (!result.tokens?.length) return;
      for (const turn of turns.accept(result)) {
        const turnId = `${id}-${turn.id}`;
        const time = turn.startMs === undefined ? Date.now() : timestamp + turn.startMs;
        const asrResult = applyAsrFixes(turn.original, settings.customGlossary?.asrFixes ?? []);
        const fixedOriginal = asrResult.text;
        emit({ ...turn, original: fixedOriginal, type: "turn", id: turnId, timestamp: time,
          ...(asrResult.fixed.length ? { asrFixed: asrResult.fixed } : {}),
          targetLanguage: mode === "transcribe"
            ? undefined
            : mode === "bilingual"
              ? (turn.sourceLanguage === "zh" ? "ko" : turn.sourceLanguage === "ko" ? "zh" : undefined)
              : mode,
        });
        if (turn.final && fixedOriginal) review?.caption({ ...turn, original: fixedOriginal });
        if (turn.justFinalized && turn.speaker && fixedOriginal) {
          const { speakerStartMs: startMs, speakerEndMs: endMs } = turn;
          const range = startMs !== undefined && endMs !== undefined ? { startMs, endMs } : undefined;
          review?.speaker(turn.speaker, fixedOriginal, range);
          if (audio && range && participants.length && !speakerModelFailed) pendingTurns.set(turnId, range);
        }
      }
      if (pendingTurns.size) void identifyTurns();
    });
    ws.on("unexpected-response", (_request, response) => {
      const message = serviceError(response.statusCode ?? 500, "Soniox");
      response.resume();
      if (socket === ws) fail(message);
      reject(new Error(message));
    });
    ws.on("error", () => {
      const message = "无法连接语音识别服务，请检查网络和密钥后重试。";
      if (socket === ws) fail(message);
      if (!opened) reject(new Error(message));
    });
    ws.on("close", () => {
      if (!opened) reject(new Error("识别连接未建立，请重试。"));
      if (socket === ws)
        fail(
          "识别连接已断开。已确认字幕已保留，点击继续重新收音；断开期间的语音不会补录。",
        );
    });
  });
}

void app.whenReady().then(async () => {
  await ensureEnvFile();
  try {
    if (safeStorage.isEncryptionAvailable())
      settings = { sonioxKey: "", role: "", terms: "", aiProvider: "ollama",
        aiBaseUrl: "http://127.0.0.1:11434/v1", aiModel: "qwen3.8:27b", aiApiKey: "", ...JSON.parse(
        safeStorage.decryptString(await readFile(settingsPath())),
      ) };
  } catch {
    /* First launch, or credentials unavailable: require settings again. */
  }
  const envKey = await sonioxKeyFromEnv();
  if (envKey) settings.sonioxKey = envKey;
  settings.customGlossary = normalizeCustomGlossary(settings.customGlossary);
  if (!settings.searchApiKey) {
    const tavilyEnv = await discoverTavilyKeyFromEnv(envPath());
    if (tavilyEnv) settings.searchApiKey = tavilyEnv;
  }
  try {
    meetingBrief = normalizeMeetingBrief(JSON.parse(await readFile(meetingBriefPath(), "utf8")));
  } catch {
    meetingBrief = defaultMeetingBrief(undefined, settings.ourRole || settings.role);
  }
  try {
    const parsed = JSON.parse(await readFile(workSourcePath(), "utf8")) as { path?: string; usingModel?: boolean };
    if (typeof parsed.path === "string" && parsed.path) setWorkSource(parsed.path, parsed.usingModel === true);
  } catch {
    /* Work source has not been selected. */
  }
  try {
    if (safeStorage.isEncryptionAvailable()) {
      const parsed = JSON.parse(safeStorage.decryptString(await readFile(voiceprintPath()))) as Voiceprint;
      if (parsed.version === 1 && parsed.embedding?.length === 512 && parsed.embedding.every(Number.isFinite)) voiceprint = parsed;
    }
  } catch {
    /* Voiceprint has not been enrolled, or cannot be decrypted on this Mac. */
  }
  try {
    if (safeStorage.isEncryptionAvailable()) {
      const parsed = JSON.parse(safeStorage.decryptString(await readFile(participantVoiceprintPath()))) as typeof participantVoiceprints;
      participantVoiceprints = parsed.filter(({ name, profile }) => typeof name === "string" && name !== "我" &&
        profile?.version === 1 && profile.embedding?.length === 512 && profile.embedding.every(Number.isFinite));
    }
  } catch {
    /* No confirmed participant voiceprints are stored. */
  }
  window = new BrowserWindow({
    width: 1240,
    height: 850,
    minWidth: 850,
    minHeight: 640,
    title: "听译 · Translate",
    backgroundColor: "#ecebe6",
    ...(process.platform === "darwin"
      ? {
          titleBarStyle: "hiddenInset" as const,
          trafficLightPosition: { x: 16, y: 18 },
        }
      : {}),
    webPreferences: {
      preload: path.join(here, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const trustedURL = app.isPackaged
    ? new URL(`file://${path.join(here, "../dist/index.html")}`).href
    : "http://127.0.0.1:5173/";
  function trustedFrame(url: string) {
    if (!app.isPackaged) return url.startsWith("http://127.0.0.1:5173/");
    try {
      const frame = new URL(url);
      frame.search = "";
      frame.hash = "";
      return frame.href === trustedURL;
    } catch { return false; }
  }
  session.defaultSession.setPermissionRequestHandler(
    (contents, permission, callback) =>
      callback(
        contents.id === window.webContents.id &&
          trustedFrame(contents.getURL()) &&
          permission === "media",
      ),
  );
  session.defaultSession.setPermissionCheckHandler(
    (contents, permission) =>
      !!contents &&
      contents.id === window.webContents.id &&
      trustedFrame(contents.getURL()) &&
      permission === "media",
  );
  window.webContents.on("will-prevent-unload", (event) => {
    const choice = dialog.showMessageBoxSync(window, {
      type: "warning", buttons: ["返回保存", "放弃录音并关闭"], defaultId: 0, cancelId: 0,
      message: "还有正在录制或未保存的录音", detail: "请先暂停翻译并保存录音，关闭后无法恢复。",
    });
    if (choice === 1) event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, url) => {
    if (!trustedFrame(url)) event.preventDefault();
  });
  function handle(channel: string, callback: (...args: any[]) => unknown) {
    ipcMain.handle(channel, (event, ...args) => {
      if (
        event.sender.id !== window.webContents.id ||
        !trustedFrame(event.senderFrame?.url ?? "")
      )
        throw new Error("不允许的请求。");
      return callback(...args);
    });
  }
  handle("records:open", () => {
    mkdirSync(recordsPath(), { recursive: true, mode: 0o700 });
    return shell.openPath(recordsPath());
  });
  handle("records:open-folder", (folderPath: unknown) => {
    if (typeof folderPath !== "string" || !folderPath.trim()) throw new Error("目录路径无效。");
    const root = path.resolve(recordsPath());
    const target = path.resolve(folderPath);
    if (target !== root && !target.startsWith(root + path.sep)) throw new Error("只能打开本地记录目录下的文件夹。");
    return shell.openPath(target);
  });
  handle("external:open", async (rawUrl: unknown) => {
    if (typeof rawUrl !== "string") throw new Error("链接无效。");
    let parsed: URL;
    try { parsed = new URL(rawUrl); } catch { throw new Error("链接格式无效。"); }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("仅支持打开 HTTP/HTTPS 外部链接。");
    await shell.openExternal(parsed.href);
  });
  handle("verify:utterance", async (input: unknown) => {
    const req = input as VerifyRequest;
    if (!req || typeof req.original !== "string" || !req.original.trim() || req.original.length > 4000) {
      throw new Error("需要有效的字幕原句才能查证。");
    }
    ensureAIConfigured();
    return verifyUtterance(req, settings);
  });
  handle("verify:auto-gate", async (input: unknown) => {
    const req = input as AutoVerifyGateRequest;
    if (!req || typeof req.original !== "string" || !req.original.trim() || !req.brief) {
      return { shouldVerify: false, reason: "输入无效" };
    }
    ensureAIConfigured();
    return gateAutoVerification(req, settings);
  });
  handle("hermes:list-profiles", async () => {
    const profiles = await discoverHermesProfiles();
    return profiles.map((p) => p.summary);
  });
  handle("hermes:apply-profile", async (profileId: unknown) => {
    if (active || socket) throw new Error("请先暂停收音再切换模型。");
    if (typeof profileId !== "string" || !profileId) throw new Error("配置 ID 无效。");
    const profiles = await discoverHermesProfiles();
    const target = profiles.find((p) => p.summary.id === profileId);
    if (!target) throw new Error("未找到对应的本机 Hermes 模型配置。");
    const next: Settings = {
      ...settings,
      aiProvider: target.summary.provider,
      aiBaseUrl: target.summary.baseUrl,
      aiModel: target.summary.model,
      aiApiKey: target.apiKey || settings.aiApiKey,
    };
    await persistSettings(next);
    const modelChanged = settings.aiProvider !== next.aiProvider || settings.aiModel !== next.aiModel ||
      settings.aiBaseUrl !== next.aiBaseUrl || settings.aiApiKey !== next.aiApiKey;
    settings = next;
    if (modelChanged && workSource?.usingModel) setWorkSource(workSource.index.folder, true);
    return status();
  });
  handle("magpie:status", () => probeMagpieStatus());
  handle("magpie:register-agent", async () => {
    const pluginFolder = app.isPackaged
      ? path.join(process.resourcesPath, "magpie")
      : path.join(app.getAppPath(), "magpie");
    return registerTranslateAgentInMagpie(pluginFolder);
  });
  handle("meeting:export", async (rawInput: unknown) => {
    const input = rawInput as MeetingExportInput;
    if (!input || typeof input.sessionKey !== "string" || !Array.isArray(input.utterances) || !Array.isArray(input.cards)) {
      throw new Error("会议导出数据无效。");
    }
    const audioFiles: string[] = [];
    for (const sid of input.recordingSessionIds ?? []) {
      const review = typeof sid === "string" ? recordingReviews.get(sid) : undefined;
      if (review?.path && existsSync(review.path)) audioFiles.push(review.path);
    }
    return exportLiveMeetingFolder(recordsPath(), input, audioFiles);
  });
  handle("glossary:import-md", async () => {
    const result = await dialog.showOpenDialog(window, {
      title: "选择 Markdown 词库文档 (.md)",
      properties: ["openFile"],
      filters: [{ name: "Markdown / 文本词库", extensions: ["md", "markdown", "txt"] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const filePath = result.filePaths[0];
    const content = await readFile(filePath, "utf8");
    if (content.length > 512 * 1024) throw new Error("词库文档过大（上限 512 KB）。");
    return { fileName: path.basename(filePath), content };
  });
  handle("brief:get", () => ({
    ...meetingBrief,
    folder: workSource?.index.folder ?? meetingBrief.folder,
  }));
  handle("brief:save", async (input: unknown) => {
    const normalized = normalizeMeetingBrief({
      ...(input as Partial<MeetingBrief>),
      folder: workSource?.index.folder ?? (input as Partial<MeetingBrief>)?.folder,
      updatedAt: Date.now(),
    });
    await persistMeetingBrief(normalized);
    const combinedRole = [
      normalized.ourEntity && `${normalized.ourEntity}`,
      normalized.ourBoundary && `${normalized.ourBoundary}`,
    ].filter(Boolean).join(" · ");
    if (combinedRole && safeStorage.isEncryptionAvailable() && !active && !socket) {
      const next = { ...settings, ourRole: combinedRole.slice(0, 1000) };
      await persistSettings(next).catch(() => {});
      settings = next;
    }
    return normalized;
  });
  handle("brief:extract", async () => {
    const context = connectedIndex().latest();
    const extracted = await extractMeetingBriefFromWork(context, settings);
    const brandName = extracted.brandName || meetingBrief.brandName;
    let brandDomains = meetingBrief.brandName === brandName ? meetingBrief.brandDomains : [];
    if (brandName && !brandDomains.length) {
      brandDomains = await findBrandOfficialSites(brandName, settings, brandFolderText(brandName)).catch(() => []);
    }
    const merged: MeetingBrief = {
      ...extracted,
      ourEntity: extracted.ourEntity || meetingBrief.ourEntity,
      ourBoundary: extracted.ourBoundary || meetingBrief.ourBoundary,
      sourceMode: meetingBrief.sourceMode,
      brandName,
      brandDomains,
    };
    await persistMeetingBrief(merged);
    return merged;
  });
  handle("brief:find-official-site", async (input: unknown) => {
    if (typeof input !== "string" || !input.trim() || input.length > 60) throw new Error("请输入 1–60 字的品牌名。");
    return findBrandOfficialSites(input.trim(), settings, brandFolderText(input.trim()));
  });
  handle("search-sources:save", async (input: unknown) => {
    if (!Array.isArray(input) || input.length > 100) throw new Error("来源列表格式无效。");
    const next: Settings = { ...settings, scopedSources: normalizeScopedSources(input) };
    await persistSettings(next);
    settings = next;
    return status();
  });
  handle("verify:follow-up", async (input: unknown) => {
    const req = input as VerifyFollowUpRequest;
    if (!req || !req.card || typeof req.question !== "string" || !req.question.trim() || req.question.length > 2000) {
      throw new Error("请输入 1–2000 字的追问内容。");
    }
    ensureAIConfigured();
    return followUpVerification(req, settings);
  });
  handle("pure-recording:start", () => startPureRecording(recordsPath()));
  handle("pure-recording:chunk", async (id: unknown, data: unknown) => {
    if (typeof id !== "string" || !(data instanceof ArrayBuffer) || data.byteLength > 32 * 1024 * 1024) {
      throw new Error("录音分片无效。");
    }
    await appendPureRecordingChunk(id, data);
  });
  handle("pure-recording:stop", async (id: unknown, durationSec: unknown) => {
    if (typeof id !== "string" || typeof durationSec !== "number" || !Number.isFinite(durationSec)) {
      throw new Error("结束录音参数无效。");
    }
    return stopPureRecording(id, durationSec);
  });
  handle("pure-recording:list", () => listPureRecordings(recordsPath()));
  handle("pure-recording:audio", async (id: unknown) => {
    if (typeof id !== "string" || !id) throw new Error("录音 ID 无效。");
    return readPureRecordingAudio(recordsPath(), id);
  });
  handle("pure-recording:minutes-plan", async (id: unknown) => {
    if (typeof id !== "string" || !id) throw new Error("录音 ID 无效。");
    return planPureRecordingMinutes(settings);
  });
  handle("pure-recording:transcribe", async (id: unknown) => {
    if (typeof id !== "string" || !id) throw new Error("录音 ID 无效。");
    return transcribePureRecording(
      recordsPath(),
      id,
      path.join(app.getPath("userData"), "work-speech-model"),
      (stage, message) => emit({ type: "pure-minutes-progress", recordingId: id, stage, message }),
    );
  });
  handle("pure-recording:generate-minutes", async (id: unknown, allowCloudUpload: unknown) => {
    if (typeof id !== "string" || !id) throw new Error("录音 ID 无效。");
    ensureAIConfigured();
    return generatePureRecordingMinutes(
      recordsPath(),
      id,
      settings,
      path.join(app.getPath("userData"), "work-speech-model"),
      allowCloudUpload === true,
      (stage, message) => emit({ type: "pure-minutes-progress", recordingId: id, stage, message }),
    );
  });
  const lastWorkspacePath = () => path.join(app.getPath("userData"), "last-workspace.json");
  handle("sessions:list", () => listSavedSessions(recordsPath()));
  handle("sessions:load", (sessionId: unknown) => {
    if (typeof sessionId !== "string" || !sessionId) throw new Error("历史记录 ID 无效。");
    return loadSavedSession(recordsPath(), sessionId);
  });
  handle("workspace:get-last", () => readLastWorkspaceState(lastWorkspacePath()));
  handle("workspace:save-last", async (state: unknown) => {
    if (!state || typeof state !== "object") return;
    await writeLastWorkspaceState(lastWorkspacePath(), state as any);
  });
  handle("recording:archive", async (data: unknown, sessionId: unknown) => {
    if (!(data instanceof ArrayBuffer) || !data.byteLength || data.byteLength > 256 * 1024 * 1024)
      throw new Error("录音文件无效或超过 256 MB。");
    await mkdir(recordsPath(), { recursive: true, mode: 0o700 });
    const destination = path.join(recordsPath(), `录音-${Date.now()}-${randomUUID()}.webm`);
    await writeFile(destination, Buffer.from(data), { mode: 0o600 });
    const review = typeof sessionId === "string" ? recordingReviews.get(sessionId) : undefined;
    if (review && typeof sessionId === "string" && !review.path) {
      review.path = destination;
      void reviewGlossary(sessionId, review);
    }
    return destination;
  });
  handle("recording:history", () => [...recordingReviews].flatMap(([sessionId, review]) => {
    const timestamp = Number(review.path && path.basename(review.path).split("-")[1]);
    return timestamp ? [{ sessionId, timestamp, review: review.snapshot() }] : [];
  }).sort((a, b) => b.timestamp - a.timestamp));
  handle("recording:speaker-sample", async (sessionId: unknown, number: unknown, index: unknown) => {
    const review = savedRecording(sessionId);
    const speaker = typeof number === "string" ? review.speakers.get(number) : undefined;
    const offset = typeof index === "number" && Number.isInteger(index) ? speaker?.sampleStarts[index] : undefined;
    if (offset === undefined) throw new Error("这段试听不可用。");
    return speakerSampleWav(await reviewSample(review, offset));
  });
  handle("recording:confirm-speaker", async (sessionId: unknown, number: unknown, input: unknown) => {
    const review = savedRecording(sessionId);
    const speaker = typeof number === "string" ? review.speakers.get(number) : undefined;
    const name = typeof input === "string" ? input.trim() : "";
    if (!speaker || speaker.sampleStarts.length !== 3) throw new Error("此说话人的清晰样本不足。");
    if (!name || name.length > 80 || name === "我" || /[\r\n]/.test(name)) throw new Error("请输入参与者的姓名或代号。");
    if (active || socket) throw new Error("请先暂停翻译再保存参与者声纹。");
    if (speaker.name || participantVoiceprints.some((item) => item.name.toLowerCase() === name.toLowerCase()))
      throw new Error("此说话人已保存，或该姓名已有声纹。");
    const samples = await Promise.all(speaker.sampleStarts.map((offset) => reviewSample(review, offset)));
    const profile = await createVoiceprintFromClips(samples, speakerModelPath());
    if (active || socket || recordingReviews.get(sessionId as string) !== review) throw new Error("当前录音状态已变化，请重试。");
    if (speaker.name || participantVoiceprints.some((item) => item.name.toLowerCase() === name.toLowerCase()))
      throw new Error("此说话人已保存，或该姓名已有声纹。");
    saveParticipants([...participantVoiceprints, { name, profile }]);
    speaker.name = name;
    publishReview(sessionId as string, review);
  });
  handle("voiceprint:list-speakers", () => participantVoiceprints.map(({ name }) => name));
  handle("voiceprint:delete-speaker", (name: unknown) => {
    if (active || socket) throw new Error("请先暂停翻译再删除参与者声纹。");
    saveParticipants(participantVoiceprints.filter((profile) => profile.name !== name));
  });
  handle("recording:retry-glossary", (sessionId: unknown) => {
    const review = savedRecording(sessionId);
    if (review.glossary.state === "error") void reviewGlossary(sessionId as string, review);
  });
  handle("recording:apply-glossary", (sessionId: unknown, indexes: unknown) => {
    const review = savedRecording(sessionId);
    if (active || socket) throw new Error("请先暂停翻译再更新词汇表。");
    if (!safeStorage.isEncryptionAvailable()) throw new Error("系统安全存储不可用。");
    if (review.glossary.state !== "ready" || !Array.isArray(indexes) || !indexes.length ||
      indexes.some((index) => !Number.isInteger(index) || !review.glossary.suggestions[index]))
      throw new Error("请选择要保存的词条。");
    const next = { ...settings, terms: mergeRecordingGlossary(settings.terms, indexes.map((index) => review.glossary.suggestions[index])) };
    if (next.terms.length > 10000) throw new Error("词汇表已达到长度上限。");
    const file = settingsPath();
    writeFileSync(file + ".tmp", safeStorage.encryptString(JSON.stringify(next)), { mode: 0o600 });
    renameSync(file + ".tmp", file);
    settings = next;
    const applied = new Set(indexes);
    review.glossary.suggestions = review.glossary.suggestions.filter((_, index) => !applied.has(index));
    publishReview(sessionId as string, review);
    return status();
  });
  handle("recording:save", async (data: unknown) => {
    if (!(data instanceof ArrayBuffer) || !data.byteLength || data.byteLength > 256 * 1024 * 1024)
      throw new Error("录音文件无效或超过 256 MB，请缩短单次录音。");
    const result = await dialog.showSaveDialog(window, {
      title: "保存录音", defaultPath: `听译录音-${new Date().toISOString().replace(/[:.]/g, "-")}.webm`,
      filters: [{ name: "WebM 音频", extensions: ["webm"] }],
    });
    if (result.canceled || !result.filePath) return false;
    await writeFile(result.filePath, Buffer.from(data), { mode: 0o600 });
    return true;
  });
  handle("settings:get", status);
  handle("work-source:choose", async () => {
    const result = await dialog.showOpenDialog(window, {
      title: "选择工作记录文件夹",
      defaultPath: workSource?.index.folder,
      properties: ["openDirectory"],
      message: "应用会用当前所选 AI 模型预读此文件夹。使用云端模型时，资料内容将发送至该服务。",
    });
    if (result.canceled || !result.filePaths[0]) return status();
    const folder = await realpath(result.filePaths[0]);
    await saveWorkSource(folder);
    return status();
  });
  handle("work-source:disconnect", async () => {
    await saveWorkSource();
    return status();
  });
  handle("work-source:refresh", async () => {
    const source = workSource;
    if (!source) throw new Error("请先选择工作记录文件夹。");
    if (source.usingModel) {
      await refreshWorkIndex(source, true);
    } else {
      await saveWorkSource(source.index.folder, source);
    }
  });
  handle("work-source:read", () => connectedIndex().latest());
  handle("local-model:status", localModelStatus);
  handle("local-model:analyze-work", () => analyzeWorkContext(connectedIndex().latest()));
  handle("ai:ask-work", async (question: unknown, request?: unknown, history?: unknown) => {
    if (typeof question !== "string" || !question.trim() || question.length > 2000)
      throw new Error("请输入 1–2000 字的问题。");
    ensureAIConfigured();
    const context = connectedIndex().search(question.trim(), true, typeof history === "string" ? history.slice(-800) : "");
    if (!context) throw new Error("资料索引中没有可用内容。");
    return runAnswer(request, (update, signal) => askWorkQuestion(context, question.trim(), settings, update, signal,
      typeof history === "string" ? history.slice(-5000) : ""));
  });
  handle("ai:ask-conversation", async (transcript: unknown, question?: unknown, translation?: unknown, requestId?: unknown, history?: unknown) => {
    if (typeof transcript !== "string" || transcript.length > 30_000 || (!transcript.trim() && (typeof question !== "string" || !question.trim())))
      throw new Error("当前还没有足够的对话内容。");
    const latest = typeof question === "string" ? question.trim().slice(-2000) : transcript.trim().slice(-2000);
    const related = [typeof translation === "string" ? translation.slice(-600) : "", typeof history === "string" ? history.slice(-800) : ""].join("\n");
    ensureAIConfigured();
    const context = workSource?.status.state === "error" ? undefined : workSource?.index.search(latest, false, related);
    const briefParts = [
      meetingBrief.topic ? `会议主题：${meetingBrief.topic}` : "",
      meetingBrief.focusPoints.length ? `关注重点：${meetingBrief.focusPoints.join("、")}` : "",
      meetingBrief.ourEntity ? `我方身份：${meetingBrief.ourEntity}` : "",
      meetingBrief.ourBoundary ? `我方职责边界：${meetingBrief.ourBoundary}` : "",
      !meetingBrief.ourEntity && settings.ourRole ? `我方立场：${settings.ourRole}` : "",
    ].filter(Boolean).join("\n");
    return runAnswer(requestId, (update, signal) => analyzeConversation(transcript.trim(), settings, context, latest, update, signal,
      typeof history === "string" ? history.slice(-5000) : "", briefParts));
  });
  handle("ai:warm-answer", warmLocalAnswer);
  handle("ai:cancel-answer", (request: unknown) => {
    if (typeof request === "string") answerControllers.get(request)?.abort();
  });
  handle("ai:summarize-meeting", async (transcript: unknown, mode: unknown) => {
    if (typeof transcript !== "string" || !transcript.trim() || (mode !== "live" && mode !== "final"))
      throw new Error("请先生成会议字幕。");
    ensureAIConfigured();
    return summarizeMeeting(transcript.trim(), mode, settings);
  });
  handle("ai:list-models", async (input: AIModelQuery) => {
    if (!input || !["trial", "ollama", "compatible", "anthropic"].includes(input.aiProvider) ||
      typeof input.aiBaseUrl !== "string" || typeof input.aiApiKey !== "string")
      throw new Error("模型服务配置无效。");
    const query = { ...input, aiBaseUrl: input.aiBaseUrl.trim(), aiApiKey: input.aiApiKey.trim() || settings.aiApiKey };
    if (query.aiProvider !== "ollama" && query.aiProvider !== "trial") {
      const loopback = isLocalLoopbackUrl(query.aiBaseUrl);
      if (!query.aiApiKey && !loopback) throw new Error("请先填写 API Key。");
      let url: URL;
      try { url = new URL(query.aiBaseUrl); } catch { throw new Error("AI API 地址无效。"); }
      if (url.protocol !== "https:" && !loopback)
        throw new Error("云端 AI API 必须使用 HTTPS。");
    }
    return listAIModels(query);
  });
  handle("voiceprint:enroll", async (samples: unknown, sampleRate: unknown) => {
    if (active || socket) throw new Error("请先暂停翻译再录入声纹。");
    if (!safeStorage.isEncryptionAvailable()) throw new Error("系统安全存储不可用，无法保存声纹。");
    if (!Array.isArray(samples) || samples.length !== 3 ||
      samples.some((sample) => !(sample instanceof ArrayBuffer) || sample.byteLength < 64000 || sample.byteLength > 4 * 1024 * 1024) ||
      !Number.isInteger(sampleRate) || (sampleRate as number) < 8000 || (sampleRate as number) > 192000)
      throw new Error("声纹录音格式无效。");
    const next = await createVoiceprint(samples, sampleRate as number, speakerModelPath());
    await writeFile(voiceprintPath(), safeStorage.encryptString(JSON.stringify(next)), { mode: 0o600 });
    voiceprint = next;
    return status();
  });
  handle("voiceprint:delete", async () => {
    if (active || socket) throw new Error("请先暂停翻译再删除声纹。");
    await rm(voiceprintPath(), { force: true });
    voiceprint = undefined;
    return status();
  });
  handle("settings:save", async (input: Settings) => {
    if (active || socket) throw new Error("请先暂停收音再修改设置。");
    if (!safeStorage.isEncryptionAvailable())
      throw new Error("系统安全存储不可用，无法保存密钥。");
    if (
      !input ||
      typeof input.sonioxKey !== "string" ||
      typeof input.role !== "string" || typeof input.terms !== "string" ||
      !["trial", "ollama", "compatible", "anthropic"].includes(input.aiProvider) ||
      typeof input.aiBaseUrl !== "string" || typeof input.aiModel !== "string" || typeof input.aiApiKey !== "string" ||
      input.role.length > 1000 || input.terms.length > 10000 || input.aiBaseUrl.length > 500 || input.aiModel.length > 100
    )
      throw new Error("设置格式无效。");
    const baseUrl = input.aiBaseUrl.trim();
    if (input.aiProvider === "compatible" || input.aiProvider === "anthropic") {
      let url: URL;
      try { url = new URL(baseUrl); } catch { throw new Error("AI API 地址无效。"); }
      if (url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname)))
        throw new Error("云端 AI API 必须使用 HTTPS。");
    }
    const searchProvider = input.searchProvider && ["auto", "tavily", "brave", "serper"].includes(input.searchProvider)
      ? input.searchProvider
      : (settings.searchProvider ?? "auto");
    const verifyDepth: VerifyDepth = input.verifyDepth && ["weak", "medium", "strong"].includes(input.verifyDepth)
      ? input.verifyDepth
      : (settings.verifyDepth ?? "medium");
    const customGlossary = input.customGlossary
      ? normalizeCustomGlossary(input.customGlossary)
      : normalizeCustomGlossary(settings.customGlossary);
    const ourRole = typeof input.ourRole === "string" ? input.ourRole.trim().slice(0, 1000) : (settings.ourRole ?? "");
    const searchApiKey = typeof input.searchApiKey === "string" && input.searchApiKey.trim()
      ? input.searchApiKey.trim()
      : (settings.searchApiKey ?? "");
    const next: Settings = { sonioxKey: input.sonioxKey.trim() || settings.sonioxKey,
      role: input.role.trim(), terms: input.terms.trim(), aiProvider: input.aiProvider,
      aiBaseUrl: baseUrl || settings.aiBaseUrl, aiModel: input.aiModel.trim() || settings.aiModel,
      aiApiKey: input.aiApiKey.trim() || settings.aiApiKey,
      searchProvider, searchApiKey, ourRole, verifyDepth, customGlossary,
      scopedSources: input.scopedSources ? normalizeScopedSources(input.scopedSources) : settings.scopedSources };
    await writeFile(
      settingsPath(),
      safeStorage.encryptString(JSON.stringify(next)),
      { mode: 0o600 },
    );
    const modelChanged = settings.aiProvider !== next.aiProvider || settings.aiModel !== next.aiModel ||
      settings.aiBaseUrl !== next.aiBaseUrl || settings.aiApiKey !== next.aiApiKey;
    settings = next;
    if (modelChanged && workSource?.usingModel) setWorkSource(workSource.index.folder, true);
    return status();
  });
  handle("session:start", start);
  handle("settings:open-env", async () => {
    await ensureEnvFile();
    await shell.openPath(envPath());
    return envPath();
  });
  handle("session:pause", pause);
  handle("session:clear", () => {
    pause();
    archivedSegments.clear();
    archiveId = randomUUID();
    resetMagpieSessionId();
  });

  let magpieWatcher: FSWatcher | undefined;
  let magpieBackup: Pick<Settings, "aiProvider" | "aiBaseUrl" | "aiModel" | "aiApiKey"> | undefined;
  let magpieManagedActive = false;
  if (!process.argv.some((arg) => arg.startsWith("--user-data-dir="))) {
    const syncFromMagpieBridge = async () => {
      if (active || socket) return;
      const bridge = await readMagpieBridgeConnection();
      if (bridge?.model && bridge?.baseUrl) {
        if (!magpieManagedActive) {
          magpieBackup = {
            aiProvider: settings.aiProvider,
            aiBaseUrl: settings.aiBaseUrl,
            aiModel: settings.aiModel,
            aiApiKey: settings.aiApiKey,
          };
          magpieManagedActive = true;
        }
        if (
          settings.aiProvider !== "compatible" ||
          settings.aiBaseUrl !== bridge.baseUrl ||
          settings.aiModel !== bridge.model ||
          settings.aiApiKey !== (bridge.apiKey ?? "")
        ) {
          settings = {
            ...settings,
            aiProvider: "compatible",
            aiBaseUrl: bridge.baseUrl,
            aiModel: bridge.model,
            aiApiKey: bridge.apiKey ?? "",
          };
          await persistSettings(settings).catch(() => {});
          emit({ type: "settings-updated", settings: status() });
        }
      } else if (magpieManagedActive && magpieBackup) {
        magpieManagedActive = false;
        settings = { ...settings, ...magpieBackup };
        magpieBackup = undefined;
        await persistSettings(settings).catch(() => {});
        emit({ type: "settings-updated", settings: status() });
      }
    };
    void ensureMagpieBridgeDir().then(async (dir) => {
      await syncFromMagpieBridge();
      try {
        magpieWatcher = watch(dir, () => {
          void syncFromMagpieBridge();
        });
      } catch { /* ignore watch errors */ }
    }).catch(() => {});
  }

  ipcMain.on("session:audio", (event, frame: unknown) => {
    if (
      event.sender.id !== window.webContents.id ||
      !trustedFrame(event.senderFrame?.url ?? "")
    )
      return;
    if (
      !active ||
      socket?.readyState !== WebSocket.OPEN ||
      !(frame instanceof ArrayBuffer) ||
      frame.byteLength > 65536 || frame.byteLength % 2 !== 0
    )
      return;
    if (socket.bufferedAmount > 256000) {
      fail("上传速度跟不上收音，已暂停以避免字幕持续延迟。请检查网络后继续。");
      return;
    }
    socket.send(Buffer.from(frame));
    speakerAudio?.append(frame);
  });
  window.on("closed", () => {
    stopSocket();
    flushArchive();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    magpieWatcher?.close();
    void abortActivePureRecordings();
    for (const review of recordingReviews.values()) review.controller?.abort();
    workSource?.controller.abort(); workSource?.watcher?.close(); clearTimeout(workSource?.timer); stopSocket(); flushArchive();
  });
  await restoreRecordingReviews();
  if (app.isPackaged)
    await window.loadFile(path.join(here, "../dist/index.html"),
      process.argv.includes("--settings") ? { query: { settings: "1" } } : {});
  else await window.loadURL("http://127.0.0.1:5173/" + (process.argv.includes("--settings") ? "?settings=1" : ""));
});
