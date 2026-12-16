import { createWriteStream, type WriteStream } from "node:fs";
import { access, mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { summarizeMeeting } from "./ai.js";
import { transcribeRecording } from "./work-files.js";
import type {
  MeetingSummary,
  PureRecordingEntry,
  PureRecordingMinutesPlan,
  Settings,
} from "./types.js";

type ActiveRecording = {
  id: string;
  createdAt: number;
  folderPath: string;
  audioPath: string;
  stream: WriteStream;
  sizeBytes: number;
  queue: Promise<void>;
};

const activeRecordings = new Map<string, ActiveRecording>();

function folderStamp(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function formatSummaryMarkdown(entry: PureRecordingEntry, summary: MeetingSummary): string {
  const created = new Date(entry.createdAt).toLocaleString("zh-CN", { hour12: false });
  const mins = Math.floor(entry.durationSec / 60);
  const secs = Math.floor(entry.durationSec % 60);
  const lines = [
    `# 会议纪要（纯录音）`,
    "",
    `- 录制时间：${created}`,
    `- 录音时长：${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`,
    `- 音频文件：${path.basename(entry.audioPath)}`,
    entry.summaryModel ? `- 生成模型：${entry.summaryModel}` : "",
    "",
  ].filter((line) => line !== "");
  for (const section of summary.sections) {
    lines.push(`## ${section.title}`, "");
    if (section.items.length) {
      for (const item of section.items) lines.push(`- ${item}`);
    } else {
      lines.push("- 暂无");
    }
    lines.push("");
  }
  return lines.join("\n");
}

async function hasLocalFfmpeg(): Promise<boolean> {
  for (const root of ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]) {
    try {
      await access(path.join(root, "ffmpeg"));
      return true;
    } catch {
      // continue searching
    }
  }
  return false;
}

export async function startPureRecording(recordsRoot: string): Promise<{ id: string; folderPath: string; audioPath: string }> {
  const id = randomUUID();
  const createdAt = Date.now();
  const folderName = `纯录音-${folderStamp(new Date(createdAt))}-${id.slice(0, 8)}`;
  const folderPath = path.join(recordsRoot, folderName);
  await mkdir(folderPath, { recursive: true, mode: 0o700 });
  const audioPath = path.join(folderPath, "recording.webm");
  const stream = createWriteStream(audioPath, { flags: "w", mode: 0o600 });
  const entry: ActiveRecording = {
    id,
    createdAt,
    folderPath,
    audioPath,
    stream,
    sizeBytes: 0,
    queue: Promise.resolve(),
  };
  activeRecordings.set(id, entry);
  return { id, folderPath, audioPath };
}

export async function appendPureRecordingChunk(id: string, data: ArrayBuffer): Promise<void> {
  const rec = activeRecordings.get(id);
  if (!rec) throw new Error("当前录音会话已结束或不存在。");
  if (!data.byteLength) return;
  const buffer = Buffer.from(data);
  rec.sizeBytes += buffer.byteLength;
  rec.queue = rec.queue.then(() => new Promise<void>((resolve, reject) => {
    if (!rec.stream.write(buffer, (err) => (err ? reject(err) : resolve()))) {
      rec.stream.once("drain", () => resolve());
    }
  }));
  await rec.queue;
}

async function writeMetadata(folderPath: string, entry: PureRecordingEntry) {
  const metaPath = path.join(folderPath, "meeting.json");
  const tmp = `${metaPath}.tmp`;
  await writeFile(tmp, JSON.stringify({ version: 1, mode: "record-only", ...entry }, null, 2), { mode: 0o600 });
  await rename(tmp, metaPath);
}

export async function stopPureRecording(id: string, durationSec: number): Promise<PureRecordingEntry> {
  const rec = activeRecordings.get(id);
  if (!rec) throw new Error("当前录音会话不存在。");
  activeRecordings.delete(id);
  await rec.queue.catch(() => {});
  await new Promise<void>((resolve, reject) => {
    rec.stream.end((err?: Error | null) => (err ? reject(err) : resolve()));
  });
  const fileStat = await stat(rec.audioPath).catch(() => undefined);
  const entry: PureRecordingEntry = {
    id: rec.id,
    createdAt: rec.createdAt,
    durationSec: Math.max(0, Math.round(durationSec)),
    sizeBytes: fileStat?.size ?? rec.sizeBytes,
    folderPath: rec.folderPath,
    audioPath: rec.audioPath,
  };
  await writeMetadata(rec.folderPath, entry);
  return entry;
}

export async function abortActivePureRecordings() {
  for (const [id, rec] of activeRecordings) {
    activeRecordings.delete(id);
    rec.stream.end();
  }
}

export async function listPureRecordings(recordsRoot: string): Promise<PureRecordingEntry[]> {
  const items = await readdir(recordsRoot, { withFileTypes: true }).catch(() => []);
  const results: PureRecordingEntry[] = [];
  for (const item of items) {
    if (!item.isDirectory() || !item.name.startsWith("纯录音-")) continue;
    const folderPath = path.join(recordsRoot, item.name);
    const metaPath = path.join(folderPath, "meeting.json");
    try {
      const parsed = JSON.parse(await readFile(metaPath, "utf8")) as PureRecordingEntry & { version?: number; mode?: string };
      if (parsed.mode !== "record-only" || typeof parsed.id !== "string" || typeof parsed.audioPath !== "string") continue;
      results.push({
        id: parsed.id,
        createdAt: parsed.createdAt,
        durationSec: parsed.durationSec ?? 0,
        sizeBytes: parsed.sizeBytes ?? 0,
        folderPath,
        audioPath: path.join(folderPath, path.basename(parsed.audioPath)),
        summaryPath: parsed.summaryPath ? path.join(folderPath, path.basename(parsed.summaryPath)) : undefined,
        transcriptPath: parsed.transcriptPath ? path.join(folderPath, path.basename(parsed.transcriptPath)) : undefined,
        transcript: parsed.transcript,
        summary: parsed.summary,
        summaryModel: parsed.summaryModel,
        summaryCreatedAt: parsed.summaryCreatedAt,
      });
    } catch {
      // Ignore incomplete folders without valid metadata.
    }
  }
  return results.sort((a, b) => b.createdAt - a.createdAt);
}

export async function findPureRecording(recordsRoot: string, id: string): Promise<PureRecordingEntry> {
  const list = await listPureRecordings(recordsRoot);
  const found = list.find((item) => item.id === id);
  if (!found) throw new Error("找不到该录音记录。");
  return found;
}

export async function readPureRecordingAudio(recordsRoot: string, id: string): Promise<ArrayBuffer> {
  const entry = await findPureRecording(recordsRoot, id);
  const bytes = await readFile(entry.audioPath);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

export async function planPureRecordingMinutes(settings: Settings): Promise<PureRecordingMinutesPlan> {
  const localFfmpeg = await hasLocalFfmpeg();
  const isCloudAI = settings.aiProvider !== "ollama";
  const willUploadAudio = false;
  const willUploadTranscript = isCloudAI;

  let notice: string;
  if (!localFfmpeg) {
    notice = "未检测到本机 FFmpeg，无法在本地离线解码录音。请先在本机安装 FFmpeg（如 brew install ffmpeg）后再生成纪要；音频不会被静默上传。";
  } else if (isCloudAI) {
    notice = `将先在本机离线转写录音（音频不上传），再把转写后的文字发送至云端模型（${settings.aiModel}）生成会议纪要。是否继续？`;
  } else {
    notice = `全程在本机离线转写并使用本地模型（${settings.aiModel}）生成会议纪要，音频和文字均不上传云端。`;
  }

  return {
    localTranscriptionAvailable: localFfmpeg,
    willUploadAudio,
    willUploadTranscript,
    modelName: settings.aiModel,
    provider: settings.aiProvider,
    notice,
  };
}

export async function transcribePureRecording(
  recordsRoot: string,
  id: string,
  speechModelCacheDir: string,
  onProgress?: (stage: "transcribing" | "summarizing" | "done" | "error", message: string) => void,
  signal?: AbortSignal,
): Promise<PureRecordingEntry> {
  const entry = await findPureRecording(recordsRoot, id);
  if (entry.transcript?.trim()) return entry;

  const localFfmpeg = await hasLocalFfmpeg();
  if (!localFfmpeg) {
    throw new Error("未检测到本机 FFmpeg，无法离线转写录音。请安装 FFmpeg（brew install ffmpeg）后重试。");
  }

  const controller = new AbortController();
  const effectiveSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;

  try {
    onProgress?.("transcribing", "正在本机离线转写录音（首次可能需下载本地语音模型）…");
    const chunks: string[] = [];
    for await (const part of transcribeRecording(entry.audioPath, speechModelCacheDir, effectiveSignal)) {
      const mm = String(Math.floor(part.offset / 60)).padStart(2, "0");
      const ss = String(part.offset % 60).padStart(2, "0");
      if (part.text.trim()) {
        chunks.push(`[${mm}:${ss}] ${part.text.trim()}`);
      }
      onProgress?.("transcribing", `正在本机离线转写录音（已完成 ${mm}:${ss}）…`);
    }
    const transcript = chunks.join("\n\n").trim();
    if (!transcript) {
      throw new Error("未能从录音中识别出有效语音内容，请确认麦克风录到了清晰声音。");
    }
    const transcriptPath = path.join(entry.folderPath, "transcript.txt");
    const updated: PureRecordingEntry = {
      ...entry,
      transcript,
      transcriptPath,
    };
    await writeFile(transcriptPath, transcript, { mode: 0o600 });
    await writeMetadata(entry.folderPath, updated);
    onProgress?.("done", "离线转写已完成并保存，可直接进入主界面取证或生成会议纪要。");
    return updated;
  } catch (err) {
    const message = err instanceof Error ? err.message : "离线转写失败";
    onProgress?.("error", message);
    throw err;
  }
}

export async function generatePureRecordingMinutes(
  recordsRoot: string,
  id: string,
  settings: Settings,
  speechModelCacheDir: string,
  allowCloudUpload: boolean,
  onProgress?: (stage: "transcribing" | "summarizing" | "done" | "error", message: string) => void,
  signal?: AbortSignal,
): Promise<PureRecordingEntry> {
  const initialEntry = await findPureRecording(recordsRoot, id);
  const plan = await planPureRecordingMinutes(settings);

  if (!initialEntry.transcript?.trim() && !plan.localTranscriptionAvailable) {
    throw new Error("未检测到本机 FFmpeg，无法离线转写录音。请安装 FFmpeg（brew install ffmpeg）后重试。");
  }
  if ((plan.willUploadAudio || plan.willUploadTranscript) && !allowCloudUpload) {
    throw new Error("未获得云端处理确认，已取消生成纪要。");
  }

  try {
    // Always persist transcript to disk before calling AI so an API error never loses transcription work.
    const entry = initialEntry.transcript?.trim()
      ? initialEntry
      : await transcribePureRecording(recordsRoot, id, speechModelCacheDir, onProgress, signal);
    const transcript = entry.transcript!.trim();

    onProgress?.("summarizing", `正在使用 ${settings.aiModel} 生成会议纪要…`);
    const summary = await summarizeMeeting(transcript, "final", settings);

    const transcriptPath = entry.transcriptPath ?? path.join(entry.folderPath, "transcript.txt");
    const summaryPath = path.join(entry.folderPath, "summary.md");
    const updated: PureRecordingEntry = {
      ...entry,
      transcript,
      transcriptPath,
      summary,
      summaryPath,
      summaryModel: settings.aiModel,
      summaryCreatedAt: Date.now(),
    };
    await writeFile(transcriptPath, transcript, { mode: 0o600 });
    await writeFile(summaryPath, formatSummaryMarkdown(updated, summary), { mode: 0o600 });
    await writeMetadata(entry.folderPath, updated);
    onProgress?.("done", "会议纪要已生成并保存到本场录音文件夹。");
    return updated;
  } catch (err) {
    const message = err instanceof Error ? err.message : "生成会议纪要失败";
    onProgress?.("error", message);
    throw err;
  }
}
