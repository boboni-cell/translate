import { existsSync } from "node:fs";
import { copyFile, mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  MeetingExportCard,
  MeetingExportInput,
  MeetingExportResult,
  MeetingExportUtterance,
  MeetingSummary,
  VerifySource,
} from "./types.js";

function formatFolderTimestamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString("zh-CN", { hour12: false });
}

function sanitizeFolderTopic(raw: string): string {
  return raw
    .replace(/[\\/:*?"<>|\r\n\t]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
}

async function atomicWriteText(targetPath: string, content: string) {
  const tmp = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, content, { encoding: "utf8", mode: 0o600 });
  await rename(tmp, targetPath);
}

export interface ExportedSourceRecord extends VerifySource {
  sourceId: string;
  referencedByCardIds: string[];
  referencedByTurnIds: string[];
}

export function buildMeetingExportModel(input: MeetingExportInput) {
  const exportedAt = Date.now();
  const startedAt = input.startedAt || input.utterances[0]?.timestamp || exportedAt;
  const sourceByUrl = new Map<string, ExportedSourceRecord>();
  const cardNoById = new Map<string, string>();

  input.cards.forEach((entry, idx) => {
    cardNoById.set(entry.card.id, `CARD-${idx + 1}`);
  });

  for (const { card } of input.cards) {
    const cardLabel = cardNoById.get(card.id)!;
    for (const src of card.sources) {
      const normalizedKey = src.url.replace(/#.*$/, "");
      let record = sourceByUrl.get(normalizedKey);
      if (!record) {
        record = {
          ...src,
          sourceId: `SRC-${sourceByUrl.size + 1}`,
          referencedByCardIds: [],
          referencedByTurnIds: [],
        };
        sourceByUrl.set(normalizedKey, record);
      }
      if (!record.referencedByCardIds.includes(cardLabel)) {
        record.referencedByCardIds.push(cardLabel);
      }
      if (!record.referencedByTurnIds.includes(card.turnId)) {
        record.referencedByTurnIds.push(card.turnId);
      }
    }
  }

  const sources = [...sourceByUrl.values()];
  const cards = input.cards.map(({ card, followUps }) => {
    const cardLabel = cardNoById.get(card.id)!;
    const sourceIds = card.sources
      .map((s) => sourceByUrl.get(s.url.replace(/#.*$/, ""))?.sourceId)
      .filter((id): id is string => !!id);
    return {
      cardLabel,
      cardId: card.id,
      turnId: card.turnId,
      triggerTimestamp: card.timestamp,
      triggerTime: formatClock(card.timestamp),
      triggerOriginal: card.triggerOriginal,
      triggerTranslation: card.triggerTranslation,
      category: card.category,
      status: card.status,
      depth: card.depth,
      autoTriggered: card.autoTriggered ?? false,
      speakerStatus: card.speakerStatus,
      tags: card.tags,
      searchQueries: card.searchQueries,
      conclusionZh: card.conclusionZh,
      conclusionKo: card.conclusionKo,
      impactZh: card.impactZh,
      impactKo: card.impactKo,
      adviceZh: card.adviceZh,
      adviceKo: card.adviceKo,
      exceptionsZh: card.exceptionsZh,
      exceptionsKo: card.exceptionsKo,
      scope: card.scope,
      effectiveDate: card.effectiveDate,
      priceInfo: card.priceInfo,
      sourceIds,
      followUps,
      model: card.model,
    };
  });

  const utterances = input.utterances.map((u: MeetingExportUtterance) => {
    const linkedCards = cards.filter((c) => c.turnId === u.turnId);
    return {
      turnId: u.turnId,
      timestamp: u.timestamp,
      time: formatClock(u.timestamp),
      speaker: u.speaker,
      speakerAttribution: u.speakerName || (u.speaker ? "身份未确认" : undefined),
      original: u.original,
      translation: u.translation,
      sourceLanguage: u.sourceLanguage,
      targetLanguage: u.targetLanguage,
      asrFixed: u.asrFixed,
      cardLabels: linkedCards.map((c) => c.cardLabel),
      cardIds: linkedCards.map((c) => c.cardId),
    };
  });

  // Explicit relational table preserving Utterance <-> Card <-> Source mapping
  const links = cards.map((c) => ({
    turnId: c.turnId,
    turnTime: c.triggerTime,
    triggerOriginal: c.triggerOriginal,
    cardLabel: c.cardLabel,
    cardId: c.cardId,
    sourceIds: c.sourceIds,
    sourceUrls: c.sourceIds
      .map((sid) => sources.find((s) => s.sourceId === sid)?.url)
      .filter((u): u is string => !!u),
  }));

  return {
    version: 1,
    sessionKey: input.sessionKey,
    startedAt,
    exportedAt,
    topic: input.brief?.topic || "",
    focusPoints: input.brief?.focusPoints ?? [],
    ourEntity: input.brief?.ourEntity || "",
    ourBoundary: input.brief?.ourBoundary || input.ourRole || "",
    verifyDepth: input.verifyDepth ?? "medium",
    utterances,
    cards,
    sources,
    links,
    summary: input.summary,
  };
}

function renderTranscriptMarkdown(model: ReturnType<typeof buildMeetingExportModel>): string {
  const title = model.topic || "实时听译会议记录";
  const header = [
    `# ${title} · 完整双语对话`,
    "",
    `- 开始时间：${new Date(model.startedAt).toLocaleString("zh-CN", { hour12: false })}`,
    `- 导出时间：${new Date(model.exportedAt).toLocaleString("zh-CN", { hour12: false })}`,
    model.ourEntity || model.ourBoundary ? `- 我方身份与边界：${[model.ourEntity, model.ourBoundary].filter(Boolean).join(" · ")}` : "",
    `- 发言条数：${model.utterances.length} · 关联查证卡：${model.cards.length} · 外部来源：${model.sources.length}`,
    "",
    "---",
    "",
  ].filter((line) => line !== undefined);

  const body = model.utterances.length
    ? model.utterances.map((u) => {
        const speakerBadge = u.speaker
          ? ` · 说话人 ${u.speaker}（${u.speakerAttribution ?? "身份未确认"}）`
          : "";
        const cardLinks = u.cardLabels.length
          ? ` · 查证卡：${u.cardLabels.map((label) => `[${label}](./cards.md#${label.toLowerCase()})`).join("、")}`
          : "";
        return [
          `### <a id="turn-${u.turnId}"></a>[${u.time}]${speakerBadge}${cardLinks}`,
          `- **原文**：${u.original}`,
          u.translation ? `- **译文**：${u.translation}` : "",
          "",
        ].filter(Boolean).join("\n");
      })
    : ["_本场暂无已记录的对话字幕。_"];

  return [...header, ...body].join("\n");
}

function renderCardsMarkdown(model: ReturnType<typeof buildMeetingExportModel>): string {
  const sourceById = new Map(model.sources.map((s) => [s.sourceId, s]));
  const lines: string[] = [
    `# ${model.topic || "本场会议"} · 查证卡片与来源对应表`,
    "",
    `> 保留完整的「原句 ↔ 查证卡 ↔ 外部来源」双向对应关系。`,
    "",
  ];

  if (!model.cards.length) {
    lines.push("_本场未生成查证卡片。_", "");
    return lines.join("\n");
  }

  for (const card of model.cards) {
    lines.push(
      `## <a id="${card.cardLabel.toLowerCase()}"></a>${card.cardLabel} · ${card.tags.join(" / ")}`,
      "",
      `- **触发原句**（[${card.triggerTime}](./transcript.md#turn-${card.turnId}) · 发言人归属：${card.speakerStatus ?? "身份未确认"}）：${card.triggerOriginal}`,
    );
    if (card.triggerTranslation) {
      lines.push(`- **对应译文**：${card.triggerTranslation}`);
    }
    lines.push(
      `- **结论（中）**：${card.conclusionZh}`,
      `- **결론 (한)**：${card.conclusionKo}`,
    );
    if (card.scope || card.effectiveDate) {
      lines.push(`- **适用范围 / 生效日期**：${[card.scope && `范围：${card.scope}`, card.effectiveDate && `生效/更新：${card.effectiveDate}`].filter(Boolean).join(" ； ")}`);
    }
    if (card.exceptionsZh || card.exceptionsKo) {
      lines.push(`- **例外与限制（中）**：${card.exceptionsZh ?? "—"}`);
      if (card.exceptionsKo) lines.push(`- **예외 및 제한 (한)**：${card.exceptionsKo}`);
    }
    if (card.priceInfo) {
      const p = card.priceInfo;
      lines.push(
        `- **价格五要素核对**：金额=${p.amount ?? "未注明"} | 币种=${p.currency ?? "未注明"} | 地区=${p.region ?? "待确认"} | 规格=${p.spec ?? "待确认"} | 日期=${p.date ?? "待确认"} | 税费=${p.taxCondition ?? "未注明"}${p.verbalMention ? `（会中口头估价：${p.verbalMention}）` : ""}`,
      );
    }
    lines.push(
      `- **对我方影响**：${card.impactZh} / ${card.impactKo}`,
      `- **建议应对**：${card.adviceZh} / ${card.adviceKo}`,
    );

    if (card.sourceIds.length) {
      lines.push("- **核实来源**：");
      for (const sid of card.sourceIds) {
        const src = sourceById.get(sid);
        if (src) {
          lines.push(`  - \`[${src.sourceId}]\` ${src.official ? "【官方】" : "【公开】"} [${src.title}](${src.url}) (${src.domain})`);
        }
      }
    } else {
      lines.push("- **核实来源**：暂无满足条件的外部依据（已按规则标为未核实）");
    }

    if (card.followUps.length) {
      lines.push("- **卡片内追问记录**：");
      for (const f of card.followUps) {
        lines.push(`  - **问**：${f.question}`);
        if (f.answerZh) lines.push(`    - **答（中）**：${f.answerZh}`);
        if (f.answerKo) lines.push(`    - **답 (한)**：${f.answerKo}`);
      }
    }
    lines.push("", "---", "");
  }

  return lines.join("\n");
}

function renderSummaryMarkdown(
  model: ReturnType<typeof buildMeetingExportModel>,
  summary?: MeetingSummary,
): string {
  const lines: string[] = [
    `# ${model.topic || "本场会议"} · 会议纪要`,
    "",
    `- 会议时间：${new Date(model.startedAt).toLocaleString("zh-CN", { hour12: false })}`,
    model.focusPoints.length ? `- 关注重点：${model.focusPoints.join("、")}` : "",
    model.ourEntity || model.ourBoundary ? `- 我方身份与职责边界：${[model.ourEntity, model.ourBoundary].filter(Boolean).join(" · ")}` : "",
    "",
  ].filter((l) => l !== undefined);

  if (summary?.sections?.length) {
    for (const section of summary.sections) {
      lines.push(`## ${section.title}`);
      if (section.items.length) {
        for (const item of section.items) lines.push(`- ${item}`);
      } else {
        lines.push("- 暂无");
      }
      lines.push("");
    }
  } else {
    lines.push("> 本场导出时尚未点击「总结到目前为止 / 生成会后纪要」；对话全文见 `transcript.md`，查证结论见 `cards.md`。可生成纪要后再次点击「导出本场」更新此文件。", "");
  }

  if (model.cards.length) {
    lines.push("## 本场查证要点速览", "");
    for (const c of model.cards) {
      lines.push(`- **[${c.cardLabel}](./cards.md#${c.cardLabel.toLowerCase()})**（${c.tags.join("/")}）：${c.conclusionZh}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

export async function exportLiveMeetingFolder(
  recordsRoot: string,
  input: MeetingExportInput,
  audioFilesToCopy: string[] = [],
): Promise<MeetingExportResult> {
  await mkdir(recordsRoot, { recursive: true, mode: 0o700 });
  const model = buildMeetingExportModel(input);

  const resolvedRoot = path.resolve(recordsRoot);
  let folderPath: string;
  if (
    input.existingFolderPath &&
    path.resolve(input.existingFolderPath).startsWith(resolvedRoot + path.sep)
  ) {
    folderPath = path.resolve(input.existingFolderPath);
  } else {
    const topicSlug = sanitizeFolderTopic(model.topic) || input.sessionKey.slice(0, 8);
    const dirName = `会议-${formatFolderTimestamp(model.startedAt)}-${topicSlug}`;
    folderPath = path.join(resolvedRoot, dirName);
  }

  await mkdir(folderPath, { recursive: true, mode: 0o700 });

  const meetingJsonPath = path.join(folderPath, "meeting.json");
  const transcriptPath = path.join(folderPath, "transcript.md");
  const cardsPath = path.join(folderPath, "cards.md");
  const summaryPath = path.join(folderPath, "summary.md");

  await Promise.all([
    atomicWriteText(meetingJsonPath, JSON.stringify(model, null, 2)),
    atomicWriteText(transcriptPath, renderTranscriptMarkdown(model)),
    atomicWriteText(cardsPath, renderCardsMarkdown(model)),
    atomicWriteText(summaryPath, renderSummaryMarkdown(model, input.summary)),
  ]);

  let copiedAudioCount = 0;
  const validAudios = [...new Set(audioFilesToCopy)].filter((file) => file && existsSync(file));
  if (validAudios.length) {
    const audioDir = path.join(folderPath, "audio");
    await mkdir(audioDir, { recursive: true, mode: 0o700 });
    for (let i = 0; i < validAudios.length; i++) {
      const destName = validAudios.length === 1 ? "recording.webm" : `recording-${i + 1}.webm`;
      await copyFile(validAudios[i], path.join(audioDir, destName)).catch(() => {});
      copiedAudioCount++;
    }
  }

  return {
    folderPath,
    meetingJsonPath,
    transcriptPath,
    cardsPath,
    summaryPath,
    utteranceCount: model.utterances.length,
    cardCount: model.cards.length,
    sourceCount: model.sources.length,
    copiedAudioCount,
  };
}
