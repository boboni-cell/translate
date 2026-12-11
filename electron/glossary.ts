import type {
  AsrFixEntry,
  CustomGlossary,
  FixedTranslationEntry,
  SlangEntry,
} from "./types.js";

export function emptyCustomGlossary(): CustomGlossary {
  return { asrFixes: [], translations: [], slangs: [] };
}

export function normalizeCustomGlossary(raw?: Partial<CustomGlossary> | null): CustomGlossary {
  if (!raw || typeof raw !== "object") return emptyCustomGlossary();

  const asrFixes: AsrFixEntry[] = Array.isArray(raw.asrFixes)
    ? raw.asrFixes.slice(0, 300).flatMap((item, idx): AsrFixEntry[] => {
        if (!item || typeof item.correctForm !== "string") return [];
        const correctForm = item.correctForm.trim().slice(0, 80);
        if (!correctForm) return [];
        const wrongVariants = Array.isArray(item.wrongVariants)
          ? item.wrongVariants
              .filter((v): v is string => typeof v === "string")
              .map((v) => v.trim().slice(0, 80))
              .filter((v) => v.length > 0 && v !== correctForm)
              .slice(0, 16)
          : [];
        const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `asr-${idx}`;
        const note = typeof item.note === "string" && item.note.trim() ? item.note.trim().slice(0, 160) : undefined;
        return [{ id, wrongVariants, correctForm, ...(note ? { note } : {}) }];
      })
    : [];

  const translations: FixedTranslationEntry[] = Array.isArray(raw.translations)
    ? raw.translations.slice(0, 500).flatMap((item, idx): FixedTranslationEntry[] => {
        if (!item || typeof item.source !== "string" || typeof item.target !== "string") return [];
        const source = item.source.trim().slice(0, 80);
        const target = item.target.trim().slice(0, 80);
        if (!source || !target) return [];
        const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `tr-${idx}`;
        const kind = item.kind === "person" || item.kind === "brand" || item.kind === "term" ? item.kind : "term";
        return [{ id, source, target, kind }];
      })
    : [];

  const slangs: SlangEntry[] = Array.isArray(raw.slangs)
    ? raw.slangs.slice(0, 300).flatMap((item, idx): SlangEntry[] => {
        if (!item || typeof item.term !== "string" || typeof item.definition !== "string") return [];
        const term = item.term.trim().slice(0, 80);
        const definition = item.definition.trim().slice(0, 240);
        if (!term || !definition) return [];
        const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `slang-${idx}`;
        const example = typeof item.example === "string" && item.example.trim() ? item.example.trim().slice(0, 240) : undefined;
        return [{ id, term, definition, ...(example ? { example } : {}) }];
      })
    : [];

  return { asrFixes, translations, slangs };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Separately handles "name/entity misheard by ASR" without forcing cross-language translation.
 * Replaces known misheard variants with the canonical spelling while recording which entities were fixed.
 */
export function applyAsrFixes(text: string, asrFixes: AsrFixEntry[]): { text: string; fixed: string[] } {
  if (!text || !asrFixes.length) return { text, fixed: [] };
  const pairs: { wrong: string; correct: string }[] = [];
  for (const entry of asrFixes) {
    for (const wrong of entry.wrongVariants) {
      if (wrong && wrong.length >= 2 && wrong !== entry.correctForm) {
        pairs.push({ wrong, correct: entry.correctForm });
      }
    }
  }
  // Longer variants first so partial substrings don't clobber multi-word names.
  pairs.sort((a, b) => b.wrong.length - a.wrong.length);

  let current = text;
  const fixedSet = new Set<string>();
  for (const { wrong, correct } of pairs) {
    const isAsciiWord = /^[A-Za-z0-9][A-Za-z0-9 _.-]*[A-Za-z0-9]$/.test(wrong);
    const pattern = isAsciiWord
      ? new RegExp(`\\b${escapeRegExp(wrong)}\\b`, "gi")
      : new RegExp(escapeRegExp(wrong), "gi");
    if (pattern.test(current)) {
      current = current.replace(pattern, correct);
      fixedSet.add(correct);
    }
  }
  return { text: current, fixed: [...fixedSet] };
}

/**
 * Finds registered slang/idiom entries present in an utterance so UI captions can show
 * non-intrusive explanations & examples instead of awkwardly hard-replacing the translation.
 */
export function findMatchingSlangs(text: string, slangs: SlangEntry[]): SlangEntry[] {
  if (!text || !slangs.length) return [];
  const lower = text.toLowerCase();
  return slangs.filter((item) => item.term && lower.includes(item.term.toLowerCase()));
}

/**
 * Formats custom glossary rules for AI advice & verification prompts:
 * - Fixed translations are enforced strictly.
 * - Slangs/idioms provide definition + example context without blind literal replacement.
 */
export function formatGlossaryForAI(glossary?: CustomGlossary, relevantText?: string): string {
  if (!glossary) return "";
  const lines: string[] = [];

  if (glossary.asrFixes.length) {
    const entities = glossary.asrFixes.slice(0, 30).map((item) =>
      item.note ? `${item.correctForm}（${item.note}）` : item.correctForm,
    );
    lines.push(`专名识别库：${entities.join("、")}`);
  }

  if (glossary.translations.length) {
    const pairs = glossary.translations.slice(0, 40).map((item) => `${item.source} → ${item.target}`);
    lines.push(`指定固定译法（涉及人名/品牌/术语时必须按此翻译）：${pairs.join("；")}`);
  }

  const matchedSlangs = relevantText
    ? findMatchingSlangs(relevantText, glossary.slangs)
    : glossary.slangs.slice(0, 15);
  const slangPool = matchedSlangs.length ? matchedSlangs : glossary.slangs.slice(0, 10);
  if (slangPool.length) {
    const notes = slangPool.map((item) =>
      `${item.term}：${item.definition}${item.example ? `（例：${item.example}）` : ""}`,
    );
    lines.push(`流行语/行话语境释义（理解真实含义并自然表达，不要生硬字面直译）：${notes.join(" | ")}`);
  }

  return lines.join("\n");
}
