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
  return createVoiceprintFromClips(samples.map((sample) => downsamplePcm16(sample, sampleRate)), cacheDir, 0.72);
}

export async function createVoiceprintFromClips(samples: Float32Array[], cacheDir: string, minimum = 0.86): Promise<Voiceprint> {
  const embed = await prepareSpeakerModel(cacheDir);
  const embeddings: number[][] = [];
  for (const audio of samples) {
    if (audio.length < 16000 * 4) throw new Error("每段声纹至少需要 4 秒清晰语音。");
    embeddings.push(await embed(audio));
  }
  const similarities = [
    cosine(embeddings[0], embeddings[1]),
    cosine(embeddings[0], embeddings[2]),
    cosine(embeddings[1], embeddings[2]),
  ];
  const consistency = Math.min(...similarities);
  if (!Number.isFinite(consistency) || consistency < minimum)
    throw new Error("这三段语音差异较大，无法确认来自同一个人。");
  const average = normalize(embeddings[0].map((_, index) =>
    embeddings.reduce((sum, embedding) => sum + embedding[index], 0) / embeddings.length));
  return { version: 1, model: modelName, embedding: average, consistency, createdAt: Date.now() };
}

export async function identifyVoice(
  samples: Float32Array, references: { name: string; embedding: number[] }[],
  embed: (audio: Float32Array) => Promise<number[]>,
) {
  if (samples.length < 16000 * 4 || !references.length) return;
  const count = Math.max(2, Math.ceil(samples.length / (16000 * 4)));
  let name: string | undefined;
  for (let index = 0; index < count; index++) {
    const start = Math.floor(samples.length * index / count);
    const end = Math.floor(samples.length * (index + 1) / count);
    const embedding = await embed(samples.subarray(start, end));
    const scores = references.map((reference) => ({ name: reference.name, score: cosine(reference.embedding, embedding) }))
      .filter(({ score }) => Number.isFinite(score)).sort((a, b) => b.score - a.score);
    const [best, next] = scores;
    if (!best || best.score < 0.90 || (next && best.score - next.score < 0.04) || (name && name !== best.name)) return;
    name = best.name;
  }
  return name;
}

export class SpeakerAudio {
  private pcm: Int16Array;
  private written = 0;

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

  sample(startMs: number, endMs: number) {
    const start = Math.ceil(startMs * this.sampleRate / 1000);
    const end = Math.floor(endMs * this.sampleRate / 1000);
    const earliest = Math.max(0, this.written - this.pcm.length);
    if (start < earliest || end > this.written || end - start < this.sampleRate * 4) return;
    const result = new Int16Array(end - start);
    const position = start % this.pcm.length;
    const first = Math.min(result.length, this.pcm.length - position);
    result.set(this.pcm.subarray(position, position + first));
    result.set(this.pcm.subarray(0, result.length - first), first);
    return downsamplePcm16(result.buffer, this.sampleRate);
  }
}
