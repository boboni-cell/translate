export type AIProvider = "trial" | "ollama" | "compatible" | "anthropic";
export type SearchProvider = "auto" | "tavily" | "brave" | "serper";
export type VerifyDepth = "weak" | "medium" | "strong";
export type TranslationMode = "bilingual" | "transcribe" | "zh" | "ko" | "en" | "ja";
export type SessionMode = "live" | "record-only";

export interface AsrFixEntry {
  id: string;
  wrongVariants: string[];
  correctForm: string;
  note?: string;
}

export interface FixedTranslationEntry {
  id: string;
  source: string;
  target: string;
  kind?: "person" | "brand" | "term";
}

export interface SlangEntry {
  id: string;
  term: string;
  definition: string;
  example?: string;
}

export interface CustomGlossary {
  asrFixes: AsrFixEntry[];
  translations: FixedTranslationEntry[];
  slangs: SlangEntry[];
}

export interface MeetingBrief {
  folder?: string;
  topic: string;
  focusPoints: string[];
  extractedTerms: string[];
  ourEntity: string;
  ourBoundary: string;
  confirmed: boolean;
  autoVerify: boolean;
  /** "open" = 全网搜索；"brand" = 品牌方会议，只搜小红书、Naver、天猫/淘宝和品牌官网。 */
  sourceMode: SourceMode;
  /** 品牌名，用来自动查找官网。 */
  brandName: string;
  /** 品牌官网域名（例如 brand.co.kr），品牌方会议模式下才使用。 */
  brandDomains: string[];
  updatedAt: number;
}

export type SourceMode = "open" | "brand";
/** official = 官方依据（官网、平台规则、电商旗舰店等）；community = 市场口碑（达人笔记、博客、短视频）。 */
export type SourceRole = "official" | "community";
export interface ScopedSourceEntry {
  /** 卡片上显示的来源名，例如「小红书」「蒲公英」。 */
  label: string;
  /** 域名，包含其所有子域名，例如 xiaohongshu.com。 */
  domain: string;
  role: SourceRole;
}
export interface SourceScope {
  mode: SourceMode;
  brandName?: string;
  brandDomains: string[];
}

export interface HermesProfileSummary {
  id: string;
  label: string;
  provider: AIProvider;
  baseUrl: string;
  model: string;
  source: string;
}

export interface MagpieStatus {
  running: boolean;
  baseUrl: string;
  version?: string;
  models: string[];
  cliAvailable: boolean;
  pluginRegistered: boolean;
  bridgeConnected: boolean;
  bridgeModel?: string;
}

export interface MeetingExportUtterance {
  turnId: string;
  timestamp: number;
  original: string;
  translation?: string;
  sourceLanguage?: string;
  targetLanguage?: string;
  speaker?: string;
  speakerName?: string;
  asrFixed?: string[];
}

export interface MeetingExportCard {
  card: VerifyCardResult;
  followUps: VerifyFollowUpEntry[];
}

export interface MeetingExportInput {
  sessionKey: string;
  existingFolderPath?: string;
  startedAt?: number;
  brief?: MeetingBrief;
  ourRole?: string;
  verifyDepth?: VerifyDepth;
  utterances: MeetingExportUtterance[];
  cards: MeetingExportCard[];
  summary?: MeetingSummary;
  recordingSessionIds?: string[];
}

export interface MeetingExportResult {
  folderPath: string;
  meetingJsonPath: string;
  transcriptPath: string;
  cardsPath: string;
  summaryPath: string;
  utteranceCount: number;
  cardCount: number;
  sourceCount: number;
  copiedAudioCount: number;
}

export interface Settings {
  sonioxKey: string; role: string; terms: string;
  aiProvider: AIProvider; aiBaseUrl: string; aiModel: string; aiApiKey: string;
  searchProvider?: SearchProvider; searchApiKey?: string; ourRole?: string;
  verifyDepth?: VerifyDepth;
  customGlossary?: CustomGlossary;
  /** 品牌方会议模式可搜索的平台列表，用户可增删。 */
  scopedSources?: ScopedSourceEntry[];
}
export type VerifyCategory = "policy" | "price" | "knowledge" | "other";
export type VerifyStatus = "verified" | "unverified" | "needs_confirm" | "conflict";
export interface VerifySource {
  title: string;
  url: string;
  domain: string;
  snippet: string;
  official: boolean;
  /** 品牌方会议模式下的来源名（例如「小红书」）和类别，用于卡片标注与分组。 */
  sourceLabel?: string;
  sourceRole?: SourceRole;
  fetchedAt: number;
}
export interface VerifyPriceInfo {
  amount?: string;
  currency?: string;
  region?: string;
  spec?: string;
  date?: string;
  taxCondition?: string;
  verbalMention?: string;
}
export interface VerifyCardResult {
  id: string;
  turnId: string;
  timestamp: number;
  triggerOriginal: string;
  triggerTranslation?: string;
  category: VerifyCategory;
  status: VerifyStatus;
  depth?: VerifyDepth;
  autoTriggered?: boolean;
  speakerStatus?: string;
  tags: string[];
  searchQueries: string[];
  conclusionZh: string;
  conclusionKo: string;
  impactZh: string;
  impactKo: string;
  adviceZh: string;
  adviceKo: string;
  exceptionsZh?: string;
  exceptionsKo?: string;
  priceInfo?: VerifyPriceInfo;
  effectiveDate?: string;
  scope?: string;
  sources: VerifySource[];
  /** 生成这张卡时使用的搜索来源范围，追问时沿用。 */
  sourceScope?: SourceScope;
  /** 品牌方会议模式下，达人/用户内容的市场口碑小结（不作为核实依据）。 */
  communityZh?: string;
  communityKo?: string;
  /** 限定来源内没有检索到任何结果。 */
  scopeEmpty?: boolean;
  model: string;
  createdAt: number;
}
export interface VerifyRequest {
  turnId: string;
  timestamp: number;
  original: string;
  translation?: string;
  recentContext?: string;
  ourRole?: string;
  depth?: VerifyDepth;
  speakerStatus?: string;
  autoTriggered?: boolean;
  preplannedCategory?: VerifyCategory;
  preplannedQueries?: string[];
  meetingBrief?: Pick<MeetingBrief, "topic" | "focusPoints" | "ourEntity" | "ourBoundary">;
  sourceScope?: SourceScope;
}
export interface AutoVerifyGateRequest {
  turnId: string;
  original: string;
  translation?: string;
  recentContext?: string;
  speakerStatus?: string;
  brief: Pick<MeetingBrief, "topic" | "focusPoints" | "ourEntity" | "ourBoundary">;
  checkedTopics: string[];
}
export interface AutoVerifyGateResponse {
  shouldVerify: boolean;
  reason: string;
  category?: VerifyCategory;
  topicKey?: string;
  queries?: string[];
}
export interface VerifyFollowUpEntry {
  question: string;
  answerZh?: string;
  answerKo?: string;
}
export interface VerifyFollowUpRequest {
  card: VerifyCardResult;
  question: string;
  ourRole?: string;
  history?: VerifyFollowUpEntry[];
  forceSearch?: boolean;
}
export interface VerifyFollowUpResponse {
  answerZh: string;
  answerKo: string;
  searchedAgain: boolean;
  searchQueries: string[];
  addedSources: VerifySource[];
  model: string;
}
export interface PureRecordingEntry {
  id: string;
  createdAt: number;
  durationSec: number;
  sizeBytes: number;
  folderPath: string;
  audioPath: string;
  summaryPath?: string;
  transcriptPath?: string;
  transcript?: string;
  summary?: MeetingSummary;
  summaryModel?: string;
  summaryCreatedAt?: number;
}
export interface PureRecordingMinutesPlan {
  localTranscriptionAvailable: boolean;
  willUploadAudio: boolean;
  willUploadTranscript: boolean;
  modelName: string;
  provider: AIProvider;
  notice: string;
}
export interface SavedSessionSummary {
  id: string;
  kind: "meeting-folder" | "pure-recording" | "live-archive";
  title: string;
  createdAt: number;
  updatedAt: number;
  utteranceCount: number;
  cardCount: number;
  hasSummary: boolean;
  hasAudio: boolean;
  durationSec?: number;
  folderPath?: string;
}
export interface LoadedSessionData {
  id: string;
  kind: "meeting-folder" | "pure-recording" | "live-archive";
  title: string;
  startedAt: number;
  folderPath?: string;
  utterances: {
    id: string;
    original: string;
    translation?: string;
    timestamp: number;
    sourceLanguage?: string;
    targetLanguage?: string;
    speaker?: string;
    speakerName?: string;
    asrFixed?: string[];
  }[];
  cards: {
    card: VerifyCardResult;
    followUps: VerifyFollowUpEntry[];
  }[];
  summary?: MeetingSummary;
}
export interface PersistedWorkspaceState {
  version: 1;
  sessionKey: string;
  sessionMode: SessionMode;
  sourceLanguage?: TranslationMode;
  startedAt?: number;
  exportedFolderPath?: string;
  utterances: LoadedSessionData["utterances"];
  cards: LoadedSessionData["cards"];
  summary?: MeetingSummary;
  savedAt: number;
}
export interface WorkSection { title: string; content: string; }
export interface WorkContext { folder: string; source: string; modifiedAt: number; sections: WorkSection[]; recentSources: string[]; visuals?: { source: string; mimeType: "image/jpeg"; data: string }[]; }
export interface LocalModelStatus { available: boolean; model: string; message: string; }
export interface WorkAnalysis { overview: string; completed: string[]; decisions: string[]; risks: string[]; nextSteps: string[]; needsConfirmation: string[]; source: string; }
export type WorkIndexDetails = {
  modelRead: number; partial: number; skipped: number;
  skippedFormats: { format: string; count: number }[];
  issues: { source: string; reason: string }[];
};
export type WorkIndexStatus = {
  state: "indexing" | "ready" | "error"; done: number; total: number; unreadable: number; message?: string; details?: WorkIndexDetails; usingModel?: boolean;
};
export type MeetingSummaryMode = "live" | "final";
export type MeetingSummary = { sections: { title: string; items: string[] }[] };
export interface WorkAnswer { answer: string; source: string; model: string; ko?: string; zh?: string; citation?: string; }
export interface AIModelQuery { aiProvider: AIProvider; aiBaseUrl: string; aiApiKey: string; }
export interface GlossarySuggestion { source: string; target: string; evidence: string; offset: number; }
export interface RecordingReview {
  speakers: { number: string; excerpt: string; sampleCount: number; name?: string }[];
  glossary: { state: "pending" | "ready" | "error"; suggestions: GlossarySuggestion[]; message?: string };
}
export interface SettingsStatus {
  soniox: boolean; trial?: boolean; secureStorage: boolean; role: string; terms: string; voiceprint: boolean; workSource?: string; workIndex?: WorkIndexStatus; workIndexRevision?: number;
  aiProvider: AIProvider; aiBaseUrl: string; aiModel: string; aiApiKey: boolean;
  searchProvider?: SearchProvider; searchApiKey?: boolean; ourRole?: string;
  verifyDepth?: VerifyDepth;
  customGlossary?: CustomGlossary;
  scopedSources?: ScopedSourceEntry[];
  hermesAvailable?: boolean;
}
export type SessionEvent =
  | {
      type: "status";
      state: "connecting" | "listening" | "paused" | "error";
      message?: string;
    }
  | { type: "interim"; text: string }
  | { type: "turn"; id: string; original: string; timestamp: number; final: boolean; translation?: string; sourceLanguage?: string; targetLanguage?: string; speaker?: string; asrFixed?: string[] }
  | { type: "speaker-match"; turnId: string; name: string }
  | { type: "speaker-error" }
  | { type: "recording-review"; sessionId: string; review: RecordingReview }
  | { type: "answer-progress"; requestId: string; answer: WorkAnswer }
  | { type: "work-index"; folder: string; revision: number; index?: WorkIndexStatus }
  | { type: "settings-updated"; settings: SettingsStatus }
  | { type: "pure-minutes-progress"; recordingId: string; stage: "transcribing" | "summarizing" | "done" | "error"; message: string }
  | {
      type: "segment";
      id: string;
      original: string;
      timestamp: number;
      confidence: number;
      sourceLanguage?: string;
    }
  | { type: "translation"; id: string; text: string; latency: number }
  | { type: "translation-error"; id: string; message: string };
export interface DesktopAPI {
  settings: () => Promise<SettingsStatus>;
  saveSettings: (settings: Settings) => Promise<SettingsStatus>;
  openEnvFile: () => Promise<string>;
  start: (sampleRate: number, consent: boolean, mode?: TranslationMode, recording?: boolean) => Promise<string>;
  openRecords: () => Promise<string>;
  openFolderPath?: (folderPath: string) => Promise<string>;
  openExternalUrl?: (url: string) => Promise<void>;
  archiveRecording: (data: ArrayBuffer, sessionId?: string) => Promise<string>;
  recordingHistory: () => Promise<{ sessionId: string; timestamp: number; review: RecordingReview }[]>;
  speakerSample: (sessionId: string, number: string, index: number) => Promise<ArrayBuffer>;
  confirmSpeaker: (sessionId: string, number: string, name: string) => Promise<void>;
  savedSpeakers: () => Promise<string[]>;
  deleteSpeaker: (name: string) => Promise<void>;
  retryGlossary: (sessionId: string) => Promise<void>;
  applyGlossary: (sessionId: string, indexes: number[]) => Promise<SettingsStatus>;
  saveRecording: (data: ArrayBuffer) => Promise<boolean>;
  enrollVoiceprint: (samples: ArrayBuffer[], sampleRate: number) => Promise<SettingsStatus>;
  deleteVoiceprint: () => Promise<SettingsStatus>;
  chooseWorkSource: () => Promise<SettingsStatus>;
  disconnectWorkSource: () => Promise<SettingsStatus>;
  refreshWorkIndex: () => Promise<void>;
  readWorkContext: () => Promise<WorkContext>;
  localModelStatus: () => Promise<LocalModelStatus>;
  analyzeWorkContext: () => Promise<WorkAnalysis>;
  askWorkContext: (question: string, requestId?: string, history?: string) => Promise<WorkAnswer>;
  askConversation: (transcript: string, question?: string, translation?: string, requestId?: string, history?: string) => Promise<WorkAnswer>;
  warmAnswer: () => Promise<void>;
  cancelAnswer: (requestId: string) => Promise<void>;
  summarizeMeeting: (transcript: string, mode: MeetingSummaryMode) => Promise<MeetingSummary>;
  listAIModels: (query: AIModelQuery) => Promise<string[]>;
  listHermesProfiles?: () => Promise<HermesProfileSummary[]>;
  applyHermesProfile?: (profileId: string) => Promise<SettingsStatus>;
  magpieStatus?: () => Promise<MagpieStatus>;
  registerMagpieAgent?: () => Promise<MagpieStatus>;
  exportMeetingSession?: (input: MeetingExportInput) => Promise<MeetingExportResult>;
  importGlossaryMarkdown?: () => Promise<{ fileName: string; content: string } | null>;
  getMeetingBrief?: () => Promise<MeetingBrief>;
  saveMeetingBrief?: (brief: MeetingBrief) => Promise<MeetingBrief>;
  extractMeetingBrief?: () => Promise<MeetingBrief>;
  findBrandOfficialSites?: (brandName: string) => Promise<string[]>;
  saveScopedSources?: (sources: ScopedSourceEntry[]) => Promise<SettingsStatus>;
  gateAutoVerify?: (input: AutoVerifyGateRequest) => Promise<AutoVerifyGateResponse>;
  verifyUtterance?: (input: VerifyRequest) => Promise<VerifyCardResult>;
  followUpVerification?: (input: VerifyFollowUpRequest) => Promise<VerifyFollowUpResponse>;
  pureRecordingStart?: () => Promise<{ id: string; folderPath: string; audioPath: string }>;
  pureRecordingChunk?: (id: string, chunk: ArrayBuffer) => Promise<void>;
  pureRecordingStop?: (id: string, durationSec: number) => Promise<PureRecordingEntry>;
  pureRecordingList?: () => Promise<PureRecordingEntry[]>;
  pureRecordingAudio?: (id: string) => Promise<ArrayBuffer>;
  pureRecordingMinutesPlan?: (id: string) => Promise<PureRecordingMinutesPlan>;
  pureRecordingTranscribe?: (id: string) => Promise<PureRecordingEntry>;
  pureRecordingGenerateMinutes?: (id: string, allowCloudUpload: boolean) => Promise<PureRecordingEntry>;
  listSavedSessions?: () => Promise<SavedSessionSummary[]>;
  loadSavedSession?: (id: string) => Promise<LoadedSessionData>;
  getLastWorkspaceState?: () => Promise<PersistedWorkspaceState | null>;
  saveLastWorkspaceState?: (state: PersistedWorkspaceState) => Promise<void>;
  audio: (frame: ArrayBuffer) => void;
  pause: () => Promise<void>;
  clear: () => Promise<void>;
  onEvent: (listener: (event: SessionEvent) => void) => () => void;
}
