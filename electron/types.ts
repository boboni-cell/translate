export type AIProvider = "ollama" | "compatible" | "anthropic";
export type TranslationMode = "bilingual" | "zh" | "ko" | "en" | "ja";
export interface Settings {
  sonioxKey: string; role: string; terms: string;
  aiProvider: AIProvider; aiBaseUrl: string; aiModel: string; aiApiKey: string;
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
}
export type SessionEvent =
  | {
      type: "status";
      state: "connecting" | "listening" | "paused" | "error";
      message?: string;
    }
  | { type: "interim"; text: string }
  | { type: "turn"; id: string; original: string; timestamp: number; final: boolean; translation?: string; sourceLanguage?: string; targetLanguage?: string; speaker?: string }
  | { type: "speaker-match"; turnId: string; name: string }
  | { type: "speaker-error" }
  | { type: "recording-review"; sessionId: string; review: RecordingReview }
  | { type: "answer-progress"; requestId: string; answer: WorkAnswer }
  | { type: "work-index"; folder: string; revision: number; index?: WorkIndexStatus }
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
  audio: (frame: ArrayBuffer) => void;
  pause: () => Promise<void>;
  clear: () => Promise<void>;
  onEvent: (listener: (event: SessionEvent) => void) => () => void;
}
