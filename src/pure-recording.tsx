import React, { useEffect, useState } from "react";
import {
  BrainCircuit,
  FileText,
  FolderOpen,
  Mic,
  Play,
  ShieldCheck,
  Sparkles,
  Volume2,
} from "lucide-react";
import type {
  DesktopAPI,
  MeetingSummary,
  PureRecordingEntry,
  PureRecordingMinutesPlan,
} from "../electron/types";
import { microphoneError } from "./audio";

function formatDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function PureRecordingStudio({
  api,
  recording,
  seconds,
  level,
  entries,
  progressById,
  onEntriesChange,
  onViewSummary,
  onOpenInWorkspace,
}: {
  api?: DesktopAPI;
  recording: boolean;
  seconds: number;
  level: number;
  entries: PureRecordingEntry[];
  progressById: Record<string, { stage: string; message: string }>;
  onEntriesChange: (next: PureRecordingEntry[]) => void;
  onViewSummary: (summary: MeetingSummary, title: string, transcript?: string) => void;
  onOpenInWorkspace?: (entry: PureRecordingEntry) => void;
}) {
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const [loadingAudio, setLoadingAudio] = useState<string>("");
  const [generatingId, setGeneratingId] = useState<string>("");
  const [transcribingId, setTranscribingId] = useState<string>("");
  const [pendingConfirm, setPendingConfirm] = useState<{
    entry: PureRecordingEntry;
    plan: PureRecordingMinutesPlan;
  } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    return () => {
      Object.values(audioUrls).forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  async function loadAudio(id: string) {
    if (!api?.pureRecordingAudio || audioUrls[id]) return;
    setLoadingAudio(id);
    setError("");
    try {
      const data = await api.pureRecordingAudio(id);
      const url = URL.createObjectURL(new Blob([data], { type: "audio/webm" }));
      setAudioUrls((prev) => ({ ...prev, [id]: url }));
    } catch (err) {
      setError(microphoneError(err));
    } finally {
      setLoadingAudio("");
    }
  }

  async function requestGenerateMinutes(entry: PureRecordingEntry) {
    if (!api?.pureRecordingMinutesPlan || !api?.pureRecordingGenerateMinutes || generatingId) return;
    setError("");
    try {
      const plan = await api.pureRecordingMinutesPlan(entry.id);
      if (!plan.localTranscriptionAvailable) {
        setError(plan.notice);
        return;
      }
      if (plan.willUploadAudio || plan.willUploadTranscript) {
        setPendingConfirm({ entry, plan });
        return;
      }
      await runGenerateMinutes(entry, false);
    } catch (err) {
      setError(microphoneError(err));
    }
  }

  async function runGenerateMinutes(entry: PureRecordingEntry, allowCloudUpload: boolean) {
    if (!api?.pureRecordingGenerateMinutes) return;
    setPendingConfirm(null);
    setGeneratingId(entry.id);
    setError("");
    try {
      const updated = await api.pureRecordingGenerateMinutes(entry.id, allowCloudUpload);
      onEntriesChange(entries.map((item) => (item.id === updated.id ? updated : item)));
      if (updated.summary) {
        const label = new Date(updated.createdAt).toLocaleString("zh-CN", { hour12: false });
        onViewSummary(updated.summary, `纯录音纪要 · ${label}`, updated.transcript);
      }
    } catch (err) {
      setError(microphoneError(err));
    } finally {
      setGeneratingId("");
    }
  }

  async function runOpenForVerify(entry: PureRecordingEntry) {
    if (!onOpenInWorkspace) return;
    if (entry.transcript?.trim()) {
      onOpenInWorkspace(entry);
      return;
    }
    if (!api?.pureRecordingTranscribe || generatingId || transcribingId) return;
    setTranscribingId(entry.id);
    setError("");
    try {
      const updated = await api.pureRecordingTranscribe(entry.id);
      onEntriesChange(entries.map((item) => (item.id === updated.id ? updated : item)));
      onOpenInWorkspace(updated);
    } catch (err) {
      setError(microphoneError(err));
    } finally {
      setTranscribingId("");
    }
  }

  return (
    <div className="pure-studio">
      <div className={`pure-hero${recording ? " is-recording" : ""}`}>
        <div className="pure-hero-icon" aria-hidden="true">
          <Mic size={22} />
        </div>
        <div className="pure-hero-copy">
          <div className="pure-hero-title-row">
            <h2>{recording ? "正在本地纯录音" : "离线录音与会后复盘（支持取证、AI 建议与纪要）"}</h2>
            <span className={`v-tag ${recording ? "unverified" : "knowledge"}`}>
              {recording ? `录制中 · ${formatDuration(seconds)}` : "零实时上传"}
            </span>
          </div>
          <p>
            {recording
              ? "音频正实时分片写入本机磁盘，不连转写服务。结束后可一键生成会议纪要，或载入主界面进行联网取证与 AI 建议。如需会中实时转写+取证+AI建议，请用顶部「实时听译 → 仅转写（同语会议）」。"
              : "录音仅存本机文件夹，会后可离线转写并载入主界面做联网取证、AI 回答建议和会议纪要。如果希望开会同时实时转写+取证+AI建议（不翻译），请切换顶部「实时听译」并选择「仅转写（同语会议）」。"}
          </p>
          {recording && (
            <div className="pure-live-meter" aria-label="实时音量">
              <Volume2 size={13} />
              <div className="pure-live-bars">
                {Array.from({ length: 24 }, (_, idx) => (
                  <i key={idx} className={level * 120 > idx * 2 ? "lit" : ""} />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="notice error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {pendingConfirm && (
        <div className="pure-confirm-card" role="alertdialog" aria-labelledby="pure-upload-title">
          <div className="pure-confirm-head">
            <ShieldCheck size={16} />
            <strong id="pure-upload-title">生成纪要前的数据处理确认</strong>
          </div>
          <p>{pendingConfirm.plan.notice}</p>
          <div className="pure-confirm-actions">
            <button type="button" onClick={() => setPendingConfirm(null)}>
              取消
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => void runGenerateMinutes(pendingConfirm.entry, true)}
            >
              确认并生成会议纪要
            </button>
          </div>
        </div>
      )}

      <section className="pure-list-section" aria-label="本机纯录音记录">
        <div className="pure-list-head">
          <strong>本机纯录音记录（{entries.length}）</strong>
          <span>每场独立保存在「文稿/听译记录」</span>
        </div>

        {entries.length === 0 ? (
          <div className="pure-empty-list">
            <p>还没有纯录音记录。确认麦克风后点击下方「开始录音」即可开始。</p>
          </div>
        ) : (
          <div className="pure-list">
            {entries.map((entry) => {
              const progress = progressById[entry.id];
              const isWorking = generatingId === entry.id || transcribingId === entry.id;
              const dateLabel = new Date(entry.createdAt).toLocaleString("zh-CN", { hour12: false });
              return (
                <article key={entry.id} className="pure-record-card">
                  <div className="pure-record-top">
                    <div className="pure-record-meta">
                      <strong>{dateLabel}</strong>
                      <span>
                        时长 {formatDuration(entry.durationSec)} · {formatSize(entry.sizeBytes)}
                      </span>
                    </div>
                    <span className={`v-tag ${entry.summary ? "verified" : "needs-confirm"}`}>
                      {entry.summary ? "已生成纪要" : "待生成纪要"}
                    </span>
                  </div>

                  {audioUrls[entry.id] && (
                    <audio controls src={audioUrls[entry.id]} className="pure-audio-player" />
                  )}

                  {isWorking && progress && (
                    <div className="pure-progress" role="status">
                      <Sparkles size={13} />
                      <span>{progress.message}</span>
                    </div>
                  )}

                  <div className="pure-record-actions">
                    {!audioUrls[entry.id] && (
                      <button
                        type="button"
                        className="tool-btn"
                        disabled={!api?.pureRecordingAudio || loadingAudio === entry.id}
                        onClick={() => void loadAudio(entry.id)}
                      >
                        <Play size={12} />
                        <span>{loadingAudio === entry.id ? "加载音频…" : "试听录音"}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="ai-assist-button"
                      disabled={!api?.pureRecordingGenerateMinutes || !!generatingId || !!transcribingId || recording}
                      onClick={() => void requestGenerateMinutes(entry)}
                    >
                      <Sparkles size={13} />
                      <span>
                        {generatingId === entry.id
                          ? "生成中…"
                          : entry.summary
                            ? "重新生成纪要"
                            : "生成会议纪要"}
                      </span>
                    </button>
                    {onOpenInWorkspace && (
                      <button
                        type="button"
                        className="tool-btn"
                        disabled={!!generatingId || !!transcribingId || recording}
                        onClick={() => void runOpenForVerify(entry)}
                      >
                        <BrainCircuit size={13} />
                        <span>
                          {transcribingId === entry.id
                            ? "转写中…"
                            : entry.transcript
                              ? "载入主界面（取证 & AI建议）"
                              : "转写并取证 / AI建议"}
                        </span>
                      </button>
                    )}
                    {entry.summary && (
                      <button
                        type="button"
                        className="tool-btn"
                        onClick={() =>
                          onViewSummary(entry.summary!, `纯录音纪要 · ${dateLabel}`, entry.transcript)
                        }
                      >
                        <FileText size={13} />
                        <span>查看纪要</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="tool-btn"
                      disabled={!api?.openFolderPath}
                      onClick={() => void api?.openFolderPath?.(entry.folderPath)}
                    >
                      <FolderOpen size={13} />
                      <span>打开文件夹</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
