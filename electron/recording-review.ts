import type { GlossarySuggestion, RecordingReview } from "./types.js";

export function mergeRecordingGlossary(terms: string, selected: GlossarySuggestion[]) {
  const replacements = new Map(selected.map(({ source, target }) => [source.toLowerCase(), `${source} → ${target}`]));
  const entries = terms.split(/[\n,，]/).map((entry) => entry.trim()).filter(Boolean);
  const preserved = entries.filter((entry) => {
    const pair = entry.split("→");
    return pair.length !== 2 || !replacements.has(pair[0].trim().toLowerCase());
  });
  return [...preserved, ...replacements.values()].join("\n");
}

type Caption = { id: number; startMs?: number; original: string; translation: string };
type Candidate = { excerpt: string; sampleStarts: number[]; name?: string };

export class RecordedMeeting {
  path?: string;
  readonly speakers = new Map<string, Candidate>();
  readonly captions = new Map<number, Caption>();
  glossary: RecordingReview["glossary"] = { state: "pending", suggestions: [] };
  controller?: AbortController;

  caption(turn: Caption) {
    this.captions.set(turn.id, turn);
  }

  speaker(number: string, excerpt: string, range?: { startMs: number; endMs: number }) {
    let entry = this.speakers.get(number);
    if (!entry) {
      entry = { excerpt: excerpt.slice(0, 180), sampleStarts: [] };
      this.speakers.set(number, entry);
    }
    if (!range) return;
    const previous = entry.sampleStarts.at(-1);
    const start = Math.max(range.startMs, previous === undefined ? 0 : previous + 4000);
    for (let offset = start; offset + 4000 <= range.endMs && entry.sampleStarts.length < 3; offset += 4000)
      entry.sampleStarts.push(offset);
  }

  snapshot(): RecordingReview {
    return {
      speakers: [...this.speakers].map(([number, { excerpt, sampleStarts, name }]) =>
        ({ number, excerpt, sampleCount: sampleStarts.length, name })),
      glossary: this.glossary,
    };
  }

  metadata(sessionId: string) {
    return { version: 1, sessionId, speakers: [...this.speakers], captions: [...this.captions.values()], glossary: this.glossary };
  }

  static restore(raw: string, file: string) {
    const saved = JSON.parse(raw) as ReturnType<RecordedMeeting["metadata"]>;
    if (saved.version !== 1 || typeof saved.sessionId !== "string" || !Array.isArray(saved.speakers) ||
      !Array.isArray(saved.captions) || !Array.isArray(saved.glossary?.suggestions))
      throw new Error("Invalid recording review metadata");
    const review = new RecordedMeeting();
    review.path = file;
    for (const [number, candidate] of saved.speakers) {
      if (typeof number !== "string" || typeof candidate?.excerpt !== "string" || !Array.isArray(candidate.sampleStarts)) continue;
      review.speakers.set(number, { ...candidate, sampleStarts: candidate.sampleStarts
        .filter((start) => Number.isFinite(start) && start >= 0).slice(0, 3) });
    }
    for (const caption of saved.captions) {
      if (Number.isInteger(caption?.id) && typeof caption.original === "string" && typeof caption.translation === "string")
        review.caption(caption);
    }
    review.glossary = saved.glossary;
    return { sessionId: saved.sessionId, review };
  }
}

export function speakerSampleWav(samples: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const wav = new DataView(buffer);
  wav.setUint32(0, 0x52494646); // RIFF
  wav.setUint32(4, buffer.byteLength - 8, true);
  wav.setUint32(8, 0x57415645); // WAVE
  wav.setUint32(12, 0x666d7420); // fmt
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, 16000, true);
  wav.setUint32(28, 32000, true);
  wav.setUint16(32, 2, true);
  wav.setUint16(34, 16, true);
  wav.setUint32(36, 0x64617461); // data
  wav.setUint32(40, buffer.byteLength - 44, true);
  for (let i = 0; i < samples.length; i++) wav.setInt16(44 + 2 * i, samples[i] * 32767, true);
  return buffer;
}
