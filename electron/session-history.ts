import { existsSync } from "node:fs";
import { readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  LoadedSessionData,
  MeetingSummary,
  PersistedWorkspaceState,
  PureRecordingEntry,
  SavedSessionSummary,
  VerifyCardResult,
  VerifyFollowUpEntry,
} from "./types.js";

export function parseTranscriptToUtterances(
  transcript: string,
  startedAt: number,
  idPrefix: string,
): LoadedSessionData["utterances"] {
  const blocks = transcript
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  const utterances: LoadedSessionData["utterances"] = [];
  let seq = 0;

  for (const block of blocks) {
    const match = block.match(/^\[(\d{1,3}):(\d{2})\]\s*([\s\S]+)$/);
    const offsetSec = match ? Number(match[1]) * 60 + Number(match[2]) : seq * 30;
    const text = (match ? match[3] : block).trim();
    if (!text) continue;
    // Split very long 2-minute whisper blocks into readable chunks (~220 chars) for easy verification
    const parts: string[] = [];
    if (text.length > 280) {
      const sentences = text.split(/(?<=[。！？.!?])\s*/).filter(Boolean);
      let cur = "";
      for (const s of sentences) {
        if (cur && cur.length + s.length > 240) {
          parts.push(cur.trim());
          cur = s;
        } else {
          cur += (cur ? " " : "") + s;
        }
      }
      if (cur.trim()) parts.push(cur.trim());
    } else {
      parts.push(text);
    }

    parts.forEach((part, idx) => {
      utterances.push({
        id: `${idPrefix}-${seq++}`,
        original: part,
        timestamp: startedAt + (offsetSec + idx * 15) * 1000,
      });
    });
  }
  return utterances;
}

function formatDateTitle(ts: number, prefix: string): string {
  const label = new Date(ts).toLocaleString("zh-CN", { hour12: false });
  return `${prefix} · ${label}`;
}

export async function listSavedSessions(recordsRoot: string): Promise<SavedSessionSummary[]> {
  const entries = await readdir(recordsRoot, { withFileTypes: true }).catch(() => []);
  const results: SavedSessionSummary[] = [];

  for (const item of entries) {
    const fullPath = path.join(recordsRoot, item.name);
    if (item.isDirectory() && item.name.startsWith("会议-")) {
      const metaPath = path.join(fullPath, "meeting.json");
      try {
        const parsed = JSON.parse(await readFile(metaPath, "utf8")) as {
          topic?: string;
          startedAt?: number;
          exportedAt?: number;
          utterances?: unknown[];
          cards?: unknown[];
          summary?: MeetingSummary;
        };
        const createdAt = typeof parsed.startedAt === "number" ? parsed.startedAt : Date.now();
        const updatedAt = typeof parsed.exportedAt === "number" ? parsed.exportedAt : createdAt;
        const audioDir = path.join(fullPath, "audio");
        const hasAudio = existsSync(audioDir);
        results.push({
          id: `meeting:${item.name}`,
          kind: "meeting-folder",
          title: parsed.topic?.trim() || formatDateTitle(createdAt, "会议记录"),
          createdAt,
          updatedAt,
          utteranceCount: Array.isArray(parsed.utterances) ? parsed.utterances.length : 0,
          cardCount: Array.isArray(parsed.cards) ? parsed.cards.length : 0,
          hasSummary: !!parsed.summary?.sections?.length,
          hasAudio,
          folderPath: fullPath,
        });
      } catch { /* ignore unreadable folder */ }
    } else if (item.isDirectory() && item.name.startsWith("纯录音-")) {
      const metaPath = path.join(fullPath, "meeting.json");
      try {
        const parsed = JSON.parse(await readFile(metaPath, "utf8")) as PureRecordingEntry & { mode?: string };
        if (parsed.mode !== "record-only" || typeof parsed.id !== "string") continue;
        const createdAt = typeof parsed.createdAt === "number" ? parsed.createdAt : Date.now();
        const updatedAt = parsed.summaryCreatedAt ?? createdAt;
        const utteranceCount = parsed.transcript?.trim()
          ? parseTranscriptToUtterances(parsed.transcript, createdAt, parsed.id).length
          : 0;
        results.push({
          id: `pure:${item.name}`,
          kind: "pure-recording",
          title: formatDateTitle(createdAt, "录音会议"),
          createdAt,
          updatedAt,
          utteranceCount,
          cardCount: 0,
          hasSummary: !!parsed.summary?.sections?.length,
          hasAudio: existsSync(path.join(fullPath, path.basename(parsed.audioPath || "recording.webm"))),
          durationSec: parsed.durationSec ?? 0,
          folderPath: fullPath,
        });
      } catch { /* ignore unreadable folder */ }
    } else if (item.isFile() && /^[0-9a-f-]{16,}\.json$/i.test(item.name)) {
      try {
        const info = await stat(fullPath);
        const parsed = JSON.parse(await readFile(fullPath, "utf8")) as {
          segments?: { original?: string; timestamp?: number }[];
        };
        const segs = Array.isArray(parsed.segments) ? parsed.segments.filter((s) => s?.original?.trim()) : [];
        if (!segs.length) continue;
        const firstTs = typeof segs[0]?.timestamp === "number" ? segs[0].timestamp : info.mtimeMs;
        const firstLine = (segs[0]?.original ?? "").trim().slice(0, 26);
        results.push({
          id: `archive:${item.name}`,
          kind: "live-archive",
          title: firstLine ? `${firstLine}${firstLine.length >= 26 ? "…" : ""}` : formatDateTitle(firstTs, "实时听译"),
          createdAt: firstTs,
          updatedAt: info.mtimeMs,
          utteranceCount: segs.length,
          cardCount: 0,
          hasSummary: false,
          hasAudio: false,
        });
      } catch { /* ignore unreadable archive */ }
    }
  }

  return results.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 80);
}

export async function loadSavedSession(recordsRoot: string, sessionId: string): Promise<LoadedSessionData> {
  const resolvedRoot = path.resolve(recordsRoot);
  const safeChild = (name: string) => {
    const target = path.resolve(recordsRoot, name);
    if (!target.startsWith(resolvedRoot + path.sep)) throw new Error("记录路径无效。");
    return target;
  };

  if (sessionId.startsWith("meeting:")) {
    const folderName = sessionId.slice("meeting:".length);
    const folderPath = safeChild(folderName);
    const raw = JSON.parse(await readFile(path.join(folderPath, "meeting.json"), "utf8")) as {
      topic?: string;
      startedAt?: number;
      utterances?: {
        turnId?: string;
        id?: string;
        timestamp?: number;
        original?: string;
        translation?: string;
        sourceLanguage?: string;
        targetLanguage?: string;
        speaker?: string;
        speakerAttribution?: string;
        asrFixed?: string[];
      }[];
      cards?: {
        cardId?: string;
        turnId?: string;
        triggerTimestamp?: number;
        triggerOriginal?: string;
        triggerTranslation?: string;
        category?: VerifyCardResult["category"];
        status?: VerifyCardResult["status"];
        depth?: VerifyCardResult["depth"];
        autoTriggered?: boolean;
        speakerStatus?: string;
        tags?: string[];
        searchQueries?: string[];
        conclusionZh?: string;
        conclusionKo?: string;
        impactZh?: string;
        impactKo?: string;
        adviceZh?: string;
        adviceKo?: string;
        exceptionsZh?: string;
        exceptionsKo?: string;
        scope?: string;
        effectiveDate?: string;
        priceInfo?: VerifyCardResult["priceInfo"];
        sourceIds?: string[];
        followUps?: VerifyFollowUpEntry[];
        model?: string;
      }[];
      sources?: (VerifyCardResult["sources"][number] & { sourceId?: string })[];
      summary?: MeetingSummary;
    };
    const startedAt = typeof raw.startedAt === "number" ? raw.startedAt : Date.now();
    const sourceById = new Map((raw.sources ?? []).map((s) => [s.sourceId ?? "", s]));
    const utterances: LoadedSessionData["utterances"] = (raw.utterances ?? [])
      .filter((u) => typeof u.original === "string" && u.original.trim())
      .map((u, idx) => ({
        id: u.turnId || u.id || `m-${idx}`,
        original: u.original!.trim(),
        translation: u.translation,
        timestamp: typeof u.timestamp === "number" ? u.timestamp : startedAt + idx * 1000,
        sourceLanguage: u.sourceLanguage,
        targetLanguage: u.targetLanguage,
        speaker: u.speaker,
        speakerName: u.speakerAttribution && u.speakerAttribution !== "身份未确认" ? u.speakerAttribution : undefined,
        asrFixed: u.asrFixed,
      }));
    const cards: LoadedSessionData["cards"] = (raw.cards ?? []).map((c, idx) => ({
      card: {
        id: c.cardId || `card-${idx}`,
        turnId: c.turnId || "",
        timestamp: typeof c.triggerTimestamp === "number" ? c.triggerTimestamp : startedAt,
        triggerOriginal: c.triggerOriginal || "",
        triggerTranslation: c.triggerTranslation,
        category: c.category || "knowledge",
        status: c.status || "needs_confirm",
        depth: c.depth,
        autoTriggered: c.autoTriggered,
        speakerStatus: c.speakerStatus,
        tags: c.tags ?? [],
        searchQueries: c.searchQueries ?? [],
        conclusionZh: c.conclusionZh || "",
        conclusionKo: c.conclusionKo || "",
        impactZh: c.impactZh || "",
        impactKo: c.impactKo || "",
        adviceZh: c.adviceZh || "",
        adviceKo: c.adviceKo || "",
        exceptionsZh: c.exceptionsZh,
        exceptionsKo: c.exceptionsKo,
        scope: c.scope,
        effectiveDate: c.effectiveDate,
        priceInfo: c.priceInfo,
        sources: (c.sourceIds ?? []).map((sid) => sourceById.get(sid)).filter((s): s is NonNullable<typeof s> => !!s),
        model: c.model || "",
        createdAt: typeof c.triggerTimestamp === "number" ? c.triggerTimestamp : startedAt,
      },
      followUps: c.followUps ?? [],
    }));
    return {
      id: sessionId,
      kind: "meeting-folder",
      title: raw.topic?.trim() || formatDateTitle(startedAt, "会议记录"),
      startedAt,
      folderPath,
      utterances,
      cards,
      summary: raw.summary,
    };
  }

  if (sessionId.startsWith("pure:")) {
    const folderName = sessionId.slice("pure:".length);
    const folderPath = safeChild(folderName);
    const parsed = JSON.parse(await readFile(path.join(folderPath, "meeting.json"), "utf8")) as PureRecordingEntry;
    const startedAt = typeof parsed.createdAt === "number" ? parsed.createdAt : Date.now();
    const utterances = parsed.transcript?.trim()
      ? parseTranscriptToUtterances(parsed.transcript, startedAt, `pure-${parsed.id.slice(0, 8)}`)
      : [];
    return {
      id: sessionId,
      kind: "pure-recording",
      title: formatDateTitle(startedAt, "录音会议"),
      startedAt,
      folderPath,
      utterances,
      cards: [],
      summary: parsed.summary,
    };
  }

  if (sessionId.startsWith("archive:")) {
    const fileName = sessionId.slice("archive:".length);
    const filePath = safeChild(fileName);
    const parsed = JSON.parse(await readFile(filePath, "utf8")) as {
      segments?: {
        id?: string;
        original?: string;
        translation?: string;
        timestamp?: number;
        sourceLanguage?: string;
        speaker?: string;
        speakerName?: string;
      }[];
    };
    const segs = (parsed.segments ?? []).filter((s) => typeof s.original === "string" && s.original.trim());
    const startedAt = typeof segs[0]?.timestamp === "number" ? segs[0].timestamp : Date.now();
    return {
      id: sessionId,
      kind: "live-archive",
      title: formatDateTitle(startedAt, "实时听译"),
      startedAt,
      utterances: segs.map((s, idx) => ({
        id: s.id || `arc-${idx}`,
        original: s.original!.trim(),
        translation: s.translation,
        timestamp: typeof s.timestamp === "number" ? s.timestamp : startedAt + idx * 1000,
        sourceLanguage: s.sourceLanguage,
        speaker: s.speaker,
        speakerName: s.speakerName,
      })),
      cards: [],
    };
  }

  throw new Error("不支持的历史记录类型。");
}

export async function readLastWorkspaceState(filePath: string): Promise<PersistedWorkspaceState | null> {
  if (!existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(await readFile(filePath, "utf8")) as PersistedWorkspaceState;
    if (parsed?.version !== 1 || !Array.isArray(parsed.utterances)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function writeLastWorkspaceState(filePath: string, state: PersistedWorkspaceState): Promise<void> {
  const tmp = `${filePath}.tmp`;
  await writeFile(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  await rename(tmp, filePath);
}
