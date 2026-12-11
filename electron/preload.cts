import { contextBridge, ipcRenderer } from "electron";
import type { AIModelQuery, DesktopAPI, SessionEvent, Settings } from "./types.js";
const api: DesktopAPI = {
  settings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (settings: Settings) =>
    ipcRenderer.invoke("settings:save", settings),
  openEnvFile: () => ipcRenderer.invoke("settings:open-env"),
  start: (sampleRate, consent, sourceLanguage, recording) =>
    ipcRenderer.invoke("session:start", sampleRate, consent, sourceLanguage, recording),
  openRecords: () => ipcRenderer.invoke("records:open"),
  openFolderPath: (folderPath) => ipcRenderer.invoke("records:open-folder", folderPath),
  openExternalUrl: (url) => ipcRenderer.invoke("external:open", url),
  verifyUtterance: (input) => ipcRenderer.invoke("verify:utterance", input),
  followUpVerification: (input) => ipcRenderer.invoke("verify:follow-up", input),
  pureRecordingStart: () => ipcRenderer.invoke("pure-recording:start"),
  pureRecordingChunk: (id, chunk) => ipcRenderer.invoke("pure-recording:chunk", id, chunk),
  pureRecordingStop: (id, durationSec) => ipcRenderer.invoke("pure-recording:stop", id, durationSec),
  pureRecordingList: () => ipcRenderer.invoke("pure-recording:list"),
  pureRecordingAudio: (id) => ipcRenderer.invoke("pure-recording:audio", id),
  pureRecordingMinutesPlan: (id) => ipcRenderer.invoke("pure-recording:minutes-plan", id),
  pureRecordingGenerateMinutes: (id, allowCloudUpload) => ipcRenderer.invoke("pure-recording:generate-minutes", id, allowCloudUpload),
  archiveRecording: (data, sessionId) => ipcRenderer.invoke("recording:archive", data, sessionId),
  recordingHistory: () => ipcRenderer.invoke("recording:history"),
  speakerSample: (sessionId, number, index) => ipcRenderer.invoke("recording:speaker-sample", sessionId, number, index),
  confirmSpeaker: (sessionId, number, name) => ipcRenderer.invoke("recording:confirm-speaker", sessionId, number, name),
  savedSpeakers: () => ipcRenderer.invoke("voiceprint:list-speakers"),
  deleteSpeaker: (name) => ipcRenderer.invoke("voiceprint:delete-speaker", name),
  retryGlossary: (sessionId) => ipcRenderer.invoke("recording:retry-glossary", sessionId),
  applyGlossary: (sessionId, indexes) => ipcRenderer.invoke("recording:apply-glossary", sessionId, indexes),
  saveRecording: (data) => ipcRenderer.invoke("recording:save", data),
  enrollVoiceprint: (samples, sampleRate) => ipcRenderer.invoke("voiceprint:enroll", samples, sampleRate),
  deleteVoiceprint: () => ipcRenderer.invoke("voiceprint:delete"),
  chooseWorkSource: () => ipcRenderer.invoke("work-source:choose"),
  disconnectWorkSource: () => ipcRenderer.invoke("work-source:disconnect"),
  refreshWorkIndex: () => ipcRenderer.invoke("work-source:refresh"),
  readWorkContext: () => ipcRenderer.invoke("work-source:read"),
  localModelStatus: () => ipcRenderer.invoke("local-model:status"),
  analyzeWorkContext: () => ipcRenderer.invoke("local-model:analyze-work"),
  askWorkContext: (question, requestId, history) => ipcRenderer.invoke("ai:ask-work", question, requestId, history),
  askConversation: (transcript, question, translation, requestId, history) => ipcRenderer.invoke("ai:ask-conversation", transcript, question, translation, requestId, history),
  warmAnswer: () => ipcRenderer.invoke("ai:warm-answer"),
  cancelAnswer: (requestId) => ipcRenderer.invoke("ai:cancel-answer", requestId),
  summarizeMeeting: (transcript, mode) => ipcRenderer.invoke("ai:summarize-meeting", transcript, mode),
  listAIModels: (query: AIModelQuery) => ipcRenderer.invoke("ai:list-models", query),
  audio: (frame) => ipcRenderer.send("session:audio", frame),
  pause: () => ipcRenderer.invoke("session:pause"),
  clear: () => ipcRenderer.invoke("session:clear"),
  onEvent: (listener) => {
    const handler = (_: unknown, event: SessionEvent) => listener(event);
    ipcRenderer.on("session:event", handler);
    return () => ipcRenderer.removeListener("session:event", handler);
  },
};
contextBridge.exposeInMainWorld("desktop", api);
