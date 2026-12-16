import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AudioLines,
  ArrowDown,
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  Globe2,
  History,
  Fingerprint,
  FolderOpen,
  FileText,
  BookOpen,
  BrainCircuit,
  Layers,
  Mic,
  Palette,
  Pause,
  Play,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  Target,
  Trash2,
  X,
  Volume2,
  AlertCircle,
} from "lucide-react";
import type {
  CustomGlossary,
  DesktopAPI,
  HermesProfileSummary,
  MagpieStatus,
  MeetingBrief,
  MeetingExportResult,
  SessionEvent,
  SessionMode,
  SearchProvider,
  SettingsStatus,
  VerifyCategory,
  VerifyDepth,
  WorkContext,
  WorkAnalysis,
  LocalModelStatus,
  MeetingSummary,
  MeetingSummaryMode,
  WorkIndexStatus,
  TranslationMode,
  RecordingReview,
  PureRecordingEntry,
  SavedSessionSummary,
  LoadedSessionData,
} from "../electron/types";
import { Microphone, microphoneError } from "./audio";
import "./style.css";
import { AnswerEntries, useAnswerThread } from "./answers";
import { isQuestion, turnText, type MeetingTurn } from "./meeting";
import { professionCategories, professionPresets, professionTerms, professionTermCount } from "./professions";
import { applySkin, readSkin, saveSkin, skins, type SkinId } from "./themes";
import { PixelBow, PixelHeart, PixelStar, LabClip, LabStamp, DoodleMascot } from "./cupid-art";
import { RecordingReviewPanel } from "./recording-review";
import { VerifyPanel, type VerifyCardItem } from "./verify";
import { PureRecordingStudio } from "./pure-recording";
import { MeetingBriefModal } from "./meeting-brief-modal";
import { GlossaryModal } from "./glossary-modal";
import { emptyCustomGlossary, findMatchingSlangs } from "../electron/glossary";
declare global {
  interface Window {
    desktop?: DesktopAPI;
  }
}
type Segment = {
  id: string;
  original: string;
  timestamp: number;
  confidence: number;
  sourceLanguage?: string;
  translation?: string;
  error?: string;
  latency?: number;
  targetLanguage?: string;
  speaker?: string;
  asrFixed?: string[];
};
type State = "idle" | "connecting" | "listening" | "paused" | "error";
const aiProviders = [
  { id: "trial", name: "内置免费试用（无需 Key · 开箱即用）", baseUrl: "", model: "upstage/solar-mini-4-5:free" },
  { id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4.1-mini" },
  { id: "anthropic", name: "Anthropic / Claude", baseUrl: "https://api.anthropic.com/v1", model: "claude-sonnet-5" },
  { id: "gemini", name: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash" },
  { id: "qwen", name: "阿里云百炼 / 通义千问 (Qwen)", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus" },
  { id: "moonshot", name: "Moonshot / Kimi", baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k" },
  { id: "zhipu", name: "智谱清言 / GLM", baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash" },
  { id: "doubao", name: "火山方舟 / 豆包", baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "" },
  { id: "minimax", name: "MiniMax", baseUrl: "https://api.minimax.chat/v1", model: "MiniMax-Text-01" },
  { id: "siliconflow", name: "硅基流动 / SiliconFlow", baseUrl: "https://api.siliconflow.cn/v1", model: "" },
  { id: "openrouter", name: "OpenRouter（Solar / 多厂商）", baseUrl: "https://openrouter.ai/api/v1", model: "upstage/solar-mini-4-5:free" },
  { id: "xai", name: "xAI / Grok", baseUrl: "https://api.x.ai/v1", model: "" },
  { id: "upstage", name: "Upstage / Solar", baseUrl: "https://api.upstage.ai/v1", model: "solar-pro2" },
  { id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "" },
  { id: "nanogpt", name: "NanoGPT", baseUrl: "https://api.nano-gpt.com/api/v1", model: "auto-model" },
  { id: "ollama", name: "本地 Ollama / Qwen", baseUrl: "http://127.0.0.1:11434/v1", model: "qwen3.8:27b" },
  { id: "magpie", name: "Magpie 本地网关（统一模型 / 路由组）", baseUrl: "http://127.0.0.1:3425/v1", model: "" },
  { id: "nous", name: "Hermes / Nous (Solar Free)", baseUrl: "https://inference-api.nousresearch.com/v1", model: "upstage/solar-mini-4-5:free" },
  { id: "custom", name: "自定义兼容 API / 本地 Agent 网关", baseUrl: "", model: "" },
] as const;

const VENDOR_PREFERRED_MODELS: Record<string, string[]> = {
  deepseek: ["deepseek-chat", "deepseek-v3"],
  openai: ["gpt-4.1-mini", "gpt-4o-mini", "gpt-4.1", "gpt-4o"],
  anthropic: ["claude-sonnet-4", "claude-3-7-sonnet", "claude-3-5-sonnet", "claude-3-5-haiku"],
  gemini: ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-pro"],
  qwen: ["qwen-plus", "qwen-turbo", "qwen-max"],
  moonshot: ["kimi-k2", "moonshot-v1-8k", "moonshot-v1-32k"],
  zhipu: ["glm-4-flash", "glm-4-plus", "glm-4-air"],
  siliconflow: ["Qwen/Qwen2.5-72B-Instruct", "deepseek-ai/DeepSeek-V3", "Qwen/Qwen2.5-7B-Instruct"],
  openrouter: ["upstage/solar-mini-4-5:free", "google/gemini-2.5-flash", "deepseek/deepseek-chat"],
  xai: ["grok-3-mini", "grok-2-latest", "grok-3"],
  upstage: ["solar-pro2", "solar-mini"],
  groq: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"],
};

function pickRecommendedModel(vendor: string, models: string[], currentModel: string): string {
  if (currentModel && models.includes(currentModel)) return currentModel;
  const preferred = VENDOR_PREFERRED_MODELS[vendor] ?? [];
  for (const hint of preferred) {
    const exact = models.find((m) => m.toLowerCase() === hint.toLowerCase());
    if (exact) return exact;
    const partial = models.find((m) => m.toLowerCase().includes(hint.toLowerCase()));
    if (partial) return partial;
  }
  const chatLike = models.find((m) => !/(embed|whisper|tts|audio|dall-e|imagen|moderation|rerank|babbage|davinci)/i.test(m));
  return chatLike ?? models[0] ?? currentModel;
}

function isLoopbackBaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return ["127.0.0.1", "localhost", "::1", "[::1]"].includes(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}
const labels: Record<State, string> = {
  idle: "准备就绪",
  connecting: "正在连接",
  listening: "正在聆听",
  paused: "已暂停",
  error: "连接异常",
};
const assistantLayoutKey = "translate.assistant-layout";
const defaultAssistantLayout = { dock: "right" as "right" | "top", right: 33, top: 40 };
const assistantLimits = { right: [28, 64], top: [36, 64] };
function clampAssistantSize(dock: "right" | "top", size: number) {
  const [min, max] = assistantLimits[dock];
  return Math.max(min, Math.min(max, Math.round(size)));
}
function readAssistantLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(assistantLayoutKey) ?? "{}");
    return {
      dock: saved.dock === "top" ? "top" as const : "right" as const,
      right: Number.isFinite(saved.right) ? clampAssistantSize("right", saved.right) : defaultAssistantLayout.right,
      top: Number.isFinite(saved.top) ? clampAssistantSize("top", saved.top) : defaultAssistantLayout.top,
    };
  } catch {
    return defaultAssistantLayout;
  }
}
function AssistantDivider({ dock, size, resize }: {
  dock: "top" | "right"; size: number; resize: (size: number) => void;
}) {
  const [min, max] = assistantLimits[dock];
  const top = dock === "top";
  return <div
    className="assistant-divider" role="separator" tabIndex={0} aria-controls="assistant-panel"
    aria-label={top ? "调整 AI 面板高度" : "调整 AI 侧栏宽度"}
    aria-orientation={top ? "horizontal" : "vertical"}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={size} aria-valuetext={`${size}%`}
    title={top ? "上下拖动调整面板高度" : "左右拖动调整侧栏宽度"}
    onPointerDown={(event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.focus();
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={(event) => {
      const handle = event.currentTarget;
      if (!handle.hasPointerCapture(event.pointerId)) return;
      const bounds = handle.parentElement!.getBoundingClientRect();
      const available = top ? bounds.height : bounds.width;
      if (available <= 0) return;
      const distance = top ? event.clientY - bounds.top - handle.offsetHeight / 2
        : bounds.right - event.clientX - handle.offsetWidth / 2;
      resize(100 * distance / available);
    }}
    onDoubleClick={() => resize(defaultAssistantLayout[dock])}
    onKeyDown={(event) => {
      const step = event.shiftKey ? 10 : 3;
      const next = event.key === "Home" ? min : event.key === "End" ? max :
        event.key === (top ? "ArrowDown" : "ArrowLeft") ? size + step :
        event.key === (top ? "ArrowUp" : "ArrowRight") ? size - step : undefined;
      if (next === undefined) return;
      event.preventDefault();
      resize(next);
    }}
  />;
}

function App() {
  const api = window.desktop;
  const isElectron = typeof navigator !== "undefined" && navigator.userAgent.includes("Electron");
  const [skin, setSkin] = useState<SkinId>(readSkin);
  const [showSkins, setShowSkins] = useState(false);
  const skinMenuRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    applySkin(skin);
    saveSkin(skin);
  }, [skin]);
  useEffect(() => {
    if (!showSkins) return;
    const onPointer = (event: MouseEvent) => {
      if (skinMenuRef.current && !skinMenuRef.current.contains(event.target as Node)) setShowSkins(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowSkins(false);
    };
    document.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [showSkins]);
  const [sessionMode, setSessionMode] = useState<SessionMode>("live");
  const [sourceLanguage, setSourceLanguage] = useState<TranslationMode>("bilingual");
  const [state, setState] = useState<State>("idle");
  const [settings, setSettings] = useState<SettingsStatus>();
  const [showSettings, setShowSettings] = useState(new URLSearchParams(window.location.search).has("settings"));
  const [showAISettings, setShowAISettings] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showVoiceprint, setShowVoiceprint] = useState(false);
  const [showWorkContext, setShowWorkContext] = useState(false);
  const [showBriefModal, setShowBriefModal] = useState(false);
  const [showGlossaryModal, setShowGlossaryModal] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [savedSessions, setSavedSessions] = useState<SavedSessionSummary[]>([]);
  const [loadingHistoryId, setLoadingHistoryId] = useState("");
  const workspaceHydrated = useRef(false);
  const assistant = useAnswerThread(api);
  const [showAssistant, setShowAssistant] = useState(false);
  const [showVerify, setShowVerify] = useState(false);
  const [rightTab, setRightTab] = useState<"verify" | "assistant" | "both">("verify");
  const [verifyCards, setVerifyCards] = useState<VerifyCardItem[]>([]);
  const [verifyDepth, setVerifyDepth] = useState<VerifyDepth>("medium");
  const [autoVerifyStatus, setAutoVerifyStatus] = useState<{ state: "idle" | "checking" | "skipped" | "error"; text?: string }>({ state: "idle" });
  const [meetingBrief, setMeetingBrief] = useState<MeetingBrief>({
    topic: "",
    focusPoints: [],
    extractedTerms: [],
    ourEntity: "",
    ourBoundary: "",
    confirmed: false,
    autoVerify: false,
    sourceMode: "open",
    brandName: "",
    brandDomains: [],
    updatedAt: 0,
  });
  const [ourRole, setOurRole] = useState("");
  const [sessionKey, setSessionKey] = useState<string>(() => crypto.randomUUID());
  const sessionStartedAt = useRef<number>(0);
  const [exportedFolderPath, setExportedFolderPath] = useState("");
  const [exportingMeeting, setExportingMeeting] = useState(false);
  const [exportResult, setExportResult] = useState<MeetingExportResult | null>(null);
  const seenAutoVerifyTurn = useRef("");
  const checkedAutoTopics = useRef<string[]>([]);
  const [highlightedTurnId, setHighlightedTurnId] = useState<string>("");
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [assistantLayout, setAssistantLayout] = useState(readAssistantLayout);
  const [askText, setAskText] = useState("");
  const [showRecordings, setShowRecordings] = useState(false);
  const [triggerMode, setTriggerMode] = useState<"manual" | "auto">("manual");
  const [turns, setTurns] = useState<MeetingTurn[]>([]);
  const [meetingSummary, setMeetingSummary] = useState<{ mode: MeetingSummaryMode; result: MeetingSummary; title?: string; transcript?: string }>();
  const [summarizing, setSummarizing] = useState<MeetingSummaryMode>();
  const [pureRecording, setPureRecording] = useState(false);
  const [pureSeconds, setPureSeconds] = useState(0);
  const [pureEntries, setPureEntries] = useState<PureRecordingEntry[]>([]);
  const [pureMinutesProgress, setPureMinutesProgress] = useState<Record<string, { stage: string; message: string }>>({});
  const pureRecordingId = useRef<string | undefined>(undefined);
  const pureRecordingRef = useRef(false);
  const pureChunkQueue = useRef<Promise<void>>(Promise.resolve());
  const pureStartTime = useRef(0);
  const answerButton = useRef<HTMLButtonElement>(null);
  const summaryRequest = useRef<symbol | undefined>(undefined);
  const seenTurn = useRef("");
  const queuedQuestion = useRef<MeetingTurn | undefined>(undefined);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [matchedTurns, setMatchedTurns] = useState<Record<string, string>>({});
  const [speakerError, setSpeakerError] = useState(false);
  const [recordingReviews, setRecordingReviews] = useState<Record<string, RecordingReview>>({});
  const [recordingHistory, setRecordingHistory] = useState<Awaited<ReturnType<DesktopAPI["recordingHistory"]>>>([]);
  const [openReview, setOpenReview] = useState<string>();
  const [interim, setInterim] = useState("");
  const [error, setError] = useState("");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [device, setDevice] = useState("");
  const [level, setLevel] = useState(0);
  const [recordEnabled, setRecordEnabled] = useState(false);
  const [recordings, setRecordings] = useState<{ id: string; sessionId: string; blob: Blob; url: string; name: string; saved: boolean }[]>([]);
  const [savingRecording, setSavingRecording] = useState("");
  const [consent, setConsent] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [autoScroll, setAutoScroll] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);
  const microphone = useRef<Microphone | null>(null);
  const generation = useRef(0);
  const following = useRef(true);
  const scroll = useRef<HTMLDivElement>(null);
  const receiving = useRef(false);
  const busy = state === "connecting" || state === "listening";
  const anyActive = busy || pureRecording;
  const configured = settings?.soniox || settings?.trial;
  const modalOpen = showSettings || showAISettings || showHelp || showVoiceprint || showWorkContext || showBriefModal || showGlossaryModal || showHistory || showRecordings || confirmClear;
  useEffect(() => {
    if (!api) return;
    void api.listSavedSessions?.().then(setSavedSessions).catch(() => {});
    void api.getLastWorkspaceState?.().then((saved) => {
      if (saved) {
        if (saved.sessionMode === "live" || saved.sessionMode === "record-only") {
          setSessionMode(saved.sessionMode);
        }
        if (saved.sourceLanguage) setSourceLanguage(saved.sourceLanguage);
        if (saved.sessionKey) setSessionKey(saved.sessionKey);
        if (saved.startedAt) sessionStartedAt.current = saved.startedAt;
        if (saved.exportedFolderPath) setExportedFolderPath(saved.exportedFolderPath);
        if (saved.utterances?.length) {
          setTurns(saved.utterances.map((u) => ({
            id: u.id,
            original: u.original,
            translation: u.translation,
            timestamp: u.timestamp,
            final: true,
            sourceLanguage: u.sourceLanguage,
            targetLanguage: u.targetLanguage,
            speaker: u.speaker,
            asrFixed: u.asrFixed,
          })));
          const names: Record<string, string> = {};
          for (const u of saved.utterances) {
            if (u.speakerName) names[u.id] = u.speakerName;
          }
          setMatchedTurns(names);
        }
        if (saved.cards?.length) {
          setVerifyCards(saved.cards.map(({ card, followUps }) => ({
            id: card.id,
            turnId: card.turnId,
            timestamp: card.timestamp,
            triggerOriginal: card.triggerOriginal,
            triggerTranslation: card.triggerTranslation,
            pending: false,
            result: card,
            unseen: false,
            followUps: (followUps ?? []).map((f, idx) => ({ id: `${card.id}-fu-${idx}`, ...f })),
          })));
          setShowVerify(true);
        }
        if (saved.summary?.sections?.length) {
          setMeetingSummary({ mode: "final", result: saved.summary });
        }
      }
    }).catch(() => {}).finally(() => {
      workspaceHydrated.current = true;
    });
  }, [api]);
  useEffect(() => {
    if (showHistory) {
      void api?.listSavedSessions?.().then(setSavedSessions).catch(() => {});
    }
  }, [showHistory, api]);
  useEffect(() => {
    if (!api?.saveLastWorkspaceState || !workspaceHydrated.current) return;
    const timer = setTimeout(() => {
      const utterances = turns
        .filter((t) => t.original?.trim())
        .map((t) => ({
          id: t.id,
          original: t.original,
          translation: t.translation,
          timestamp: t.timestamp,
          sourceLanguage: t.sourceLanguage,
          targetLanguage: t.targetLanguage,
          speaker: t.speaker,
          speakerName: matchedTurns[t.id],
          asrFixed: t.asrFixed,
        }));
      const cards = verifyCards
        .filter((c) => c.result)
        .map((c) => ({ card: c.result!, followUps: c.followUps ?? [] }));
      void api.saveLastWorkspaceState?.({
        version: 1,
        sessionKey,
        sessionMode,
        sourceLanguage,
        startedAt: sessionStartedAt.current || utterances[0]?.timestamp,
        exportedFolderPath: exportedFolderPath || undefined,
        utterances,
        cards,
        summary: meetingSummary?.result,
        savedAt: Date.now(),
      }).catch(() => {});
    }, 800);
    return () => clearTimeout(timer);
  }, [api, turns, matchedTurns, verifyCards, meetingSummary, sessionMode, sourceLanguage, sessionKey, exportedFolderPath]);
  useEffect(() => {
    if (showRecordings) void api?.recordingHistory?.().then((history) => {
      setRecordingHistory(history);
      setRecordingReviews((latest) => ({ ...Object.fromEntries(history.map(({ sessionId, review }) => [sessionId, review])), ...latest }));
    }).catch((err) => setError(microphoneError(err)));
  }, [showRecordings]);
  useEffect(() => {
    if (sessionMode === "record-only") {
      void api?.pureRecordingList?.().then(setPureEntries).catch((err) => setError(microphoneError(err)));
    }
  }, [sessionMode, api]);
  useEffect(() => {
    if (!ourRole && (settings?.ourRole || settings?.role)) {
      setOurRole(settings.ourRole || settings.role || "");
    }
  }, [settings?.ourRole, settings?.role]);
  const assistantVisible = showVerify || showAssistant || !!meetingSummary;
  const unseenVerifyCount = verifyCards.filter((card) => card.unseen).length;
  const dockControl = <button className="assistant-dock" onClick={() => setAssistantLayout((layout) =>
    ({ ...layout, dock: layout.dock === "right" ? "top" : "right" }))}>
    {assistantLayout.dock === "right" ? "移到上方" : "移到右侧"}
  </button>;
  const hasTranscript = turns.some((turn) => turn.original) || segments.some((segment) => segment.original) || !!interim;
  function applySettings(value: SettingsStatus) {
    setSettings((previous) => previous && (previous.workIndexRevision ?? 0) > (value.workIndexRevision ?? 0)
      ? { ...value, workSource: previous.workSource, workIndex: previous.workIndex, workIndexRevision: previous.workIndexRevision }
      : value);
    if (value.ourRole !== undefined && value.ourRole.trim()) setOurRole(value.ourRole);
    if (value.verifyDepth) setVerifyDepth(value.verifyDepth);
  }
  useEffect(() => {
    void api?.getMeetingBrief?.().then((loaded) => {
      setMeetingBrief(loaded);
      const roleFromBrief = [loaded.ourEntity, loaded.ourBoundary].filter(Boolean).join(" · ");
      if (roleFromBrief && !ourRole) setOurRole(roleFromBrief);
    }).catch(() => {});
  }, [api]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if ((recordEnabled && busy) || pureRecording || recordings.some((item) => !item.saved)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [recordEnabled, busy, pureRecording, recordings]);
  async function saveRecording(id: string, blob: Blob) {
    if (!api) return;
    setSavingRecording(id);
    try {
      if (await api.saveRecording(await blob.arrayBuffer()))
        setRecordings((items) => items.map((item) => item.id === id ? { ...item, saved: true } : item));
    } catch (error) { setError(microphoneError(error)); }
    finally { setSavingRecording(""); }
  }

  const refreshDevices = async () => {
    try {
      setDevices(
        (await navigator.mediaDevices.enumerateDevices()).filter(
          (d) => d.kind === "audioinput",
        ),
      );
    } catch {
      setError("无法读取麦克风列表，请检查设备权限。");
    }
  };
  useEffect(() => {
    void api
      ?.settings()
      .then(applySettings)
      .catch(() => setError("无法读取服务配置。"));
    void refreshDevices();
    const handler = () => void refreshDevices();
    navigator.mediaDevices?.addEventListener("devicechange", handler);
    const off = api?.onEvent((event: SessionEvent) => {
      if (event.type === "status") {
        setState(event.state);
        if (event.state === "connecting") setSpeakerError(false);
        if (event.message) setError(event.message);
        if (event.state === "error") {
          receiving.current = false;
          generation.current++;
          microphone.current?.stop();
          microphone.current = null;
        }
      } else if (event.type === "work-index") {
        setSettings((previous) => previous && event.revision > (previous.workIndexRevision ?? 0) ? {
          ...previous, workSource: event.folder || undefined, workIndex: event.index, workIndexRevision: event.revision,
        } : previous);
      } else if (event.type === "settings-updated") {
        applySettings(event.settings);
      } else if (event.type === "speaker-match") {
        setMatchedTurns((previous) => ({ ...previous, [event.turnId]: event.name }));
      } else if (event.type === "speaker-error") {
        setSpeakerError(true);
      } else if (event.type === "recording-review") {
        setRecordingReviews((previous) => ({ ...previous, [event.sessionId]: event.review }));
      } else if (event.type === "pure-minutes-progress") {
        setPureMinutesProgress((previous) => ({
          ...previous,
          [event.recordingId]: { stage: event.stage, message: event.message },
        }));
      } else if (event.type === "turn") {
        setTurns((items) => {
          const index = items.findIndex((item) => item.id === event.id);
          if (index < 0) return [...items, event];
          const next = items.slice();
          next[index] = event;
          return next;
        });
      } else if (event.type === "interim") setInterim(event.text);
      else if (event.type === "segment")
        setSegments((items) => items.some((item) => item.id === event.id)
          ? items.map((item) => item.id === event.id ? { ...item, ...event } : item)
          : [...items, { ...event }]);
      else if (event.type === "translation")
        setSegments((items) =>
          items.map((item) =>
            item.id === event.id
              ? {
                  ...item,
                  translation: event.text,
                  error: undefined,
                  latency: event.latency,
                }
              : item,
          ),
        );
      else if (event.type === "translation-error")
        setSegments((items) =>
          items.map((item) =>
            item.id === event.id ? { ...item, error: event.message } : item,
          ),
        );
    });
    return () => {
      off?.();
      microphone.current?.stop();
      navigator.mediaDevices?.removeEventListener("devicechange", handler);
    };
  }, []);
  useEffect(() => {
    try { localStorage.setItem(assistantLayoutKey, JSON.stringify(assistantLayout)); }
    catch { /* The current window still uses the selected layout. */ }
  }, [assistantLayout]);
  useLayoutEffect(() => {
    if (following.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [turns, segments, interim, showAssistant, meetingSummary, assistantLayout]);
  useEffect(() => {
    if (state !== "listening") return;
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [state]);
  useEffect(() => {
    if (!pureRecording) return;
    const timer = setInterval(() => setPureSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [pureRecording]);
  useEffect(() => {
    const offline = () => {
      if (microphone.current && !pureRecordingRef.current) {
        void pause();
        setError(
          "网络已断开，收音已暂停。恢复网络后点击继续；断开期间的语音不会补录。",
        );
      }
    };
    window.addEventListener("offline", offline);
    return () => window.removeEventListener("offline", offline);
  }, []);
  async function startPureRecord() {
    if (!api?.pureRecordingStart || !api?.pureRecordingChunk || !api?.pureRecordingStop) {
      setError("请在桌面应用中使用纯录音模式。");
      return;
    }
    if (!consent) {
      setError("请先确认已告知参会人员正在进行本地录音。");
      return;
    }
    setError("");
    const mic = new Microphone(
      () => {},
      setLevel,
      () => {
        void stopPureRecord();
        setError("麦克风已断开，本次纯录音已自动保存。");
      },
    );
    microphone.current = mic;
    try {
      await mic.prepare(device);
      await refreshDevices();
      const started = await api.pureRecordingStart();
      pureRecordingId.current = started.id;
      pureRecordingRef.current = true;
      pureStartTime.current = Date.now();
      pureChunkQueue.current = Promise.resolve();
      setPureSeconds(0);
      setPureRecording(true);
      mic.startChunkedRecording((blob) => {
        const id = pureRecordingId.current;
        if (!id) return;
        pureChunkQueue.current = pureChunkQueue.current
          .then(() => blob.arrayBuffer())
          .then((buf) => api.pureRecordingChunk?.(id, buf))
          .catch(() => setError("本地录音写入异常，请检查磁盘空间。"));
      });
      await mic.resume();
    } catch (err) {
      mic.stop();
      microphone.current = null;
      pureRecordingRef.current = false;
      pureRecordingId.current = undefined;
      setPureRecording(false);
      setError(microphoneError(err));
    }
  }
  async function stopPureRecord() {
    const id = pureRecordingId.current;
    const elapsed = pureStartTime.current ? (Date.now() - pureStartTime.current) / 1000 : pureSeconds;
    microphone.current?.stop();
    microphone.current = null;
    pureRecordingRef.current = false;
    setPureRecording(false);
    setLevel(0);
    if (!id || !api?.pureRecordingStop) return;
    pureRecordingId.current = undefined;
    try {
      await new Promise((resolve) => setTimeout(resolve, 150));
      await pureChunkQueue.current;
      const saved = await api.pureRecordingStop(id, elapsed);
      setPureEntries((items) => [saved, ...items.filter((item) => item.id !== saved.id)]);
    } catch (err) {
      setError(microphoneError(err));
    }
  }
  async function pause() {
    generation.current++;
    receiving.current = false;
    microphone.current?.stop();
    microphone.current = null;
    setState("paused");
    setInterim("");
    await api?.pause();
  }
  async function start() {
    if (!api) {
      setError("请在桌面应用中使用实时收音。");
      return;
    }
    if (!configured) {
      setShowSettings(true);
      return;
    }
    if (!consent) {
      setError("请先确认已获得对方同意。");
      return;
    }
    const current = ++generation.current;
    setState("connecting");
    setError("");
    const mic = new Microphone(
      (frame) => {
        if (receiving.current) api.audio(frame);
      },
      setLevel,
      () => {
        void pause();
        setError("麦克风已断开，请重新选择设备后继续。");
      },
    );
    microphone.current = mic;
    try {
      const rate = await mic.prepare(device);
      if (current !== generation.current) return;
      await refreshDevices();
      const sessionId = await api.start(rate, consent, sourceLanguage, recordEnabled);
      if (!sessionStartedAt.current) sessionStartedAt.current = Date.now();
      if (current !== generation.current) {
        mic.stop();
        return;
      }
      receiving.current = true;
      if (recordEnabled) {
        const name = new Date().toLocaleString("zh-CN", { hour12: false });
        mic.startRecording((blob) => {
          const id = crypto.randomUUID();
          setRecordings((items) => [...items, { id, sessionId, blob, url: URL.createObjectURL(blob), name, saved: false }]);
          void blob.arrayBuffer().then((data) => api.archiveRecording(data, sessionId)).then(() => {
            setRecordings((items) => items.map((item) => item.id === id ? { ...item, saved: true } : item));
          }).catch(() => setError("录音自动保存失败，请使用「保存录音」手动保存。"));
        });
      }
      await mic.resume();
    } catch (err) {
      mic.stop();
      if (current === generation.current) {
        receiving.current = false;
        await api.pause();
        setState("error");
        setError(microphoneError(err));
      }
    }
  }
  function transcriptLines() {
    if (turns.some((turn) => turn.original)) return turns.filter((turn) => turn.original).map(turnText);
    return segments.filter((segment) => segment.original).map((segment) =>
      turnText({ ...segment, final: true }) + (segment.translation ? `\n译文：${segment.translation}` : "")
    ).concat(interim ? [`[未定稿] ${interim}`] : []);
  }
  function answerConversation(turn?: MeetingTurn, typed?: string) {
    if (!api || assistant.pending || (!hasTranscript && !typed)) return;
    const latestTurn = turn ?? turns.filter((item) => item.original).at(-1);
    const latest = typed || latestTurn?.original || interim || segments.at(-1)?.original || "";
    const turnIndex = turn ? turns.findIndex((item) => item.id === turn.id) : -1;
    const lines = turnIndex >= 0 ? turns.slice(Math.max(0, turnIndex - 29), turnIndex + 1).map(turnText) : transcriptLines().slice(-30);
    const verifiedNotes = verifyCards
      .filter((c) => c.result)
      .slice(-4)
      .map((c) => `[已查证·${c.result!.status}] ${c.triggerOriginal.slice(0, 60)} => ${c.result!.conclusionZh}`)
      .join("\n");
    const transcript = [
      verifiedNotes ? `【本场已查证结论】\n${verifiedNotes}` : "",
      lines.join("\n"),
    ].filter(Boolean).join("\n\n").slice(-14_000);
    const translation = latestTurn?.translation ?? segments.at(-1)?.translation;
    setShowAssistant(true);
    setRightTab("assistant");
    if (typed) setAskText("");
    void assistant.ask(latest, (id, history) => api.askConversation(transcript, latest, translation?.slice(-240), id, history));
  }
  async function runVerifyRequest(
    cardId: string,
    segment: Segment,
    extra: {
      depth?: VerifyDepth;
      autoTriggered?: boolean;
      preplannedCategory?: VerifyCategory;
      preplannedQueries?: string[];
      /** 品牌会里点「扩大到全网」时为 true，这一次不限定来源。 */
      widenToWeb?: boolean;
    } = {},
  ) {
    if (!api?.verifyUtterance) {
      setVerifyCards((items) => items.map((item) => item.id === cardId
        ? { ...item, pending: false, error: "当前环境不支持查证服务。" } : item));
      return;
    }
    const idx = captions.findIndex((item) => item.id === segment.id);
    const contextLines = idx >= 0
      ? captions.slice(Math.max(0, idx - 3), idx + 1).map((item) => `${item.original}${item.translation ? ` (${item.translation})` : ""}`).join("\n")
      : "";
    const speakerLabel = segment.speaker
      ? (matchedTurns[segment.id] ?? "身份未确认")
      : "身份未确认";
    const chosenDepth = extra.depth ?? verifyDepth;
    checkedAutoTopics.current.push(segment.original.slice(0, 80));
    try {
      const result = await api.verifyUtterance({
        turnId: segment.id,
        timestamp: segment.timestamp,
        original: segment.original,
        translation: segment.translation,
        recentContext: contextLines,
        ourRole: ourRole.trim() || settings?.ourRole || settings?.role || "",
        depth: chosenDepth,
        speakerStatus: speakerLabel,
        autoTriggered: extra.autoTriggered,
        preplannedCategory: extra.preplannedCategory,
        preplannedQueries: extra.preplannedQueries,
        meetingBrief: meetingBrief.confirmed || meetingBrief.topic
          ? {
              topic: meetingBrief.topic,
              focusPoints: meetingBrief.focusPoints,
              ourEntity: meetingBrief.ourEntity,
              ourBoundary: meetingBrief.ourBoundary,
            }
          : undefined,
        sourceScope: meetingBrief.sourceMode === "brand" && !extra.widenToWeb
          ? { mode: "brand", brandName: meetingBrief.brandName, brandDomains: meetingBrief.brandDomains }
          : undefined,
      });
      setVerifyCards((items) => items.map((item) => item.id === cardId
        ? { ...item, pending: false, error: undefined, result, unseen: true }
        : item));
    } catch (err) {
      setVerifyCards((items) => items.map((item) => item.id === cardId
        ? { ...item, pending: false, error: microphoneError(err) }
        : item));
    }
  }
  function verifySegment(
    segment: Segment,
    extra: {
      autoTriggered?: boolean;
      preplannedCategory?: VerifyCategory;
      preplannedQueries?: string[];
      widenToWeb?: boolean;
    } = {},
  ) {
    if (!api || !segment.original.trim()) return;
    const cardId = crypto.randomUUID();
    const shouldMarkUnseen = extra.autoTriggered === true || verifyCards.length > 0 || !showVerify || (rightTab !== "verify" && rightTab !== "both");
    const placeholder: VerifyCardItem = {
      id: cardId,
      turnId: segment.id,
      timestamp: segment.timestamp,
      triggerOriginal: segment.original,
      triggerTranslation: segment.translation,
      depth: verifyDepth,
      autoTriggered: extra.autoTriggered,
      speakerStatus: segment.speaker ? (matchedTurns[segment.id] ?? "身份未确认") : "身份未确认",
      pending: true,
      followUps: [],
      unseen: shouldMarkUnseen,
    };
    setVerifyCards((items) => [...items, placeholder]);
    if (!showVerify && !extra.autoTriggered) {
      setShowVerify(true);
      setRightTab("verify");
    }
    void runVerifyRequest(cardId, segment, { ...extra, depth: verifyDepth });
  }
  function retryVerifyCard(card: VerifyCardItem) {
    setVerifyCards((items) => items.map((item) => item.id === card.id
      ? { ...item, pending: true, error: undefined, depth: verifyDepth } : item));
    void runVerifyRequest(
      card.id,
      {
        id: card.turnId,
        original: card.triggerOriginal,
        translation: card.triggerTranslation,
        timestamp: card.timestamp,
        confidence: 1,
      },
      { depth: verifyDepth, autoTriggered: card.autoTriggered },
    );
  }
  function widenVerifyCard(card: VerifyCardItem) {
    verifySegment(
      {
        id: card.turnId,
        original: card.triggerOriginal,
        translation: card.triggerTranslation,
        timestamp: card.timestamp,
        confidence: 1,
      },
      { widenToWeb: true },
    );
  }
  async function followUpCard(cardId: string, question: string, forceSearch: boolean) {
    if (!api?.followUpVerification) return;
    const target = verifyCards.find((item) => item.id === cardId);
    if (!target?.result) return;
    const followId = crypto.randomUUID();
    setVerifyCards((items) => items.map((item) => item.id === cardId
      ? { ...item, followUps: [...item.followUps, { id: followId, question, pending: true }] }
      : item));
    try {
      const response = await api.followUpVerification({
        card: target.result,
        question,
        ourRole: ourRole.trim() || settings?.ourRole || settings?.role || "",
        history: target.followUps
          .filter((f) => !f.pending && !f.error && f.answerZh)
          .map((f) => ({ question: f.question, answerZh: f.answerZh, answerKo: f.answerKo })),
        forceSearch,
      });
      setVerifyCards((items) => items.map((item) => {
        if (item.id !== cardId || !item.result) return item;
        const existingUrls = new Set(item.result.sources.map((s) => s.url));
        const mergedSources = [
          ...item.result.sources,
          ...response.addedSources.filter((s) => !existingUrls.has(s.url)),
        ];
        return {
          ...item,
          result: {
            ...item.result,
            sources: mergedSources,
          },
          followUps: item.followUps.map((f) => f.id === followId
            ? {
                ...f,
                pending: false,
                answerZh: response.answerZh,
                answerKo: response.answerKo,
                searchedAgain: response.searchedAgain,
                addedCount: response.addedSources.length,
              }
            : f),
        };
      }));
    } catch (err) {
      setVerifyCards((items) => items.map((item) => item.id === cardId
        ? {
            ...item,
            followUps: item.followUps.map((f) => f.id === followId
              ? { ...f, pending: false, error: microphoneError(err) } : f),
          }
        : item));
    }
  }
  function jumpToTurn(turnId: string) {
    if (sessionMode !== "live") setSessionMode("live");
    following.current = false;
    setAutoScroll(false);
    setHighlightedTurnId(turnId);
    clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlightedTurnId(""), 2400);
    requestAnimationFrame(() => {
      const row = scroll.current?.querySelector(`[data-turn-id="${CSS.escape(turnId)}"]`);
      if (row instanceof HTMLElement) {
        row.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
  }
  function closeAssistant() {
    queuedQuestion.current = undefined;
    setTriggerMode("manual");
    assistant.stop();
    setShowAssistant(false);
    if (showVerify) setRightTab("verify");
  }
  async function requestMeetingSummary(mode: MeetingSummaryMode) {
    if (!api || summaryRequest.current || !hasTranscript) return;
    const request = Symbol();
    summaryRequest.current = request;
    const transcript = transcriptLines().join("\n");
    setSummarizing(mode);
    setError("");
    try {
      const result = await api.summarizeMeeting(transcript, mode);
      if (summaryRequest.current === request) setMeetingSummary({ mode, result });
    } catch (err) {
      if (summaryRequest.current === request) setError(microphoneError(err));
    } finally {
      if (summaryRequest.current === request) {
        summaryRequest.current = undefined;
        setSummarizing(undefined);
      }
    }
  }
  useEffect(() => {
    const previous = seenTurn.current ? turns.findIndex((turn) => turn.id === seenTurn.current) : -1;
    const finalized = turns.slice(previous + 1).filter((turn) => turn.final);
    if (finalized.length) seenTurn.current = finalized.at(-1)!.id;
    if (triggerMode !== "auto" || state !== "listening" || modalOpen) {
      queuedQuestion.current = undefined;
      return;
    }
    const question = finalized.filter((turn) => isQuestion(turn.original)).at(-1);
    if (question) queuedQuestion.current = question;
    if (!assistant.pending && queuedQuestion.current) {
      const next = queuedQuestion.current;
      queuedQuestion.current = undefined;
      void answerConversation(next);
    }
  }, [turns, triggerMode, state, assistant.pending, modalOpen]);
  useEffect(() => {
    const prevIdx = seenAutoVerifyTurn.current
      ? turns.findIndex((t) => t.id === seenAutoVerifyTurn.current)
      : -1;
    const newlyFinalized = turns.slice(prevIdx + 1).filter((t) => t.final && t.original.trim());
    if (!newlyFinalized.length) return;
    seenAutoVerifyTurn.current = newlyFinalized.at(-1)!.id;
    if (
      !api?.gateAutoVerify ||
      sessionMode !== "live" ||
      !meetingBrief.autoVerify
    ) {
      return;
    }
    // Evaluate in background without blocking captions
    for (const candidate of newlyFinalized.slice(-2)) {
      if (verifyCards.some((c) => c.turnId === candidate.id)) continue;
      const idx = turns.findIndex((t) => t.id === candidate.id);
      const recentContext = idx > 0
        ? turns.slice(Math.max(0, idx - 2), idx).map((t) => t.original).join("\n")
        : "";
      const speakerLabel = candidate.speaker ? (matchedTurns[candidate.id] ?? "身份未确认") : "身份未确认";
      setAutoVerifyStatus({ state: "checking", text: "正在评估最新发言是否需要查证…" });
      void api.gateAutoVerify({
        turnId: candidate.id,
        original: candidate.original,
        translation: candidate.translation,
        recentContext,
        speakerStatus: speakerLabel,
        brief: {
          topic: meetingBrief.topic,
          focusPoints: meetingBrief.focusPoints,
          ourEntity: meetingBrief.ourEntity,
          ourBoundary: meetingBrief.ourBoundary,
        },
        checkedTopics: [...checkedAutoTopics.current],
      }).then((gate) => {
        if (!gate.shouldVerify) {
          setAutoVerifyStatus({ state: "skipped", text: `最近一句跳过：${gate.reason || "无需联网核实"}` });
          return;
        }
        setAutoVerifyStatus({ state: "idle" });
        if (gate.topicKey) checkedAutoTopics.current.push(gate.topicKey);
        verifySegment(
          { ...candidate, confidence: 1 },
          {
            autoTriggered: true,
            preplannedCategory: gate.category,
            preplannedQueries: gate.queries,
          },
        );
      }).catch((err) => {
        setAutoVerifyStatus({ state: "error", text: `自动查证异常：${microphoneError(err)}` });
      });
    }
  }, [turns, sessionMode, meetingBrief, api]);

  useEffect(() => {
    if (modalOpen) return;
    const shortcut = (event: KeyboardEvent) => {
      if (event.key === "Escape" && showAssistant) { closeAssistant(); return; }
      if (event.key !== "Enter" || (!event.metaKey && !event.ctrlKey) || event.altKey || event.shiftKey || event.repeat) return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable]")) return;
      if (answerButton.current?.disabled) return;
      event.preventDefault();
      answerButton.current?.click();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [modalOpen, showAssistant]);
  async function exportCurrentMeeting() {
    if (!api?.exportMeetingSession || exportingMeeting) return;
    setExportingMeeting(true);
    setError("");
    try {
      const completedCards = verifyCards
        .filter((item) => item.result)
        .map((item) => ({
          card: item.result!,
          followUps: item.followUps
            .filter((f) => !f.pending && !f.error && (f.answerZh || f.answerKo))
            .map(({ question, answerZh, answerKo }) => ({ question, answerZh, answerKo })),
        }));
      const res = await api.exportMeetingSession({
        sessionKey,
        existingFolderPath: exportedFolderPath || undefined,
        startedAt: sessionStartedAt.current || captions[0]?.timestamp || Date.now(),
        brief: meetingBrief,
        ourRole: ourRole.trim() || settings?.ourRole || settings?.role || "",
        verifyDepth,
        utterances: captions.map((seg) => ({
          turnId: seg.id,
          timestamp: seg.timestamp,
          original: seg.original,
          translation: seg.translation,
          sourceLanguage: seg.sourceLanguage,
          targetLanguage: seg.targetLanguage,
          speaker: seg.speaker,
          speakerName: matchedTurns[seg.id],
          asrFixed: seg.asrFixed,
        })),
        cards: completedCards,
        summary: meetingSummary?.result,
        recordingSessionIds: recordings.map((r) => r.sessionId),
      });
      setExportedFolderPath(res.folderPath);
      setExportResult(res);
    } catch (err) {
      setError(microphoneError(err));
    } finally {
      setExportingMeeting(false);
    }
  }
  function applyLoadedSession(loaded: LoadedSessionData) {
    setSessionMode("live");
    setSegments([]);
    setTurns(loaded.utterances.map((u) => ({
      id: u.id,
      original: u.original,
      translation: u.translation,
      timestamp: u.timestamp,
      final: true,
      sourceLanguage: u.sourceLanguage,
      targetLanguage: u.targetLanguage,
      speaker: u.speaker,
      asrFixed: u.asrFixed,
    })));
    const names: Record<string, string> = {};
    for (const u of loaded.utterances) {
      if (u.speakerName) names[u.id] = u.speakerName;
    }
    setMatchedTurns(names);
    setVerifyCards(loaded.cards.map(({ card, followUps }) => ({
      id: card.id,
      turnId: card.turnId,
      timestamp: card.timestamp,
      triggerOriginal: card.triggerOriginal,
      triggerTranslation: card.triggerTranslation,
      pending: false,
      result: card,
      unseen: false,
      followUps: (followUps ?? []).map((f, idx) => ({ id: `${card.id}-fu-${idx}`, ...f })),
    })));
    if (loaded.summary?.sections?.length) {
      setMeetingSummary({ mode: "final", result: loaded.summary, title: loaded.title });
    } else {
      setMeetingSummary(undefined);
    }
    if (loaded.cards.length) {
      setShowVerify(true);
      setRightTab(showAssistant ? "both" : "verify");
    } else {
      setShowVerify(true);
      setRightTab("both");
      setShowAssistant(true);
    }
    sessionStartedAt.current = loaded.startedAt || Date.now();
    setExportedFolderPath(loaded.kind === "meeting-folder" ? (loaded.folderPath ?? "") : "");
    setSessionKey(crypto.randomUUID());
    setShowHistory(false);
    setError("");
  }
  async function loadHistorySession(item: SavedSessionSummary) {
    if (!api?.loadSavedSession || loadingHistoryId) return;
    if (item.kind === "pure-recording" && item.utteranceCount === 0) {
      setShowHistory(false);
      setSessionMode("record-only");
      return;
    }
    setLoadingHistoryId(item.id);
    setError("");
    try {
      const loaded = await api.loadSavedSession(item.id);
      applyLoadedSession(loaded);
    } catch (err) {
      setError(microphoneError(err));
    } finally {
      setLoadingHistoryId("");
    }
  }
  async function openPureRecordingInWorkspace(entry: PureRecordingEntry) {
    if (!api?.loadSavedSession) return;
    const folderName = entry.folderPath.split(/[\\/]/).pop();
    if (!folderName) return;
    try {
      const loaded = await api.loadSavedSession(`pure:${folderName}`);
      applyLoadedSession(loaded);
    } catch (err) {
      setError(microphoneError(err));
    }
  }
  async function clear() {
    summaryRequest.current = undefined;
    assistant.clear();
    setShowAssistant(false);
    setShowVerify(false);
    setVerifyCards([]);
    setHighlightedTurnId("");
    setExportedFolderPath("");
    setExportResult(null);
    sessionStartedAt.current = 0;
    setSessionKey(crypto.randomUUID());
    queuedQuestion.current = undefined;
    seenTurn.current = "";
    seenAutoVerifyTurn.current = "";
    checkedAutoTopics.current = [];
    setSummarizing(undefined);
    setMeetingSummary(undefined);
    await pause();
    await api?.clear();
    setSegments([]);
    setTurns([]);
    setMatchedTurns({});
    setSpeakerError(false);
    seenTurn.current = "";
    setSeconds(0);
    setError("");
    following.current = true;
    setAutoScroll(true);
    setConfirmClear(false);
  }
  const captions: Segment[] = turns.length ? turns.filter((turn) => turn.original || turn.translation)
    .map((turn) => ({ ...turn, confidence: 1 })) : segments;
  return (
    <div className={`app${isElectron ? " is-electron" : ""}`}>
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand-mark">
            {skin === "cupid" ? (
              <PixelBow className="cupid-brand-bow" />
            ) : skin === "zine-doodle" ? (
              <DoodleMascot className="doodle-brand-icon" size={26} />
            ) : (
              <span className="brand-glyph" aria-hidden="true">
                <AudioLines size={15} strokeWidth={2.2} />
              </span>
            )}
            <span className="brand-name">听译</span>
            <h1 className="sr-only">现场翻译</h1>
          </div>
          <span className="topbar-sep" aria-hidden="true" />
          <div className="mode-switch" role="group" aria-label="工作模式">
            <button
              type="button"
              className={sessionMode === "live" ? "active" : ""}
              disabled={anyActive}
              onClick={() => setSessionMode("live")}
            >
              实时听译
            </button>
            <button
              type="button"
              className={sessionMode === "record-only" ? "active" : ""}
              disabled={anyActive}
              onClick={() => setSessionMode("record-only")}
            >
              仅录音
            </button>
          </div>
          {sessionMode === "live" && (
            <div className="language-direction">
              <label className="sr-only" htmlFor="direction">翻译方向</label>
              <select id="direction" value={sourceLanguage}
                onChange={async (event) => {
                  const next = event.target.value as TranslationMode;
                  await pause();
                  setSourceLanguage(next);
                }}>
                <option value="bilingual">中韩双向 · 中⇄韩</option>
                <option value="transcribe">仅转写（同语会议 · 含取证/AI建议）</option>
                <option value="zh">任意语 → 中文</option>
                <option value="ko">任意语 → 한국어</option>
                <option value="en">任意语 → English</option>
                <option value="ja">任意语 → 日本語</option>
              </select>
              <ChevronDown className="select-chevron" size={13} aria-hidden="true" />
            </div>
          )}
          <div className={`status-pill ${sessionMode === "record-only" ? (pureRecording ? "listening" : "idle") : state}`}>
            <span className="status-dot" />
            <span>
              {sessionMode === "record-only"
                ? (pureRecording ? "本地录音中" : "仅录音待命")
                : labels[state]}
            </span>
          </div>
          <span className="timer" aria-label="本次计时">
            {String(Math.floor((sessionMode === "record-only" ? pureSeconds : seconds) / 60)).padStart(2, "0")}:
            {String((sessionMode === "record-only" ? pureSeconds : seconds) % 60).padStart(2, "0")}
          </span>
        </div>
        <nav className="topbar-nav" aria-label="工具与设置">
          <button className="nav-chip" onClick={() => setShowHistory(true)} title="查看并载入历史会议与录音记录">
            <History size={14} />
            <span>历史</span>
            {savedSessions.length > 0 && <span className="chip-meta">{savedSessions.length}</span>}
          </button>
          <button className={`nav-chip${meetingBrief.confirmed ? " has-active" : ""}`} onClick={() => setShowBriefModal(true)}>
            <Target size={14} />
            <span>会前简报</span>
            {meetingBrief.confirmed && <span className="chip-dot ok" title="简报已确认" />}
            {meetingBrief.confirmed && meetingBrief.autoVerify && <span className="chip-meta mint">自动</span>}
          </button>
          <button className="nav-chip" onClick={() => setShowGlossaryModal(true)}>
            <BookOpen size={14} />
            <span>词库</span>
            {((settings?.customGlossary?.asrFixes.length ?? 0) + (settings?.customGlossary?.translations.length ?? 0) + (settings?.customGlossary?.slangs.length ?? 0)) > 0 && (
              <span className="chip-meta">
                {(settings?.customGlossary?.asrFixes.length ?? 0) + (settings?.customGlossary?.translations.length ?? 0) + (settings?.customGlossary?.slangs.length ?? 0)}
              </span>
            )}
          </button>
          <button className="nav-chip" onClick={() => setShowWorkContext(true)}>
            <FolderOpen size={14} />
            <span>工作文件</span>
            {settings?.workIndex?.state === "indexing" && <span className="chip-dot warn" title="建索引中" />}
            {settings?.workIndex?.state === "error" && <span className="chip-dot error" title="索引异常" />}
            {settings?.workSource && settings?.workIndex?.state !== "indexing" && settings?.workIndex?.state !== "error" && (
              <span className="chip-dot ok" title="索引可用" />
            )}
          </button>
          <button className="nav-chip" aria-label="我的声纹" title="我的声纹" onClick={() => setShowVoiceprint(true)}>
            <Fingerprint size={14} />
            <span className="nav-label-compact">声纹</span>
            {settings?.voiceprint && <span className="chip-dot ok" title="已录入" />}
          </button>
          <button className="nav-chip" onClick={() => setShowAISettings(true)}>
            <BrainCircuit size={14} />
            <span>AI 模型</span>
            <span className="chip-meta">
              {settings?.aiProvider === "trial"
                ? "试用"
                : settings?.aiProvider === "ollama"
                  ? "Qwen"
                  : settings?.aiBaseUrl?.includes("127.0.0.1:3425")
                    ? "Magpie"
                    : "API"}
            </span>
          </button>
          <button
            className="nav-chip"
            aria-label="打开设置"
            title="服务设置"
            onClick={() => setShowSettings(true)}
          >
            <Settings2 size={14} />
            <span>设置</span>
          </button>
          <div className="skin-picker" ref={skinMenuRef}>
            <button
              className={`nav-chip${showSkins ? " active" : ""}`}
              aria-label="切换皮肤"
              aria-expanded={showSkins}
              aria-haspopup="menu"
              title="切换界面皮肤"
              onClick={() => setShowSkins((open) => !open)}
            >
              <Palette size={14} />
              <span>皮肤</span>
            </button>
            {showSkins && (
              <div className="skin-menu" role="menu" aria-label="选择皮肤">
                <div className="skin-menu-head">SKIN // 皮肤</div>
                {skins.map((item) => (
                  <button
                    key={item.id}
                    role="menuitemradio"
                    aria-checked={skin === item.id}
                    className={`skin-option${skin === item.id ? " selected" : ""}`}
                    onClick={() => {
                      setSkin(item.id);
                      setShowSkins(false);
                    }}
                  >
                    <span className="skin-swatches" aria-hidden="true">
                      {item.swatch.map((color, idx) => (
                        <i key={idx} style={{ background: color }} />
                      ))}
                    </span>
                    <span className="skin-meta">
                      <strong>{item.name}</strong>
                      <span>{item.subtitle}</span>
                    </span>
                    {skin === item.id && <Check size={13} />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            className="icon-button"
            aria-label="使用说明"
            title="使用说明"
            onClick={() => setShowHelp(true)}
          >
            <CircleHelp size={15} />
          </button>
        </nav>
      </header>
      <main className="workspace">
        {!api && (
          <div className="notice">
            <AlertCircle size={15} />
            <span>当前为浏览器界面预览。实时翻译请运行桌面应用。</span>
          </div>
        )}
        {error && (
          <div className="notice error" role="alert">
            <AlertCircle size={15} />
            <span>{error}</span>
            <button aria-label="关闭提示" onClick={() => setError("")}>
              <X size={15} />
            </button>
          </div>
        )}
        {exportResult && (
          <div className="notice export-notice" role="status">
            <ShieldCheck size={15} />
            <span>
              本场已导出至独立会议文件夹（{exportResult.utteranceCount} 条对话 · {exportResult.cardCount} 张查证卡 · {exportResult.sourceCount} 条来源已建立双向对应）
            </span>
            <div className="export-notice-actions">
              <button
                type="button"
                className="tool-btn"
                onClick={() => void api?.openFolderPath?.(exportResult.folderPath)}
              >
                <FolderOpen size={13} />
                <span>打开文件夹</span>
              </button>
              <button
                type="button"
                className="tool-btn"
                onClick={() => void clear()}
                title="清空本场字幕与查证卡，开启互不干扰的下一场会议"
              >
                <span>开启下一场</span>
              </button>
              <button aria-label="关闭导出提示" onClick={() => setExportResult(null)}>
                <X size={15} />
              </button>
            </div>
          </div>
        )}
        <div className={`reading-area${assistantVisible ? ` assistant-${assistantLayout.dock}` : ""}`}
          style={{ "--assistant-size": `${assistantLayout[assistantLayout.dock]}%` } as React.CSSProperties}>
          <div className="transcript-card">
            {skin === "cupid" && (
              <>
                <PixelHeart className="cupid-corner cupid-tl" size={11} />
                <PixelHeart className="cupid-corner cupid-tr" size={11} />
                <PixelHeart className="cupid-corner cupid-bl" size={11} />
                <PixelHeart className="cupid-corner cupid-br" size={11} />
              </>
            )}
            {skin === "lab-log" && <LabClip className="lab-clip-ornament" />}
            <div className="column-head">
              <div className="column-title">
                <span className={`column-dot ${(sessionMode === "record-only" ? pureRecording : state === "listening") ? "live" : ""}`} />
                <strong>{sessionMode === "record-only" ? "仅录音" : "字幕"}</strong>
                <span className="column-sub">
                  {sessionMode === "record-only"
                    ? "本地录音 · 随时使用查证、AI 建议与纪要"
                    : sourceLanguage === "bilingual"
                      ? "中韩自动互译"
                      : sourceLanguage === "transcribe"
                        ? "同语实时转写 · 支持取证与 AI 建议"
                        : `自动识别语言 · 翻译为${({ zh: "中文", ko: "韩语", en: "英语", ja: "日语" } as const)[sourceLanguage]}`}
                </span>
              </div>
              <div className="session-tools">
                <div className="compact-select">
                  <select aria-label="回答触发方式" value={triggerMode}
                    onChange={(event) => setTriggerMode(event.target.value as "manual" | "auto")}>
                    <option value="manual">手动触发</option>
                    <option value="auto">自动检测</option>
                  </select>
                  <ChevronDown className="select-chevron" size={12} aria-hidden="true" />
                </div>
                <button ref={answerButton} className="ai-assist-button" disabled={!api || assistant.pending || !hasTranscript}
                  aria-keyshortcuts="Meta+Enter Control+Enter" title="根据最近发言生成回答建议（⌘ / Ctrl + Enter）"
                  onClick={() => void answerConversation()}>
                  <BrainCircuit size={14} />
                  <span>帮我回答</span>
                </button>
                <button className={`tool-btn${showVerify ? " active" : ""}`} aria-expanded={showVerify} disabled={!api} onClick={() => {
                  if (showVerify && (rightTab === "verify" || rightTab === "both")) {
                    setShowVerify(false);
                    if (showAssistant) setRightTab("assistant");
                  } else {
                    setShowVerify(true);
                    setRightTab(showAssistant ? "both" : "verify");
                  }
                }}>
                  <Search size={13} />
                  <span>查证栏</span>
                  {verifyCards.length > 0 && (
                    <span className={`tool-badge${unseenVerifyCount > 0 ? " unseen" : ""}`}>
                      {unseenVerifyCount > 0 ? `+${unseenVerifyCount}` : verifyCards.length}
                    </span>
                  )}
                </button>
                <button className={`tool-btn${showAssistant ? " active" : ""}`} aria-expanded={showAssistant} disabled={!api} onClick={() => {
                  if (showAssistant && (!showVerify || rightTab === "assistant" || rightTab === "both")) closeAssistant();
                  else {
                    setShowAssistant(true);
                    setRightTab(showVerify ? "both" : "assistant");
                    void api?.warmAnswer?.().catch(() => {});
                  }
                }}>AI 建议</button>
                <span className="divider" aria-hidden="true" />
                <button className="tool-btn" disabled={!api || !hasTranscript || !!summarizing} onClick={() => void requestMeetingSummary("live")}>
                  {summarizing === "live" ? "正在总结…" : "总结到目前为止"}
                </button>
                <button className="tool-btn" disabled={!api || !hasTranscript || busy || !!summarizing} onClick={() => void requestMeetingSummary("final")}>
                  {summarizing === "final" ? "正在生成…" : "生成会后纪要"}
                </button>
                <button
                  className="tool-btn"
                  disabled={!api?.exportMeetingSession || (!hasTranscript && !verifyCards.length) || exportingMeeting}
                  title="将本场完整双语对话、纪要和查证卡导出到独立会议文件夹，保留原句↔卡片↔来源对应"
                  onClick={() => void exportCurrentMeeting()}
                >
                  <FolderOpen size={13} />
                  <span>{exportingMeeting ? "正在导出…" : exportedFolderPath ? "更新本场导出" : "导出本场"}</span>
                </button>
                <span className="divider" aria-hidden="true" />
                <button
                  className="tool-btn ghost-danger"
                  disabled={!hasTranscript}
                  onClick={() => setConfirmClear(true)}
                >
                  <Trash2 size={13} />
                  <span>清除字幕</span>
                </button>
              </div>
            </div>
            {sessionMode === "record-only" ? (
              <PureRecordingStudio
                api={api}
                recording={pureRecording}
                seconds={pureSeconds}
                level={level}
                entries={pureEntries}
                progressById={pureMinutesProgress}
                onEntriesChange={setPureEntries}
                onViewSummary={(result, title, transcript) => setMeetingSummary({ mode: "final", result, title, transcript })}
                onOpenInWorkspace={(entry) => void openPureRecordingInWorkspace(entry)}
              />
            ) : (
            <>
            <div
              className="transcript-scroll" ref={scroll} tabIndex={0} aria-label="字幕时间线"
              onWheel={(event) => {
                if (event.deltaY < 0) { following.current = false; setAutoScroll(false); }
              }}
              onScroll={(event) => {
                const node = event.currentTarget;
                const atBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 20;
                following.current = atBottom;
                setAutoScroll(atBottom);
              }}
            >
              {!captions.length && !interim ? (
                <div className="empty-state">
                  <div className="empty-badge" aria-hidden="true">
                    {skin === "cupid" ? (
                      <PixelStar size={22} />
                    ) : skin === "lab-log" ? (
                      <LabStamp />
                    ) : skin === "zine-doodle" ? (
                      <DoodleMascot size={36} />
                    ) : (
                      <AudioLines size={22} strokeWidth={1.75} />
                    )}
                  </div>
                  <h2>
                    {configured ? "准备好，开始一段对话" : "从听见，到听懂"}
                  </h2>
                  <p>
                    {configured
                      ? `点击下方「开始翻译」，${sourceLanguage === "bilingual" ? "中韩语会自动互译" : "系统会自动识别输入语言，并翻译为固定目标语言"}。${settings?.soniox ? "" : " 当前使用 6 小时免费试用。"}`
                      : "连接语音与翻译服务，开启你的实时韩中翻译。"}
                  </p>
                  <div className="empty-features">
                    <span><Mic size={13} />实时收音</span>
                    <span><Globe2 size={13} />双语字幕</span>
                    <span><ShieldCheck size={13} />可选本地录音</span>
                  </div>
                  {!configured && (
                    <button
                      className="setup-button"
                      onClick={() => setShowSettings(true)}
                    >
                      配置翻译服务
                      <ArrowRight size={14} />
                    </button>
                  )}
                </div>
              ) : (
                <div className="transcript-list">
                  {captions.map((segment) => {
                    const linkedCard = verifyCards.find((card) => card.turnId === segment.id);
                    const matchedSlangs = findMatchingSlangs(
                      `${segment.original}\n${segment.translation ?? ""}`,
                      settings?.customGlossary?.slangs ?? [],
                    );
                    const speakerName = matchedTurns[segment.id];
                    return (
                    <div
                      className={`transcript-row${highlightedTurnId === segment.id ? " is-highlighted" : ""}${segment.sourceLanguage ? ` src-${segment.sourceLanguage}` : ""}`}
                      key={segment.id}
                      data-turn-id={segment.id}
                    >
                      <div className="original">
                        <div className="segment-meta">
                          <span className={`lang-tag${segment.sourceLanguage ? ` lang-${segment.sourceLanguage}` : ""}`}>
                            {segment.sourceLanguage === "zh" ? "中文原文" : segment.sourceLanguage === "ko" ? "韩语原文" : "原文"}
                          </span>
                          {segment.speaker && <span className={`lang-tag ${speakerName ? "speaker-confirmed" : "speaker-unconfirmed"}`}>
                            { `说话人 ${segment.speaker} · ${speakerName ?? "身份未确认"}` }
                          </span>}
                          {segment.asrFixed && segment.asrFixed.length > 0 && (
                            <span className="asr-fixed-pill" title="已按自定义词库自动纠正误听专名">
                              已纠偏：{segment.asrFixed.join("、")}
                            </span>
                          )}
                          <time>
                            {new Date(segment.timestamp).toLocaleTimeString(
                              "zh-CN",
                              { hour12: false },
                            )}
                          </time>
                          {segment.confidence < 0.8 && (
                            <span className="uncertain">识别待确认</span>
                          )}
                          {api && segment.original.trim() && (
                            <button
                              type="button"
                              className={`verify-trigger-btn${linkedCard ? " has-card" : ""}`}
                              title="查证这句话涉及的政策、价格或知识"
                              onClick={() => verifySegment(segment)}
                            >
                              <Search size={11} />
                              <span>{linkedCard ? "再查这句" : "查这句"}</span>
                            </button>
                          )}
                        </div>
                        <p lang={segment.sourceLanguage}>{segment.original}</p>
                      </div>
                      <div className="translated">
                        {segment.translation ? (
                          <p lang={segment.targetLanguage ?? (sourceLanguage !== "bilingual" ? sourceLanguage : undefined)}>{segment.translation}</p>
                        ) : (
                          <div className="translating">
                            {segment.error || (segment.targetLanguage && segment.sourceLanguage === segment.targetLanguage
                              ? "已是目标语言" : state === "listening" ? "正在翻译…" : "等待译文")}
                          </div>
                        )}
                      </div>
                      {matchedSlangs.length > 0 && (
                        <div className="caption-slang-notes" aria-label="流行语语境提示">
                          {matchedSlangs.map((slang) => (
                            <div key={slang.id} className="slang-note-chip">
                              <span className="v-tag mini price">流行语 · {slang.term}</span>
                              <span>{slang.definition}</span>
                              {slang.example && <small>例：{slang.example}</small>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                  })}
                  {interim && (
                    <div className="transcript-row interim">
                      <div className="original">
                        <div className="segment-meta">
                          <span className="live-indicator" />
                          <span>正在识别</span>
                        </div>
                        <p lang={sourceLanguage}>
                          {interim}
                          <span className="cursor" />
                        </p>
                      </div>
                      <div className="translated">
                        <span className="interim-hint">译文实时更新</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="transcript-footer">
              <span>
                <span className={`small-dot ${state === "listening" ? "green" : ""}`} />
                {state === "listening"
                  ? speakerError ? "持续收音中 · 本机声纹比对失败，暂停后继续可重试" : "持续收音中 · 双语字幕实时更新"
                  : "仅在开始后收音 · 字幕自动保存在本地"}
              </span>
              <button
                onClick={() => {
                  following.current = true;
                  setAutoScroll(true);
                  if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
                }}
                className={autoScroll ? "follow-active" : ""}
              >
                <ArrowDown size={12} />
                {autoScroll ? "跟随最新" : "回到最新"}
              </button>
            </div>
            </>
            )}
          </div>
          {assistantVisible && <AssistantDivider dock={assistantLayout.dock} size={assistantLayout[assistantLayout.dock]}
            resize={(size) => setAssistantLayout((layout) => {
              const next = clampAssistantSize(layout.dock, size);
              return next === layout[layout.dock] ? layout : { ...layout, [layout.dock]: next };
            })} />}
          {assistantVisible && <aside id="assistant-panel" className={`assistant-pane${showVerify && showAssistant && rightTab === "both" ? " split-both" : ""}`} aria-label="AI 建议">
            {showVerify && showAssistant && (
              <div className="pane-tabs" role="tablist" aria-label="右侧栏切换">
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "both"}
                  className={rightTab === "both" ? "active" : ""}
                  onClick={() => setRightTab("both")}
                >
                  <Layers size={13} />
                  <span>同时看</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "verify"}
                  className={rightTab === "verify" ? "active" : ""}
                  onClick={() => setRightTab("verify")}
                >
                  <Search size={13} />
                  <span>查证栏</span>
                  {verifyCards.length > 0 && <span className="tool-badge">{verifyCards.length}</span>}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "assistant"}
                  className={rightTab === "assistant" ? "active" : ""}
                  onClick={() => setRightTab("assistant")}
                >
                  <BrainCircuit size={13} />
                  <span>AI 建议</span>
                </button>
              </div>
            )}
            {showVerify && (!showAssistant || rightTab === "verify" || rightTab === "both") && (
              <div className="pane-section verify-section">
                <div className="assistant-heading">
                  <span><Search size={15} /> 查证栏 · 中韩双语</span>
                  <div className="assistant-heading-actions">
                    {(!showAssistant || rightTab !== "both") && dockControl}
                    <button
                      aria-label="关闭查证栏"
                      className="icon-button"
                      onClick={() => {
                        setShowVerify(false);
                        if (showAssistant) setRightTab("assistant");
                      }}
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>
                <VerifyPanel
                  api={api}
                  cards={verifyCards}
                  ourRole={ourRole}
                  depth={verifyDepth}
                  brief={meetingBrief}
                  autoVerifyStatus={autoVerifyStatus}
                  canVerifyLatest={captions.length > 0 || !!interim.trim()}
                  onVerifyLatest={() => {
                    const latestSeg = [...captions].reverse().find((seg) => seg.original.trim());
                    if (latestSeg) {
                      verifySegment(latestSeg);
                    } else if (interim.trim()) {
                      verifySegment({
                        id: `interim-${Date.now()}`,
                        original: interim.trim(),
                        timestamp: Date.now(),
                        confidence: 1,
                      });
                    }
                  }}
                  onChangeDepth={(nextDepth) => {
                    setVerifyDepth(nextDepth);
                    if (api && settings && !busy) {
                      void api.saveSettings({
                        sonioxKey: "",
                        role: settings.role ?? "",
                        terms: settings.terms ?? "",
                        aiProvider: settings.aiProvider,
                        aiBaseUrl: settings.aiBaseUrl,
                        aiModel: settings.aiModel,
                        aiApiKey: "",
                        searchProvider: settings.searchProvider,
                        searchApiKey: "",
                        ourRole: ourRole || settings.ourRole || "",
                        verifyDepth: nextDepth,
                        customGlossary: settings.customGlossary,
                      }).then(applySettings).catch(() => {});
                    }
                  }}
                  onOpenBrief={() => setShowBriefModal(true)}
                  onToggleAutoVerify={(enabled) => {
                    const next = { ...meetingBrief, autoVerify: enabled, confirmed: true, updatedAt: Date.now() };
                    setMeetingBrief(next);
                    void api?.saveMeetingBrief?.(next).catch(() => {});
                  }}
                  onChangeOurRole={setOurRole}
                  onJumpToTurn={jumpToTurn}
                  onFollowUp={followUpCard}
                  onRetry={retryVerifyCard}
                  onWiden={widenVerifyCard}
                  onMarkAllSeen={() => setVerifyCards((items) => items.map((item) => item.unseen ? { ...item, unseen: false } : item))}
                  onToggleFollowUp={(cardId) => setVerifyCards((items) => items.map((item) => item.id === cardId
                    ? { ...item, followUpOpen: !item.followUpOpen } : item))}
                />
              </div>
            )}
            {showAssistant && (!showVerify || rightTab === "assistant" || rightTab === "both") && (
              <div className="pane-section assistant-section">
                <div className="assistant-heading">
                  <span><BrainCircuit size={15} /> AI 建议 · 中韩双语</span>
                  <div className="assistant-heading-actions">
                    {dockControl}
                    <button aria-label="关闭 AI 建议" className="icon-button" onClick={closeAssistant}><X size={16} /></button>
                  </div>
                </div>
                <AnswerEntries entries={assistant.entries} pending={assistant.pending} />
                <form className="answer-form" onSubmit={(event) => { event.preventDefault(); if (askText.trim()) answerConversation(undefined, askText.trim()); }}>
                  <textarea aria-label="输入现场问题" placeholder="输入问题或继续追问…" rows={2} maxLength={2000} value={askText} onChange={(event) => setAskText(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault(); event.currentTarget.form?.requestSubmit();
                      }
                    }} />
                  {assistant.pending ? <button type="button" onClick={assistant.stop}>停止生成</button>
                    : <button className="primary" type="submit" disabled={!askText.trim()}>发送</button>}
                </form>
              </div>
            )}
            {meetingSummary && <section className="meeting-summary" aria-label="会议总结">
              <div className="assistant-heading">
                <span><FileText size={15} /> {meetingSummary.title ?? (meetingSummary.mode === "live" ? "会中总结" : "会后纪要")}</span>
                <div className="assistant-heading-actions">
                  {!showAssistant && !showVerify && dockControl}
                  <button className="icon-button" aria-label="关闭会议总结" onClick={() => setMeetingSummary(undefined)}><X size={16} /></button>
                </div>
              </div>
              <div className="meeting-summary-sections">
                {meetingSummary.result.sections.map(({ title, items }) => <section key={title}>
                  <h3>{title}</h3>{items.length ? <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p>暂无</p>}
                </section>)}
                {meetingSummary.transcript && (
                  <details className="summary-transcript-details">
                    <summary>查看本机转写原文</summary>
                    <pre>{meetingSummary.transcript}</pre>
                  </details>
                )}
              </div>
            </section>}
          </aside>}
        </div>
        <footer className="bottom-dock">
          <div className="control-panel">
            <div className="device-control">
              <div className="mic-icon" aria-hidden="true">
                <Mic size={16} />
              </div>
              <div className="device-meta">
                <label className="sr-only" htmlFor="microphone">音频输入</label>
                <div className="device-select">
                  <select
                    id="microphone"
                    value={device}
                    disabled={anyActive}
                    onChange={(e) => setDevice(e.target.value)}
                  >
                    <option value="">系统默认麦克风</option>
                    {devices
                      .filter((d) => d.deviceId && d.deviceId !== "default")
                      .map((d, i) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `麦克风 ${i + 1}`}
                        </option>
                      ))}
                  </select>
                  <ChevronDown size={13} aria-hidden="true" />
                </div>
              </div>
              <button
                className="icon-button"
                disabled={anyActive}
                aria-label="刷新麦克风"
                title="刷新麦克风列表"
                onClick={() => void refreshDevices()}
              >
                <RefreshCw size={13} />
              </button>
              <div className="meter" aria-hidden="true">
                <Volume2 size={13} />
                <div>
                  {Array.from({ length: 16 }, (_, i) => (
                    <i key={i} className={level * 100 > i * 2 ? "lit" : ""} />
                  ))}
                </div>
              </div>
            </div>
            <section className="recording-panel" aria-label="本地录音">
              {sessionMode === "live" ? <>
                <label className={`record-toggle${recordEnabled ? " enabled" : ""}`}>
                  <input type="checkbox" checked={recordEnabled} disabled={busy}
                    onChange={(event) => setRecordEnabled(event.target.checked)} />
                  <span>同时录音（本地）</span>
                </label>
                {recordEnabled && state === "listening" && (
                  <span className="recording-live">● 正在录音</span>
                )}
                <button className="dock-link" onClick={() => setShowRecordings(true)}>
                  录音列表{recordings.length ? `（${recordings.length}）` : ""}
                </button>
              </> : (
                <span className={pureRecording ? "recording-live" : "pure-dock-note"}>
                  {pureRecording ? "● 本地直存中（不联网）" : "仅存本地音频 · 会后可生成纪要"}
                </span>
              )}
              <button className="dock-link" onClick={() => void api?.openRecords().then((message) => { if (message) setError(message); }).catch(() => setError("无法打开记录文件夹。"))}>
                打开本地记录
              </button>
            </section>
            {sessionMode === "record-only" ? (
              <button
                className={`start-button ${pureRecording ? "pause-button" : ""}`}
                disabled={!api}
                onClick={() => void (pureRecording ? stopPureRecord() : startPureRecord())}
              >
                {pureRecording ? (
                  <Square size={14} fill="currentColor" />
                ) : (
                  <Mic size={15} />
                )}
                {pureRecording ? "结束录音" : "开始录音"}
              </button>
            ) : (
              <button
                className={`start-button ${busy ? "pause-button" : ""}`}
                disabled={!api}
                onClick={() => void (busy ? pause() : start())}
              >
                {busy ? (
                  <Pause size={15} />
                ) : (
                  <Play size={15} fill="currentColor" />
                )}
                {state === "connecting"
                  ? "取消连接"
                  : state === "listening"
                    ? "暂停翻译"
                    : state === "paused" || state === "error"
                      ? "继续翻译"
                      : "开始翻译"}
              </button>
            )}
          </div>
          <div className="consent-line">
            <label>
              <input
                type="checkbox"
                checked={consent}
                disabled={anyActive}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                {sessionMode === "record-only"
                  ? "我已告知参会人员正在进行本地录音（仅存本机，不实时转写或上传云端）。"
                  : "我已获得对方对云端翻译处理及开启本地录音（若启用）的同意。"}
              </span>
            </label>
          </div>
        </footer>
        {showRecordings && <div className="modal-backdrop">
          <section className="modal recordings-modal" role="dialog" aria-modal="true" aria-labelledby="recordings-title">
            <button className="modal-close icon-button" aria-label="关闭录音列表" onClick={() => setShowRecordings(false)}><X size={18} /></button>
            <h2 id="recordings-title">本地录音</h2>
            {!recordings.length && !recordingHistory.length && <p>暂无录音。</p>}
          {recordings.map((item) => <React.Fragment key={item.id}><div className="recording-item">
            <span>{item.name} · {(item.blob.size / 1024 / 1024).toFixed(1)} MB · {item.saved ? "已保存" : "未保存"}</span>
            <audio controls src={item.url} preload="metadata" />
            <button disabled={!!savingRecording} onClick={() => void saveRecording(item.id, item.blob)}>
              {savingRecording === item.id ? "保存中…" : "保存录音"}</button>
            {recordingReviews[item.sessionId] && <button aria-expanded={openReview === item.id}
              onClick={() => setOpenReview(openReview === item.id ? undefined : item.id)}>
              {openReview === item.id ? "收起复盘" : "录音复盘"}</button>}
            <button onClick={() => {
              if (!item.saved && !window.confirm("放弃这段未保存的录音？")) return;
              URL.revokeObjectURL(item.url);
              setRecordings((items) => items.filter((recording) => recording.id !== item.id));
            }}>移除</button>
          </div>
          {openReview === item.id && api && recordingReviews[item.sessionId] && <RecordingReviewPanel
            sessionId={item.sessionId} api={api} review={recordingReviews[item.sessionId]} busy={busy} updated={applySettings} />}
          </React.Fragment>)}
          {recordingHistory.filter((entry) => !recordings.some((item) => item.sessionId === entry.sessionId)).map((entry) =>
            <React.Fragment key={entry.sessionId}>
              <div className="recording-item">
                <span>{new Date(entry.timestamp).toLocaleString("zh-CN", { hour12: false })} · 已保存</span>
                <button aria-expanded={openReview === entry.sessionId}
                  onClick={() => setOpenReview(openReview === entry.sessionId ? undefined : entry.sessionId)}>
                  {openReview === entry.sessionId ? "收起复盘" : "录音复盘"}
                </button>
              </div>
              {openReview === entry.sessionId && api && <RecordingReviewPanel sessionId={entry.sessionId}
                api={api} review={recordingReviews[entry.sessionId] ?? entry.review} busy={busy} updated={applySettings} />}
            </React.Fragment>)}
          </section>
        </div>}
      </main>
      {showSettings && (
        <SettingsDialog
          api={api}
          settings={settings}
          busy={busy}
          close={() => setShowSettings(false)}
          saved={(value) => {
            applySettings(value);
            setShowSettings(false);
            setError("");
          }}
        />
      )}
      {showAISettings && (
        <SettingsDialog
          api={api}
          settings={settings}
          busy={busy}
          aiOnly
          close={() => setShowAISettings(false)}
          saved={(value) => {
            applySettings(value);
            setShowAISettings(false);
            setError("");
          }}
        />
      )}
      {showVoiceprint && (
        <VoiceprintDialog
          api={api}
          device={device}
          enrolled={!!settings?.voiceprint}
          close={() => setShowVoiceprint(false)}
          updated={applySettings}
        />
      )}
      {showWorkContext && (
        <WorkContextDialog
          api={api}
          folder={settings?.workSource}
          index={settings?.workIndex}
          modelName={settings?.aiModel}
          close={() => setShowWorkContext(false)}
          updated={applySettings}
        />
      )}
      {showBriefModal && (
        <MeetingBriefModal
          api={api}
          brief={meetingBrief}
          folder={settings?.workSource}
          workIndex={settings?.workIndex}
          scopedSources={settings?.scopedSources}
          onClose={() => setShowBriefModal(false)}
          onSettingsUpdated={applySettings}
          onSaveBrief={async (next) => {
            const savedBrief = api?.saveMeetingBrief ? await api.saveMeetingBrief(next) : next;
            setMeetingBrief(savedBrief);
            const combined = [savedBrief.ourEntity, savedBrief.ourBoundary].filter(Boolean).join(" · ");
            if (combined) setOurRole(combined);
            if (!showVerify) {
              setShowVerify(true);
              setRightTab("verify");
            }
          }}
          onImportTermsToGlossary={async (newTerms) => {
            if (!api || !settings) return;
            const current = settings.customGlossary ?? emptyCustomGlossary();
            const addedTranslations = [...current.translations];
            const addedAsr = [...current.asrFixes];
            for (const raw of newTerms) {
              const parts = raw.split("→").map((p) => p.trim());
              if (parts.length === 2 && parts[0] && parts[1]) {
                if (!addedTranslations.some((t) => t.source.toLowerCase() === parts[0].toLowerCase())) {
                  addedTranslations.push({ id: crypto.randomUUID(), source: parts[0], target: parts[1], kind: "term" });
                }
              } else if (raw.trim() && !addedAsr.some((a) => a.correctForm.toLowerCase() === raw.trim().toLowerCase())) {
                addedAsr.push({ id: crypto.randomUUID(), wrongVariants: [], correctForm: raw.trim(), note: "从项目资料提取" });
              }
            }
            const nextSettings = await api.saveSettings({
              sonioxKey: "",
              role: settings.role ?? "",
              terms: settings.terms ?? "",
              aiProvider: settings.aiProvider,
              aiBaseUrl: settings.aiBaseUrl,
              aiModel: settings.aiModel,
              aiApiKey: "",
              searchProvider: settings.searchProvider,
              searchApiKey: "",
              ourRole: ourRole || settings.ourRole || "",
              verifyDepth: settings.verifyDepth ?? verifyDepth,
              customGlossary: { ...current, asrFixes: addedAsr, translations: addedTranslations },
            });
            applySettings(nextSettings);
          }}
        />
      )}
      {showGlossaryModal && (
        <GlossaryModal
          api={api}
          glossary={settings?.customGlossary ?? emptyCustomGlossary()}
          busy={busy}
          onClose={() => setShowGlossaryModal(false)}
          onSave={async (nextGlossary: CustomGlossary) => {
            if (!api || !settings) return;
            const nextSettings = await api.saveSettings({
              sonioxKey: "",
              role: settings.role ?? "",
              terms: settings.terms ?? "",
              aiProvider: settings.aiProvider,
              aiBaseUrl: settings.aiBaseUrl,
              aiModel: settings.aiModel,
              aiApiKey: "",
              searchProvider: settings.searchProvider,
              searchApiKey: "",
              ourRole: ourRole || settings.ourRole || "",
              verifyDepth: settings.verifyDepth ?? verifyDepth,
              customGlossary: nextGlossary,
            });
            applySettings(nextSettings);
          }}
        />
      )}
      {showHistory && (
        <div className="modal-backdrop">
          <section className="modal wide" role="dialog" aria-modal="true" aria-labelledby="history-title">
            <button
              className="modal-close icon-button"
              aria-label="关闭历史记录"
              onClick={() => setShowHistory(false)}
            >
              <X size={19} />
            </button>
            <div className="eyebrow">HISTORY</div>
            <h2 id="history-title">历史会议与录音记录（{savedSessions.length}）</h2>
            <p className="modal-note">
              每次打开应用会自动恢复上次界面；点击下方任意记录即可载入主界面继续查看字幕、联网取证、AI 建议和会议纪要。
            </p>
            {savedSessions.length === 0 ? (
              <div className="pure-empty-list">
                <p>暂无已保存的会议或录音记录。</p>
              </div>
            ) : (
              <div className="pure-list" style={{ maxHeight: "56vh", overflowY: "auto", marginBottom: 14 }}>
                {savedSessions.map((item) => {
                  const dateLabel = new Date(item.createdAt).toLocaleString("zh-CN", { hour12: false });
                  const kindLabel = item.kind === "meeting-folder" ? "导出会议" : item.kind === "pure-recording" ? "离线录音" : "实时记录";
                  const durLabel = item.durationSec
                    ? ` · 时长 ${String(Math.floor(item.durationSec / 60)).padStart(2, "0")}:${String(item.durationSec % 60).padStart(2, "0")}`
                    : "";
                  return (
                    <article key={item.id} className="pure-record-card">
                      <div className="pure-record-top">
                        <div className="pure-record-meta">
                          <strong>{item.title}</strong>
                          <span>
                            {dateLabel}{durLabel} · {item.utteranceCount > 0 ? `${item.utteranceCount} 条记录` : "待转写"}
                            {item.cardCount > 0 ? ` · ${item.cardCount} 张查证卡` : ""}
                          </span>
                        </div>
                        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                          <span className="v-tag knowledge">{kindLabel}</span>
                          {item.hasSummary && <span className="v-tag verified">已生成纪要</span>}
                        </div>
                      </div>
                      <div className="pure-record-actions">
                        <button
                          type="button"
                          className="ai-assist-button"
                          disabled={!!loadingHistoryId || anyActive}
                          onClick={() => void loadHistorySession(item)}
                        >
                          <BrainCircuit size={13} />
                          <span>
                            {loadingHistoryId === item.id
                              ? "载入中…"
                              : item.kind === "pure-recording" && item.utteranceCount === 0
                                ? "前往转写 / 生成纪要"
                                : "载入复盘（含取证 & AI建议）"}
                          </span>
                        </button>
                        {item.folderPath && (
                          <button
                            type="button"
                            className="tool-btn"
                            onClick={() => void api?.openFolderPath?.(item.folderPath!)}
                          >
                            <FolderOpen size={13} />
                            <span>打开文件夹</span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            <div className="modal-actions">
              <button onClick={() => void api?.openRecords()}>打开本地记录目录</button>
              <button className="primary" onClick={() => setShowHistory(false)}>关闭</button>
            </div>
          </section>
        </div>
      )}
      {showHelp && (
        <div className="modal-backdrop">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="help-title"
          >
            <button
              className="modal-close icon-button"
              aria-label="关闭说明"
              onClick={() => setShowHelp(false)}
            >
              <X size={19} />
            </button>
            <div className="eyebrow">USER GUIDE</div>
            <h2 id="help-title">听译使用说明</h2>
            <ol className="help-list">
              <li><strong>翻译服务：</strong>当前安装含每台 Mac 6 小时免费试用，可直接开始；也可在「服务设置」填写自己的 Soniox Key。选择职业/专业会加载本地中英韩日词库。</li>
              <li><strong>语言模式：</strong>“中韩自动双向”适合中韩对话；其余模式会自动识别输入语言，只固定翻译为中文、韩语、英语或日语。</li>
              <li><strong>开始收音：</strong>选择麦克风、确认已取得对方同意，再点击「开始翻译」。暂停后可更换语言、服务或设备。</li>
              <li><strong>AI 建议：</strong>在「AI 模型」选择本地 Qwen 或外部厂商，填写 Key 后点「获取模型」并选择模型。手动模式下，点击「帮我回答」或按 ⌘/Ctrl + Enter。自动模式会在识别到一轮提问结束后给出建议。</li>
              <li><strong>工作资料：</strong>「工作文件」用当前 AI 模型预读所选资料。看到「索引可用」即可结合已读取的信息回答。</li>
              <li><strong>会议总结：</strong>会中可随时点「总结到目前为止」，暂停后可点「生成会后纪要」。</li>
              <li><strong>隐私：</strong>本地模型不上传工作资料；云端模型会接收本次回答所需的文字和图像。API Key 使用系统安全存储加密。</li>
              <li><strong>声纹：</strong>字幕保留说话人编号，本机逐段确认后补上「我」或已保存的姓名。录音结束后，可以在录音复盘里试听和确认参与者声纹。</li>
            </ol>
            <p className="modal-note">
              暂停会停止收音和新请求；断网期间的语音不会补录。字幕自动保存到本地「文稿/听译记录」。字幕按发言时间排列，译文到达时补到对应发言下方。
            </p>
            <button className="primary full" onClick={() => setShowHelp(false)}>
              知道了
            </button>
          </section>
        </div>
      )}
      {confirmClear && (
        <div className="modal-backdrop">
          <section
            className="modal compact"
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-title"
          >
            <h2 id="clear-title">清除本次字幕？</h2>
            <p>收音会暂停，原文和译文将从界面移除，本地历史文件仍然保留。</p>
            <div className="modal-actions">
              <button onClick={() => setConfirmClear(false)}>取消</button>
              <button className="danger" onClick={() => void clear()}>
                清除字幕
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
function WorkContextDialog({ api, folder, index, modelName, close, updated }: {
  api?: DesktopAPI;
  folder?: string;
  index?: WorkIndexStatus;
  modelName?: string;
  close: () => void;
  updated: (settings: SettingsStatus) => void;
}) {
  const [context, setContext] = useState<WorkContext>();
  const [loading, setLoading] = useState(false);
  const [model, setModel] = useState<LocalModelStatus>();
  const [analysis, setAnalysis] = useState<WorkAnalysis>();
  const [question, setQuestion] = useState("");
  const questions = useAnswerThread(api);
  const [selecting, setSelecting] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState("");
  const ready = !!folder && (!index || index.state === "ready");
  useEffect(() => {
    if (!api || !ready) { setLoading(false); return; }
    let current = true;
    setLoading(true);
    setError("");
    void api.readWorkContext().then((value) => {
      if (current) setContext(value);
    }).catch((err) => {
      if (current) setError(microphoneError(err));
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [api, folder, ready, index]);
  useEffect(() => {
    setContext(undefined);
    setAnalysis(undefined);
    questions.clear();
    setQuestion("");
  }, [folder]);
  useEffect(() => { void api?.localModelStatus().then(setModel); }, [api]);
  async function selectFolder() {
    if (!api || selecting) return;
    setSelecting(true);
    setError("");
    try { updated(await api.chooseWorkSource()); }
    catch (err) { setError(microphoneError(err)); }
    finally { setSelecting(false); }
  }
  return <div className="modal-backdrop">
    <section className="modal work-context-modal" role="dialog" aria-modal="true" aria-labelledby="work-context-title">
      <div className="work-context-header">
        <button className="modal-close icon-button" aria-label="关闭工作文件" onClick={close}><X size={19} /></button>
        <h2 id="work-context-title">本地工作文件</h2>
        <div className="work-folder-controls">
          <button className="primary" disabled={!api || selecting} onClick={() => void selectFolder()}>
            <FolderOpen size={15} />{folder ? "更换文件夹" : "选择文件夹"}
          </button>
          {folder && <button disabled={selecting} onClick={async () => {
            if (!api) return;
            try { updated(await api.disconnectWorkSource()); setContext(undefined); }
            catch (err) { setError(microphoneError(err)); }
          }}>断开文件夹</button>}
        </div>
        {folder && <p className="work-folder-path" title={folder}>{folder}</p>}
        {error && <p role="alert" className="form-error">{error}</p>}
      </div>
      <div className="work-context-body">
      <p>用{modelName ? ` ${modelName} ` : "当前 AI 模型"}预读所选资料。使用云端模型时，读取所需的内容会发送给所选服务。</p>
      {!folder ? <div className="work-source-empty">
        <FileText size={34} />
        <strong>选择 Obsidian Vault 或工作资料文件夹</strong>
      </div> : <>
        <div className="work-source-toolbar">
          <div role="status"><strong>{index?.state === "indexing"
            ? index.total ? `${index.usingModel ? "正在用当前模型预读" : "正在建立索引"} ${index.done} / ${index.total}` : "正在查找资料…"
            : index?.state === "error" ? index.message : index ? `索引可用 · ${index.total - index.unreadable} 个文件` : "资料索引"}</strong>
            {index?.details && <span>模型已预读 {index.details.modelRead} 个文件
              {!!index.details.partial && ` · ${index.details.partial} 个部分读取`}
              {!!index.details.skipped && ` · ${index.details.skipped} 项格式未接入或应用目录已略过`}
            </span>}
            {!!index?.unreadable && <span>{index.unreadable} 个文件读取失败</span>}
            {ready && context && <span>{context.source} · 更新于 {new Date(context.modifiedAt).toLocaleString("zh-CN", { hour12: false })}</span>}
          </div>
          <button disabled={!api || loading || index?.state === "indexing"} onClick={async () => {
            try { await api?.refreshWorkIndex(); }
            catch (err) { setError(microphoneError(err)); }
          }}><RefreshCw size={14} />{index?.usingModel ? "更新索引" : "用当前模型预读"}</button>
        </div>
        {index?.details && (index.details.issues.length > 0 || index.details.skippedFormats.length > 0) && (
          <details className="work-index-issues">
            <summary>查看读取情况</summary>
            {!!index.details.skippedFormats.length && <p>已略过 {index.details.skippedFormats.map(({ format, count }) => `${format}（${count}）`).join("、")}</p>}
            <ul>{index.details.issues.map(({ source, reason }) => <li key={source}><strong>{source}</strong> · {reason}</li>)}</ul>
          </details>
        )}
        <section className="work-question">
          <div className="work-question-head">
            <label className="field-label" htmlFor="work-question">根据工作资料提问</label>
            {!!questions.entries.length && <button aria-label="关闭资料回答" onClick={questions.clear}><X size={14} />关闭回答</button>}
          </div>
          {!!questions.entries.length && <AnswerEntries entries={questions.entries} pending={questions.pending} />}
          <form className="answer-form" onSubmit={(event) => {
            event.preventDefault();
            if (!api || !ready || questions.pending || !question.trim()) return;
            const text = question.trim();
            setQuestion("");
            void questions.ask(text, (id, history) => api.askWorkContext(text, id, history));
          }}>
            <textarea id="work-question" rows={2} maxLength={2000} value={question} placeholder="输入问题或继续追问…"
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault(); event.currentTarget.form?.requestSubmit();
                }
              }} />
            {questions.pending ? <button type="button" onClick={questions.stop}>停止生成</button>
              : <button className="primary" type="submit" disabled={!api || !ready || !question.trim()}>提问</button>}
          </form>
        </section>
        <div className={`local-model-status ${model?.available ? "ready" : ""}`}>
          <BrainCircuit size={17} />
          <span><strong>{model?.model ?? "检查本地模型…"}</strong>{model?.message}</span>
          <button disabled={!ready || !model?.available || analyzing} onClick={async () => {
            if (!api) return;
            setAnalyzing(true); setError("");
            try { setAnalysis(await api.analyzeWorkContext()); }
            catch (err) { setError(microphoneError(err)); }
            finally { setAnalyzing(false); }
          }}>{analyzing ? "正在分析…" : "本地 AI 总结"}</button>
        </div>
        {analysis && <div className="work-analysis">
          <div className="analysis-title"><BrainCircuit size={16} /><strong>Qwen 工作总结</strong><span>来源：{analysis.source}</span></div>
          {analysis.overview && <p>{analysis.overview}</p>}
          {([
            ["已完成", analysis.completed], ["关键决策", analysis.decisions],
            ["阻塞 / 风险", analysis.risks], ["下一步", analysis.nextSteps],
            ["需要确认 / 配合", analysis.needsConfirmation],
          ] as [string, string[]][]).filter(([, items]) => items.length).map(([title, items]) =>
            <section key={title}><h3>{title}</h3><ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul></section>)}
        </div>}
        {ready && context && <div className="work-sections">
          {context.sections.map((section, index) => <article key={`${section.title}-${index}`}>
            <h3>{section.title}</h3><pre>{section.content}</pre>
          </article>)}
          <details><summary>本次检索到的最近文件</summary>
            <ul>{context.recentSources.map((source) => <li key={source}>{source}</li>)}</ul>
          </details>
        </div>}
      </>}
      </div>
    </section>
  </div>;
}
function joinPcm(chunks: ArrayBuffer[]) {
  const size = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(new Uint8Array(chunk), offset);
    offset += chunk.byteLength;
  }
  return output.buffer;
}

function voiceEnergy(data: ArrayBuffer) {
  const samples = new Int16Array(data);
  let sum = 0;
  for (const sample of samples) sum += (sample / 32768) ** 2;
  return Math.sqrt(sum / samples.length);
}

function VoiceprintDialog({ api, device, enrolled, close, updated }: {
  api?: DesktopAPI;
  device: string;
  enrolled: boolean;
  close: () => void;
  updated: (settings: SettingsStatus) => void;
}) {
  const [step, setStep] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const [level, setLevel] = useState(0);
  const [participants, setParticipants] = useState<string[]>([]);
  const mic = useRef<Microphone | null>(null);
  const run = useRef(0);
  const active = step > 0 || processing;
  useEffect(() => () => { run.current++; mic.current?.stop(); }, []);
  useEffect(() => {
    void api?.savedSpeakers?.().then(setParticipants).catch((err) => setError(microphoneError(err)));
  }, [api]);

  async function enroll() {
    if (!api) return;
    const current = ++run.current;
    setError(""); setStep(1); setSeconds(6);
    let collector: ArrayBuffer[] | undefined;
    const microphone = new Microphone(
      (frame) => collector?.push(frame), setLevel,
      () => setError("麦克风已断开，请重新录入。"),
    );
    mic.current = microphone;
    try {
      const sampleRate = await microphone.prepare(device);
      await microphone.resume();
      const samples: ArrayBuffer[] = [];
      for (let index = 0; index < 3; index++) {
        if (current !== run.current) return;
        setStep(index + 1); collector = [];
        for (let remaining = 6; remaining > 0; remaining--) {
          setSeconds(remaining);
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        const sample = joinPcm(collector);
        collector = undefined;
        if (voiceEnergy(sample) < 0.008) throw new Error("声音太小，请靠近麦克风并自然朗读。 ");
        samples.push(sample);
        if (index < 2) await new Promise((resolve) => setTimeout(resolve, 700));
      }
      microphone.stop(); mic.current = null;
      setStep(0); setProcessing(true);
      updated(await api.enrollVoiceprint(samples, sampleRate));
      setProcessing(false);
    } catch (err) {
      microphone.stop(); mic.current = null;
      setStep(0); setProcessing(false); setLevel(0);
      setError(microphoneError(err));
    }
  }

  function cancel() {
    run.current++; mic.current?.stop(); mic.current = null;
    setStep(0); setProcessing(false); setLevel(0);
  }

  return <div className="modal-backdrop">
    <section className="modal voiceprint-modal" role="dialog" aria-modal="true" aria-labelledby="voiceprint-title">
      <button className="modal-close icon-button" aria-label="关闭声纹录入" disabled={active}
        onClick={close}><X size={19} /></button>
      <div className="settings-icon"><Fingerprint size={23} /></div>
      <h2 id="voiceprint-title">录入我的声纹</h2>
      <p>分三段自然朗读，每段 6 秒。请使用以后开会时相同的麦克风，并保持环境安静。</p>
      <div className={`voiceprint-status ${step ? "recording" : ""}`}>
        <Fingerprint size={38} />
        {step ? <><strong>第 {step}/3 段 · {seconds} 秒</strong><span>请持续自然说话，不必读固定内容</span></>
          : processing ? <><strong>正在本机生成声纹…</strong><span>首次使用需要下载本地模型，请稍候</span></>
          : <><strong>{enrolled ? "声纹已录入" : "尚未录入声纹"}</strong><span>原始录音处理后立即丢弃，只保存加密特征</span></>}
      </div>
      {step > 0 && <div className="voiceprint-meter" aria-label="输入音量">
        <i style={{ width: `${Math.min(100, level * 900)}%` }} />
      </div>}
      <p className="modal-note"><ShieldCheck size={14} /> 声纹只保存在这台 Mac，不会发送至 Soniox、Grok 或其他服务。</p>
      {participants.length > 0 && <div className="recording-review">
        <h3>已保存的参与者</h3>
        {participants.map((name) => <div className="speaker-review-actions" key={name}>
          <span>{name}</span>
          <button disabled={active} onClick={async () => {
            if (!api || !window.confirm(`删除「${name}」的声纹？`)) return;
            try {
              await api.deleteSpeaker(name);
              setParticipants(await api.savedSpeakers());
            } catch (err) { setError(microphoneError(err)); }
          }}>删除声纹</button>
        </div>)}
      </div>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="modal-actions">
        {active ? <button onClick={cancel}>取消录入</button> : <>
          {enrolled && <button className="danger" onClick={async () => {
            if (!api || !window.confirm("删除已录入的声纹？删除后需要重新录入。")) return;
            try { updated(await api.deleteVoiceprint()); } catch (err) { setError(microphoneError(err)); }
          }}>删除声纹</button>}
          <button className="primary" disabled={!api} onClick={() => void enroll()}>
            {enrolled ? "重新录入" : "开始录入"}
          </button>
        </>}
      </div>
    </section>
  </div>;
}
function SettingsDialog({
  api,
  settings,
  busy,
  close,
  saved,
  aiOnly = false,
}: {
  api?: DesktopAPI;
  settings?: SettingsStatus;
  busy: boolean;
  close: () => void;
  saved: (settings: SettingsStatus) => void;
  aiOnly?: boolean;
}) {
  const [sonioxKey, setSoniox] = useState("");
  const [role, setRole] = useState(settings?.role ?? "");
  const [profession, setProfession] = useState<string>(() => professionPresets.find((item) => item.name === settings?.role)?.id ?? "custom");
  const [terms, setTerms] = useState(settings?.terms ?? "");
  const [aiProvider, setAiProvider] = useState(settings?.aiProvider ?? "ollama");
  const [aiBaseUrl, setAiBaseUrl] = useState(settings?.aiBaseUrl ?? "http://127.0.0.1:11434/v1");
  const [aiModel, setAiModel] = useState(settings?.aiModel ?? "qwen3.8:27b");
  const [aiApiKey, setAiApiKey] = useState("");
  const [searchProvider, setSearchProvider] = useState<SearchProvider>(settings?.searchProvider ?? "auto");
  const [searchApiKey, setSearchApiKey] = useState("");
  const [ourRole, setOurRole] = useState(settings?.ourRole ?? "");
  const [hermesProfiles, setHermesProfiles] = useState<HermesProfileSummary[]>([]);
  const [applyingHermesId, setApplyingHermesId] = useState("");
  const [magpieInfo, setMagpieInfo] = useState<MagpieStatus>();
  const [registeringMagpie, setRegisteringMagpie] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [autoFetchNote, setAutoFetchNote] = useState("");
  const lastFetchedSigRef = useRef("");
  const resolveVendor = (s?: SettingsStatus) => {
    if (s?.aiProvider === "trial") return "trial";
    if (s?.aiProvider === "ollama" || !s) return "ollama";
    return aiProviders.find((provider) =>
      provider.id !== "trial" && provider.id !== "ollama" && provider.id !== "custom" && provider.baseUrl === s.aiBaseUrl
    )?.id ?? "custom";
  };
  const [aiVendor, setAiVendor] = useState(() => resolveVendor(settings));
  useEffect(() => {
    void api?.listHermesProfiles?.().then(setHermesProfiles).catch(() => {});
    void api?.magpieStatus?.().then(setMagpieInfo).catch(() => {});
  }, [api]);
  useEffect(() => {
    setRole(settings?.role ?? "");
    setProfession(professionPresets.find((item) => item.name === settings?.role)?.id ?? "custom");
    setTerms(settings?.terms ?? "");
    setAiProvider(settings?.aiProvider ?? "ollama");
    setAiBaseUrl(settings?.aiBaseUrl ?? "http://127.0.0.1:11434/v1");
    setAiModel(settings?.aiModel ?? "qwen3.8:27b");
    setSearchProvider(settings?.searchProvider ?? "auto");
    setOurRole(settings?.ourRole ?? "");
    setAiVendor(resolveVendor(settings));
  }, [settings?.role, settings?.terms, settings?.aiProvider, settings?.aiBaseUrl, settings?.aiModel, settings?.searchProvider, settings?.ourRole]);
  useEffect(() => {
    if (!api || busy || aiProvider === "trial") return;
    const trimmedKey = aiApiKey.trim();
    const sameSavedBase = !!settings?.aiApiKey && settings.aiBaseUrl === aiBaseUrl.trim();
    const canFetch = aiProvider === "ollama" || isLoopbackBaseUrl(aiBaseUrl) || trimmedKey.length >= 12 || sameSavedBase;
    if (!canFetch || (aiProvider !== "ollama" && !aiBaseUrl.trim())) return;
    const sig = `${aiVendor}|${aiProvider}|${aiBaseUrl.trim()}|${trimmedKey ? trimmedKey.slice(-6) : "saved"}`;
    if (lastFetchedSigRef.current === sig) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      lastFetchedSigRef.current = sig;
      setLoadingModels(true);
      setAutoFetchNote("正在自动拉取可用模型…");
      try {
        const models = await api.listAIModels({ aiProvider, aiBaseUrl, aiApiKey });
        if (cancelled) return;
        if (models.length > 0) {
          setAvailableModels(models);
          setAiModel((prev) => pickRecommendedModel(aiVendor, models, prev));
          setAutoFetchNote(`已自动拉取 ${models.length} 个模型`);
          setError("");
        } else {
          setAutoFetchNote("");
        }
      } catch {
        if (!cancelled) setAutoFetchNote("");
      } finally {
        if (!cancelled) setLoadingModels(false);
      }
    }, trimmedKey ? 550 : 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [api, busy, aiVendor, aiProvider, aiBaseUrl, aiApiKey, settings?.aiApiKey, settings?.aiBaseUrl]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [termsExpanded, setTermsExpanded] = useState(false);
  const activeProfession = professionPresets.find((item) => item.id === profession);
  const termList = terms.split(/[,\n，]/).map((term) => term.trim()).filter(Boolean);
  const termCount = termList.length;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!api) return;
    setSaving(true);
    setError("");
    try {
      saved(await api.saveSettings({
        sonioxKey,
        role,
        terms,
        aiProvider,
        aiBaseUrl,
        aiModel,
        aiApiKey,
        searchProvider,
        searchApiKey,
        ourRole,
        verifyDepth: settings?.verifyDepth,
        customGlossary: settings?.customGlossary,
      }));
    } catch (err) {
      setError(microphoneError(err));
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="modal-backdrop">
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <button
          className="modal-close icon-button"
          aria-label="关闭设置"
          onClick={close}
        >
          <X size={19} />
        </button>
        <div className="settings-icon">
          <Settings2 size={23} />
        </div>
        <h2 id="settings-title">{aiOnly ? "AI 模型设置" : "连接翻译服务"}</h2>
        <p>{aiOnly ? "选择厂商并自动拉取可用模型，也可以手动填写模型 ID。" : "留空 Soniox Key 时使用 6 小时免费试用，填写后使用你自己的语音额度。"}</p>
        <form onSubmit={(e) => void submit(e)}>
          {!aiOnly && <>
          <label className="field-label" htmlFor="soniox">
            Soniox API Key（可选） {settings?.soniox && <span><Check size={12} />已保存</span>}
          </label>
          <input autoFocus id="soniox" type="password" autoComplete="off"
            placeholder={settings?.soniox ? "留空保留已保存的密钥" : "留空使用 6 小时免费试用"}
            value={sonioxKey} onChange={(e) => setSoniox(e.target.value)} disabled={busy} />
          <p className="modal-note">stt-rt-v6 · 默认自动双向中韩互译</p>
          <p className="modal-note env-note">
            <ShieldCheck size={14} />
            Soniox 语音接口已内置。免费试用无需填写 Key；自有 Key 也可在环境文件填写。
            {api && <button type="button" onClick={() => void api.openEnvFile()}>打开 .env</button>}
          </p>
          <label className="field-label" htmlFor="profession">职业 / 专业（可选）</label>
          <select id="profession" value={profession} onChange={(event) => {
            const id = event.target.value;
            setProfession(id);
            const preset = professionPresets.find((item) => item.id === id);
            if (preset) { setRole(preset.name); setTerms(professionTerms(preset)); }
            else setRole("");
          }} disabled={busy}>
            {professionPresets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            <option value="custom">自定义职业 / 专业</option>
          </select>
          {activeProfession && <div className="glossary-summary">
            <div><strong>本地专业词库</strong><span>{professionTermCount(activeProfession)} 个词条 · 中文 / English / 한국어 / 日本語</span></div>
            <button type="button" disabled={busy} onClick={() => setTerms(professionTerms(activeProfession))}>重新加载词库</button>
            <p>{professionCategories(activeProfession).join(" · ")}</p>
          </div>}
          {profession === "custom" && <>
            <label className="field-label" htmlFor="role">自定义职业 / 专业名称</label>
            <input id="role" maxLength={1000} value={role}
              placeholder="例如：建筑设计、国际贸易、计算机视觉"
              onChange={(e) => setRole(e.target.value)} disabled={busy} />
          </>}
          <div className="terms-collapse-box">
            <div className="terms-collapse-head">
              <label className="field-label" htmlFor="terms">
                专业术语（可选） <span>{termCount} 条</span>
              </label>
              <button
                type="button"
                className="terms-toggle-btn"
                onClick={() => setTermsExpanded((prev) => !prev)}
              >
                {termsExpanded ? "收起词库" : `点开查看${termCount > 0 ? ` (${termCount})` : " / 编辑"}`}
                <ChevronDown size={13} className={termsExpanded ? "rotated" : ""} />
              </button>
            </div>
            {!termsExpanded ? (
              <div
                className="terms-chip-preview"
                role="button"
                tabIndex={0}
                aria-label="点开查看专业术语"
                onClick={() => setTermsExpanded(true)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setTermsExpanded(true); } }}
              >
                {termList.length > 0 ? (
                  <>
                    {termList.slice(0, 12).map((item, idx) => (
                      <span className="terms-chip" key={`${item}-${idx}`}>{item}</span>
                    ))}
                    {termList.length > 12 && (
                      <span className="terms-chip more">+{termList.length - 12} 个词，点开查看</span>
                    )}
                  </>
                ) : (
                  <span className="terms-empty-hint">暂未添加专业术语，点开填写或选择上方职业词库</span>
                )}
              </div>
            ) : (
              <div className="terms-expanded-body">
                {termList.length > 0 && (
                  <div className="terms-chip-cloud">
                    {termList.map((item, idx) => (
                      <span className="terms-chip" key={`${item}-${idx}`}>{item}</span>
                    ))}
                  </div>
                )}
                <textarea id="terms" rows={5} maxLength={10000} value={terms}
                  placeholder="每行一个，或用逗号分隔，例如 RAG、Figma、프로덕트 매니저"
                  onChange={(e) => setTerms(e.target.value)} disabled={busy} />
              </div>
            )}
          </div>
          <p className="modal-note">每行可填一个术语，或用「原词 → 译法」指定中韩译名。开始翻译时，职业背景和术语会发送至 Soniox。</p>
          </>}
          {(magpieInfo?.running || magpieInfo?.cliAvailable) && (
            <div className="magpie-sync-card">
              <div className="hermes-sync-head">
                <Layers size={14} />
                <strong>Magpie 本地统一模型网关</strong>
                <span className={`v-tag mini ${magpieInfo.running ? "verified" : "needs-confirm"}`}>
                  {magpieInfo.running
                    ? `网关在线${magpieInfo.version ? ` v${magpieInfo.version}` : ""}`
                    : "已安装 · 未启动"}
                </span>
                {magpieInfo.bridgeConnected && magpieInfo.bridgeModel && (
                  <span className="v-tag mini policy">Magpie 托管：{magpieInfo.bridgeModel}</span>
                )}
              </div>
              <p>
                可通过本机 Magpie 统一调用所有已登录订阅、API Key 与自动回退路由组（<code>group/...</code>），本机免填 API Key：
                {magpieInfo.running && magpieInfo.models.length === 0 && "（当前 Magpie 所有服务商均已关闭，请在 Magpie 中开启至少一个服务商，或直接选用下方本机 Hermes / Ollama 模型）"}
              </p>
              <div className="hermes-profile-list">
                <button
                  type="button"
                  disabled={busy}
                  className={`hermes-profile-btn${aiBaseUrl === magpieInfo.baseUrl ? " active" : ""}`}
                  onClick={() => {
                    setAiVendor("magpie");
                    setAiProvider("compatible");
                    setAiBaseUrl(magpieInfo.baseUrl);
                    if (magpieInfo.models.length > 0) {
                      setAvailableModels(magpieInfo.models);
                      if (!magpieInfo.models.includes(aiModel)) setAiModel(magpieInfo.models[0]);
                    } else if (magpieInfo.bridgeModel) {
                      setAiModel(magpieInfo.bridgeModel);
                    }
                  }}
                >
                  <span>使用 Magpie 本地网关 ({magpieInfo.baseUrl})</span>
                  {aiBaseUrl === magpieInfo.baseUrl && <Check size={12} />}
                </button>
                {magpieInfo.cliAvailable && (
                  <button
                    type="button"
                    disabled={busy || registeringMagpie || magpieInfo.pluginRegistered}
                    className="hermes-profile-btn secondary"
                    onClick={async () => {
                      if (!api?.registerMagpieAgent) return;
                      setRegisteringMagpie(true);
                      setError("");
                      try {
                        const updatedInfo = await api.registerMagpieAgent();
                        setMagpieInfo(updatedInfo);
                      } catch (err) {
                        setError(microphoneError(err));
                      } finally {
                        setRegisteringMagpie(false);
                      }
                    }}
                  >
                    <span>
                      {magpieInfo.pluginRegistered
                        ? "已注册到 Magpie Agents 面板"
                        : registeringMagpie
                          ? "注册中…"
                          : "注册「听译」到 Magpie Agents 面板"}
                    </span>
                    {magpieInfo.pluginRegistered && <Check size={12} />}
                  </button>
                )}
              </div>
            </div>
          )}
          {hermesProfiles.length > 0 && (
            <div className="hermes-sync-card">
              <div className="hermes-sync-head">
                <Sparkles size={14} />
                <strong>本机 Hermes Agent 模型一键切换</strong>
                <span className="v-tag mini verified">已检测到 {hermesProfiles.length} 个可用配置</span>
              </div>
              <p>点击即可直接使用你在 Hermes 里跑通的 Solar 或其他 Agent 模型（查证默认关闭推理，不阻塞字幕）：</p>
              <div className="hermes-profile-list">
                {hermesProfiles.map((prof) => {
                  const isCurrent = aiModel === prof.model && aiBaseUrl === prof.baseUrl;
                  return (
                    <button
                      key={prof.id}
                      type="button"
                      disabled={busy || !!applyingHermesId}
                      className={`hermes-profile-btn${isCurrent ? " active" : ""}`}
                      onClick={async () => {
                        if (!api?.applyHermesProfile) return;
                        setApplyingHermesId(prof.id);
                        setError("");
                        try {
                          const next = await api.applyHermesProfile(prof.id);
                          saved(next);
                        } catch (err) {
                          setError(microphoneError(err));
                        } finally {
                          setApplyingHermesId("");
                        }
                      }}
                    >
                      <span>{prof.label}</span>
                      {isCurrent && <Check size={12} />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <label className="field-label" htmlFor="ai-provider">模型厂商</label>
          <select id="ai-provider" value={aiVendor} onChange={(event) => {
            const vendor = event.target.value as typeof aiProviders[number]["id"];
            const preset = aiProviders.find((provider) => provider.id === vendor)!;
            setAiVendor(vendor);
            setAvailableModels([]);
            setAutoFetchNote("");
            lastFetchedSigRef.current = "";
            setAiProvider(
              vendor === "trial"
                ? "trial"
                : vendor === "ollama"
                  ? "ollama"
                  : vendor === "anthropic"
                    ? "anthropic"
                    : "compatible",
            );
            setAiBaseUrl(preset.baseUrl);
            if (preset.model) setAiModel(preset.model);
          }} disabled={busy}>
            {aiProviders.map((provider) => <option key={provider.id} value={provider.id}>{provider.name}</option>)}
          </select>
          {aiVendor === "trial" ? (
            <div className="trial-ai-card">
              <div className="hermes-sync-head">
                <Sparkles size={14} />
                <strong>内置免费试用已就绪</strong>
                <span className="v-tag mini verified">免填 Key · 开箱即用</span>
              </div>
              <p>
                无需填写 AI API Key 或联网搜索 Key，直接点下方「保存设置」即可使用「查这句」与「问 Agent」。
                如需使用自己的额度或切换模型，在上方「模型厂商」选择常用厂商并填入 Key 即可自动拉取模型。
              </p>
            </div>
          ) : <>
          {aiVendor !== "ollama" && <>
            <label className="field-label" htmlFor="ai-api-key">
              AI API Key{isLoopbackBaseUrl(aiBaseUrl) ? "（本机 Magpie 免填，可选）" : ""} {settings?.aiApiKey && <span><Check size={12} />已保存</span>}
            </label>
            <input id="ai-api-key" type="password" autoComplete="off"
              placeholder={isLoopbackBaseUrl(aiBaseUrl) ? "本机网关可直接留空；若有受限网关 Key 可选填" : settings?.aiApiKey ? "留空保留已保存的密钥" : "粘贴该厂商的 API Key 后自动拉取模型"}
              value={aiApiKey} onChange={(event) => setAiApiKey(event.target.value)} disabled={busy} />
          </>}
          <label className="field-label" htmlFor="ai-model">
            模型名称 {autoFetchNote && <span>{autoFetchNote}</span>}
          </label>
          <div className="model-picker">
            {availableModels.length ? <select id="ai-model" value={availableModels.includes(aiModel) ? aiModel : ""}
              onChange={(event) => setAiModel(event.target.value)} disabled={busy}>
              {!availableModels.includes(aiModel) && <option value="">选择模型</option>}
              {availableModels.map((model) => <option key={model} value={model}>{model}</option>)}
            </select> : <input id="ai-model" value={aiModel} placeholder={aiVendor === "ollama" ? "qwen3.8:27b" : "填入 Key 后自动获取，也可手动填写"}
              onChange={(event) => setAiModel(event.target.value)} disabled={busy} />}
            <button type="button" disabled={!api || busy || loadingModels || (aiVendor !== "ollama" && !isLoopbackBaseUrl(aiBaseUrl) && !aiApiKey.trim() && !settings?.aiApiKey)}
              onClick={async () => {
                if (!api) return;
                setLoadingModels(true); setError(""); setAutoFetchNote("");
                try {
                  const models = await api.listAIModels({ aiProvider, aiBaseUrl, aiApiKey });
                  if (!models.length) throw new Error(isLoopbackBaseUrl(aiBaseUrl)
                    ? "本地网关暂未返回可用模型，请先在 Magpie 添加并开启至少一个模型服务商。"
                    : "服务没有返回可选择的模型。");
                  setAvailableModels(models);
                  setAiModel((prev) => pickRecommendedModel(aiVendor, models, prev));
                  setAutoFetchNote(`已拉取 ${models.length} 个模型`);
                } catch (err) { setError(microphoneError(err)); }
                finally { setLoadingModels(false); }
              }}>{loadingModels ? "获取中…" : "获取模型"}</button>
          </div>
          {aiVendor !== "ollama" && <>
            <label className="field-label" htmlFor="ai-base-url">API Base URL<span>已按厂商自动填入</span></label>
            <input id="ai-base-url" value={aiBaseUrl} placeholder="https://api.example.com/v1"
              onChange={(event) => setAiBaseUrl(event.target.value)} disabled={busy} />
          </>}
          </>}
          <label className="field-label" htmlFor="search-provider">
            查证联网搜索源（支持免费 Tavily） {settings?.searchApiKey && <span><Check size={12} />密钥已就绪</span>}
          </label>
          <select id="search-provider" value={searchProvider}
            onChange={(event) => setSearchProvider(event.target.value as SearchProvider)} disabled={busy}>
            <option value="tavily">Tavily Search API（推荐 · 支持每月免费额度）</option>
            <option value="auto">自动（优先使用已填 Tavily / 内置网页搜索兜底）</option>
            <option value="brave">Brave Search API</option>
            <option value="serper">Serper (Google Search API)</option>
          </select>
          <label className="field-label" htmlFor="search-api-key">
            搜索 API Key（如 tvly-...，可选） {settings?.searchApiKey && <span><Check size={12} />已保存</span>}
          </label>
          <input id="search-api-key" type="password" autoComplete="off"
            placeholder={settings?.searchApiKey ? "留空保留已保存的 Tavily/搜索密钥" : "填入免费 Tavily Key (tvly-...) 效果最佳，留空则用内置搜索"}
            value={searchApiKey} onChange={(event) => setSearchApiKey(event.target.value)} disabled={busy} />
          <label className="field-label" htmlFor="our-role">我方角色与职责边界（查证建议用，可选）</label>
          <input id="our-role" maxLength={1000} value={ourRole}
            placeholder="例如：中方品牌方，仅负责内容与供货，不负责韩国清关与本地税务"
            onChange={(event) => setOurRole(event.target.value)} disabled={busy} />
          <p className="modal-note">选择云端 API 时，提问所需的工作记录片段会发送给该服务；联网查证只发送提炼后的必要关键词。</p>
          <p className="modal-note">
            <ShieldCheck size={14} />
            密钥由系统安全存储加密，不会写入代码或字幕。
            {busy && "请先暂停翻译，再修改设置。"}
            {settings && !settings.secureStorage && "系统安全存储不可用。"}
          </p>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <button
            className="primary full"
            disabled={
              !api ||
              busy ||
              saving ||
              (!aiOnly && !sonioxKey.trim() && !settings?.soniox && !settings?.trial) ||
              (aiProvider !== "trial" && !aiModel.trim()) ||
              (aiProvider !== "ollama" && aiProvider !== "trial" && (!aiBaseUrl.trim() || (!isLoopbackBaseUrl(aiBaseUrl) && !aiApiKey.trim() && !settings?.aiApiKey)))
            }
          >
            {saving ? "正在保存…" : "保存设置"}
          </button>
        </form>
      </section>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
