import { useEffect, useState } from "react";
import type { DesktopAPI, RecordingReview, SettingsStatus } from "../electron/types";
import { microphoneError } from "./audio";

export function RecordingReviewPanel({ sessionId, api, review, busy, updated }: {
  sessionId: string; api: DesktopAPI; review: RecordingReview; busy: boolean;
  updated: (settings: SettingsStatus) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const { glossary } = review;
  const indexes = glossary.suggestions.flatMap((item, index) => selected.has(item.source) ? [index] : []);

  async function saveTerms() {
    setWorking(true);
    setError("");
    try {
      updated(await api.applyGlossary(sessionId, indexes));
      setSelected(new Set());
    } catch (err) { setError(microphoneError(err)); }
    finally { setWorking(false); }
  }

  return <div className="recording-review">
    <h3>说话人</h3>
    {review.speakers.length === 0 && <p>这段录音暂无可分辨的说话人。</p>}
    {review.speakers.map((speaker) => <SpeakerConfirmation key={speaker.number} sessionId={sessionId}
      speaker={speaker} api={api} busy={busy} />)}
    <h3>词汇复盘</h3>
    {glossary.state === "pending" && <p role="status">正在本机复听并核对词条…</p>}
    {glossary.state === "error" && <>
      <p role="alert">{glossary.message}</p>
      <button onClick={() => void api.retryGlossary(sessionId).catch((err) => setError(microphoneError(err)))}>重试复盘</button>
    </>}
    {glossary.state === "ready" && glossary.suggestions.length === 0 && <p>暂无待确认的新译法。</p>}
    {glossary.suggestions.map((item) => <label className="glossary-review-item" key={item.source}>
      <input type="checkbox" checked={selected.has(item.source)} onChange={(event) => {
        const checked = event.target.checked;
        setSelected((previous) => {
          const next = new Set(previous);
          if (checked) next.add(item.source);
          else next.delete(item.source);
          return next;
        });
      }} />
      <span><strong>{item.source} → {item.target}</strong><small>{item.evidence}</small></span>
    </label>)}
    {glossary.suggestions.length > 0 && <button disabled={busy || working || !indexes.length} onClick={() => void saveTerms()}>
      {working ? "正在更新…" : "更新选中词条"}
    </button>}
    {error && <p role="alert" className="form-error">{error}</p>}
  </div>;
}

function SpeakerConfirmation({ sessionId, speaker, api, busy }: {
  sessionId: string; speaker: RecordingReview["speakers"][number]; api: DesktopAPI; busy: boolean;
}) {
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [preview, setPreview] = useState<{ url: string; index: number }>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  async function listen(index: number) {
    setError("");
    try {
      const data = await api.speakerSample(sessionId, speaker.number, index);
      setPreview({ url: URL.createObjectURL(new Blob([data], { type: "audio/wav" })), index });
    } catch (err) { setError(microphoneError(err)); }
  }
  async function save() {
    setWorking(true);
    setError("");
    try { await api.confirmSpeaker(sessionId, speaker.number, name); }
    catch (err) { setError(microphoneError(err)); }
    finally { setWorking(false); }
  }
  return <div className="speaker-review-item">
    <strong>说话人 {speaker.number}{speaker.name ? ` · ${speaker.name} · 已保存` : ""}</strong>
    <p>{speaker.excerpt}</p>
    {!speaker.name && <>
      <div className="speaker-review-actions">
        {Array.from({ length: speaker.sampleCount }, (_, index) => <button type="button" key={index}
          onClick={() => void listen(index)}>试听 {index + 1}</button>)}
      </div>
      {preview && <audio key={preview.url} src={preview.url} aria-label={`样本 ${preview.index + 1}`} controls autoPlay />}
      {speaker.sampleCount === 3 ? <>
        <label>姓名或代号 <input maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
          我已确认身份，并已获得此人同意保存声纹</label>
        <button disabled={busy || working || !consent || !name.trim()} onClick={() => void save()}>
          {working ? "生成声纹中…" : "保存此人声纹"}
        </button>
      </> : <small>清晰样本不足（{speaker.sampleCount}/3），保留说话人编号。</small>}
    </>}
    {error && <p role="alert" className="form-error">{error}</p>}
  </div>;
}
