export interface SonioxResponse {
  error_code?: number;
  tokens?: { text: string; is_final: boolean; translation_status?: string; language?: string; source_language?: string; start_ms?: number }[];
}
export function sonioxContext(role: string, terms: string) {
  return {
    ...(role.trim() ? { general: [{ key: "topic", value: role.trim() }] } : {}),
    ...(terms.trim() ? { terms: terms.split(/[\n,，]/).map((term) => term.trim()).filter(Boolean) } : {}),
  };
}

export function sonioxConfig(sampleRate: number, mode: "bilingual" | "zh" | "ko" | "en" | "ja") {
  return {
    model: "stt-rt-v5", audio_format: "s16le", sample_rate: sampleRate,
    num_channels: 1, ...(mode === "bilingual" ? { language_hints: ["ko", "zh"] } : {}),
    enable_language_identification: true, enable_endpoint_detection: true,
    translation: mode === "bilingual"
      ? { type: "two_way", language_a: "ko", language_b: "zh" }
      : { type: "one_way", target_language: mode },
  };
}

type SpeechTurn = {
  id: number; original: string; translation: string; final: boolean; sourceLanguage?: string; startMs?: number;
};
type PendingTurn = SpeechTurn & { spoken: string; translated: string; languages: Set<string>; pendingTranslation: boolean };

export class SonioxTurns {
  private current = this.newTurn(0);
  private recent: PendingTurn[] = [];

  private newTurn(id: number): PendingTurn {
    return { id, original: "", translation: "", final: false, spoken: "", translated: "",
      languages: new Set(), pendingTranslation: false };
  }

  accept(response: SonioxResponse): SpeechTurn[] {
    const changed = new Set<PendingTurn>();
    const spokenChanged = new Set<PendingTurn>();
    const translatedChanged = new Set<PendingTurn>();
    const provisional = new Map<PendingTurn, { original: string; translation: string }>();
    const draft = (row: PendingTurn) => {
      let value = provisional.get(row);
      if (!value) provisional.set(row, value = { original: "", translation: "" });
      return value;
    };
    let translationRow: PendingTurn | undefined;
    for (const token of response.tokens ?? []) {
      const row = this.current;
      const translated = token.translation_status === "translation";
      if (token.text === "<end>" || token.text === "<fin>") {
        if (translated || !token.is_final) continue;
        if (!row.spoken.trim() && !row.original) continue;
        row.final = true;
        draft(row).original = "";
        changed.add(row);
        spokenChanged.add(row);
        this.recent.push(row);
        if (this.recent.length > 8) this.recent.shift();
        this.current = this.newTurn(row.id + 1);
        translationRow = undefined;
        continue;
      }
      if (translated) {
        const source = token.source_language;
        const matches = (item: PendingTurn) => !source || !item.languages.size || item.languages.has(source);
        // A trailing translation can arrive after the speech endpoint in another packet.
        const target = translationRow && matches(translationRow) ? translationRow :
          this.recent.find((item) => matches(item) && (item.pendingTranslation || !item.translated.trim())) ??
          (row.spoken || row.original || draft(row).original ? row : [...this.recent].reverse().find(matches));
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
        if (row.startMs === undefined && token.start_ms !== undefined) row.startMs = token.start_ms;
        if (token.language) row.languages.add(token.language);
        if (token.is_final) row.spoken += token.text;
        else draft(row).original += token.text;
        changed.add(row);
        spokenChanged.add(row);
      }
    }
    return [...changed].sort((a, b) => a.id - b.id).map((row) => {
      const next = draft(row);
      if (spokenChanged.has(row)) row.original = (row.spoken + next.original).trim();
      if (translatedChanged.has(row)) row.translation = (row.translated + next.translation).trim();
      row.sourceLanguage = row.languages.size === 1 ? row.languages.values().next().value : undefined;
      const { id, original, translation, final, sourceLanguage, startMs } = row;
      return { id, original, translation, final, sourceLanguage, startMs };
    });
  }
}
