import type { CustomGlossary } from "./types.js";

export interface SonioxResponse {
  error_code?: number;
  tokens?: { text: string; is_final: boolean; translation_status?: string; language?: string; source_language?: string;
    speaker?: string; start_ms?: number; end_ms?: number }[];
}
export function sonioxContext(
  role: string,
  terms: string,
  mode: "bilingual" | "transcribe" | "zh" | "ko" | "en" | "ja" = "bilingual",
  customGlossary?: CustomGlossary,
) {
  const spellings = new Set<string>();
  const translations = new Map<string, string>();
  const canTranslatePair = (target: string) => {
    if (mode === "transcribe") return false;
    const hasKorean = /\p{Script=Hangul}/u.test(target);
    return mode === "bilingual" || (mode === "zh" && !hasKorean) || (mode === "ko" && hasKorean);
  };
  for (const entry of terms.split(/[\n,，]/)) {
    const parts = entry.trim().split("→").map((part) => part.trim());
    const [source, target] = parts;
    if (parts.length === 2 && source && target) {
      spellings.add(source);
      spellings.add(target);
      if (canTranslatePair(target)) translations.set(source, target);
    } else if (entry.trim()) spellings.add(entry.trim());
  }
  if (customGlossary) {
    // 1. ASR misheard-name fixes: add canonical spelling to recognition terms ONLY.
    for (const item of customGlossary.asrFixes) {
      if (item.correctForm.trim()) spellings.add(item.correctForm.trim());
    }
    // 2. Fixed translations (person / brand / term): add to both recognition and translation_terms.
    for (const item of customGlossary.translations) {
      const source = item.source.trim();
      const target = item.target.trim();
      if (source && target) {
        spellings.add(source);
        spellings.add(target);
        if (canTranslatePair(target)) translations.set(source, target);
      }
    }
    // 3. Slang / idioms: add term to recognition terms ONLY (never forced literal translation_terms).
    for (const item of customGlossary.slangs) {
      if (item.term.trim()) spellings.add(item.term.trim());
    }
  }
  return {
    ...(role.trim() ? { general: [{ key: "topic", value: role.trim() }] } : {}),
    ...(spellings.size ? { terms: [...spellings] } : {}),
    ...(translations.size ? { translation_terms: [...translations].map(([source, target]) => ({ source, target })) } : {}),
  };
}

export function sonioxConfig(sampleRate: number, mode: "bilingual" | "transcribe" | "zh" | "ko" | "en" | "ja") {
  return {
    model: "stt-rt-v6", audio_format: "s16le", sample_rate: sampleRate,
    num_channels: 1,
    ...(mode === "bilingual" ? { language_hints: ["ko", "zh"] } : mode === "transcribe" ? { language_hints: ["zh", "en", "ko"] } : {}),
    enable_language_identification: true, enable_endpoint_detection: true, enable_speaker_diarization: true,
    ...(mode === "transcribe"
      ? {}
      : {
          translation: mode === "bilingual"
            ? { type: "two_way", language_a: "ko", language_b: "zh" }
            : { type: "one_way", target_language: mode },
        }),
  };
}

type SpeechTurn = {
  id: number; original: string; translation: string; final: boolean; sourceLanguage?: string; startMs?: number;
  speaker?: string; speakerStartMs?: number; speakerEndMs?: number;
};
type PendingTurn = SpeechTurn & { spoken: string; translated: string; languages: Set<string>; pendingTranslation: boolean; mixed?: boolean };

export class SonioxTurns {
  private current = this.newTurn(0);
  private recent: PendingTurn[] = [];

  private newTurn(id: number): PendingTurn {
    return { id, original: "", translation: "", final: false, spoken: "", translated: "",
      languages: new Set(), pendingTranslation: false };
  }

  accept(response: SonioxResponse): (SpeechTurn & { justFinalized: boolean })[] {
    const changed = new Set<PendingTurn>();
    const spokenChanged = new Set<PendingTurn>();
    const translatedChanged = new Set<PendingTurn>();
    const provisional = new Map<PendingTurn, { original: string; translation: string; mixed?: boolean }>();
    const draft = (row: PendingTurn) => {
      let value = provisional.get(row);
      if (!value) provisional.set(row, value = { original: "", translation: "" });
      return value;
    };
    const finish = (row: PendingTurn) => {
      row.final = true;
      draft(row).original = "";
      draft(row).mixed = false;
      changed.add(row);
      spokenChanged.add(row);
      this.recent.push(row);
      if (this.recent.length > 8) this.recent.shift();
      this.current = this.newTurn(row.id + 1);
    };
    let translationRow: PendingTurn | undefined;
    for (const token of response.tokens ?? []) {
      let row = this.current;
      const translated = token.translation_status === "translation";
      if (token.text === "<end>" || token.text === "<fin>") {
        if (translated || !token.is_final) continue;
        if (!row.spoken.trim() && !row.original) continue;
        finish(row);
        translationRow = undefined;
        continue;
      }
      if (translated) {
        const source = token.source_language;
        const matches = (item: PendingTurn) =>
          (!source || !item.languages.size || item.languages.has(source)) &&
          (!token.speaker || !item.speaker || token.speaker === item.speaker);
        // A trailing translation can arrive after the speech endpoint in another packet.
        const target = translationRow && matches(translationRow) ? translationRow :
          this.recent.find((item) => matches(item) && (item.pendingTranslation || !item.translated.trim())) ??
          (matches(row) && (row.spoken || row.original || draft(row).original) ? row : [...this.recent].reverse().find(matches));
        if (!target) continue;
        translationRow = target;
        if (token.is_final) {
          target.translated += token.text;
          target.pendingTranslation = false;
        } else {
          draft(target).translation += token.text;
          target.pendingTranslation = true;
        }
        changed.add(target);
        translatedChanged.add(target);
      } else {
        translationRow = undefined;
        if (row.speaker && token.speaker && row.speaker !== token.speaker) {
          if (!token.is_final) {
            draft(row).original += token.text;
            draft(row).mixed = true;
            changed.add(row);
            spokenChanged.add(row);
            continue;
          }
          finish(row);
          row = this.current;
        }
        if (row.startMs === undefined && token.start_ms !== undefined) row.startMs = token.start_ms;
        if (token.language) row.languages.add(token.language);
        if (token.is_final) {
          row.spoken += token.text;
          row.speaker ??= token.speaker;
          if (token.speaker && token.start_ms !== undefined && token.end_ms !== undefined && token.end_ms > token.start_ms) {
            row.speakerStartMs ??= token.start_ms;
            row.speakerEndMs = Math.max(row.speakerEndMs ?? 0, token.end_ms);
          }
        }
        else draft(row).original += token.text;
        changed.add(row);
        spokenChanged.add(row);
      }
    }
    return [...changed].sort((a, b) => a.id - b.id).map((row) => {
      const next = draft(row);
      if (spokenChanged.has(row)) {
        row.original = (row.spoken + next.original).trim();
        row.mixed = next.mixed;
      }
      if (translatedChanged.has(row)) row.translation = (row.translated + next.translation).trim();
      row.sourceLanguage = row.languages.size === 1 ? row.languages.values().next().value : undefined;
      const { id, original, translation, final, sourceLanguage, startMs, speaker, speakerStartMs, speakerEndMs } = row;
      return { id, original, translation, final, sourceLanguage, startMs, speaker: row.mixed ? undefined : speaker,
        speakerStartMs, speakerEndMs, justFinalized: final && spokenChanged.has(row) };
    });
  }
}
