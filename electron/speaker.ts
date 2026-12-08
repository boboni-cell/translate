export type Voiceprint = {
  version: 1;
  model: "Xenova/wavlm-base-plus-sv";
  embedding: number[];
  consistency: number;
  createdAt: number;
};

export function downsamplePcm16(data: ArrayBuffer, sampleRate: number, targetRate = 16000) {
  const input = new Int16Array(data);
  if (sampleRate === targetRate)
    return Float32Array.from(input, (value) => value / 32768);
  const length = Math.floor(input.length * targetRate / sampleRate);
  const output = new Float32Array(length);
  const ratio = sampleRate / targetRate;
  for (let i = 0; i < length; i++) {
    const position = i * ratio;
    const left = Math.floor(position);
    const right = Math.min(left + 1, input.length - 1);
    const mix = position - left;
    output[i] = (input[left] * (1 - mix) + input[right] * mix) / 32768;
  }
  return output;
}

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>) {
  if (a.length !== b.length || !a.length) throw new Error("声纹维度无效。");
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i];
  }
  return dot / Math.sqrt(aa * bb);
}

function normalize(values: ArrayLike<number>) {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i] * values[i];
  const length = Math.sqrt(sum);
  return Array.from(values, (value) => value / length);
}

const modelName = "Xenova/wavlm-base-plus-sv";
async function loadSpeakerModel(cacheDir: string) {
  const { AutoModel, AutoProcessor, env } = await import("@huggingface/transformers");
  env.cacheDir = cacheDir;
  const processor = await AutoProcessor.from_pretrained(modelName);
  const model = await AutoModel.from_pretrained(modelName, { dtype: "q8" });
  return async (audio: Float32Array) => normalize((await model(await processor(audio))).embeddings.data);
}

let speakerModel: ReturnType<typeof loadSpeakerModel> | undefined;
export function prepareSpeakerModel(cacheDir: string) {
  speakerModel ??= loadSpeakerModel(cacheDir).catch((error) => {
    speakerModel = undefined;
    throw error;
  });
  return speakerModel;
}

export async function createVoiceprint(samples: ArrayBuffer[], sampleRate: number, cacheDir: string): Promise<Voiceprint> {
  const embed = await prepareSpeakerModel(cacheDir);
  const embeddings: number[][] = [];
  for (const sample of samples) {
    const audio = downsamplePcm16(sample, sampleRate);
    if (audio.length < 16000 * 4) throw new Error("每段声纹至少需要 4 秒清晰语音。");
    embeddings.push(await embed(audio));
  }
  const similarities = [
    cosine(embeddings[0], embeddings[1]),
    cosine(embeddings[0], embeddings[2]),
    cosine(embeddings[1], embeddings[2]),
  ];
  const consistency = Math.min(...similarities);
  if (!Number.isFinite(consistency) || consistency < 0.72)
    throw new Error("三段录音差异较大，请在安静环境中使用同一个麦克风重新录入。");
  const average = normalize(embeddings[0].map((_, index) =>
    embeddings.reduce((sum, embedding) => sum + embedding[index], 0) / embeddings.length));
  return { version: 1, model: modelName, embedding: average, consistency, createdAt: Date.now() };
}

type SpeechRange = { id: number; startMs: number; endMs: number };

export class SpeakerAudio {
  private pcm: Int16Array;
  private written = 0;
  private ranges = new Map<string, SpeechRange[]>();
  private lastSampleEnd = new Map<string, number>();

  constructor(private sampleRate: number) {
    this.pcm = new Int16Array(sampleRate * 30);
  }

  append(frame: ArrayBuffer) {
    const samples = new Int16Array(frame);
    const position = this.written % this.pcm.length;
    const first = Math.min(samples.length, this.pcm.length - position);
    this.pcm.set(samples.subarray(0, first), position);
    this.pcm.set(samples.subarray(first), 0);
    this.written += samples.length;
  }

  remember(speaker: string, range: SpeechRange) {
    const previous = this.ranges.get(speaker) ?? [];
    this.ranges.set(speaker, [...previous.filter((item) => item.id !== range.id), range]
      .sort((a, b) => b.endMs - a.endMs).slice(0, 8));
  }

  sample(speaker: string) {
    const earliest = Math.max(0, this.written - this.pcm.length);
    const ranges = this.ranges.get(speaker);
    if (!ranges?.length) return;
    const lastEnd = this.lastSampleEnd.get(speaker) ?? 0;
    const spans: { start: number; end: number }[] = [];
    let length = 0;
    let boundary = this.written;
    for (const range of ranges) {
      const end = Math.min(boundary, Math.floor(range.endMs * this.sampleRate / 1000));
      const start = Math.max(earliest, Math.ceil(range.startMs * this.sampleRate / 1000),
        Math.floor(lastEnd * this.sampleRate / 1000), end - (this.sampleRate * 4 - length));
      if (end <= start) continue;
      spans.unshift({ start, end });
      length += end - start;
      boundary = start;
      if (length >= this.sampleRate * 4) break;
    }
    if (length < this.sampleRate * 3) return;
    const result = new Int16Array(length);
    let offset = 0;
    for (const { start, end } of spans) {
      const position = start % this.pcm.length;
      const first = Math.min(end - start, this.pcm.length - position);
      result.set(this.pcm.subarray(position, position + first), offset);
      result.set(this.pcm.subarray(0, end - start - first), offset + first);
      offset += end - start;
    }
    this.lastSampleEnd.set(speaker, spans.at(-1)!.end * 1000 / this.sampleRate);
    return downsamplePcm16(result.buffer, this.sampleRate);
  }
}
