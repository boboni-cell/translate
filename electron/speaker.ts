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

export async function createVoiceprint(samples: ArrayBuffer[], sampleRate: number, cacheDir: string): Promise<Voiceprint> {
  const { AutoModel, AutoProcessor, env } = await import("@huggingface/transformers");
  env.cacheDir = cacheDir;
  const modelName = "Xenova/wavlm-base-plus-sv";
  const processor = await AutoProcessor.from_pretrained(modelName);
  const model = await AutoModel.from_pretrained(modelName, { dtype: "q8" });
  const embeddings: number[][] = [];
  for (const sample of samples) {
    const audio = downsamplePcm16(sample, sampleRate);
    if (audio.length < 16000 * 4) throw new Error("每段声纹至少需要 4 秒清晰语音。");
    const inputs = await processor(audio);
    const result = await model(inputs);
    embeddings.push(normalize(result.embeddings.data));
  }
  const similarities = [
    cosine(embeddings[0], embeddings[1]),
    cosine(embeddings[0], embeddings[2]),
    cosine(embeddings[1], embeddings[2]),
  ];
  const consistency = Math.min(...similarities);
  if (consistency < 0.72)
    throw new Error("三段录音差异较大，请在安静环境中使用同一个麦克风重新录入。");
  const average = normalize(embeddings[0].map((_, index) =>
    embeddings.reduce((sum, embedding) => sum + embedding[index], 0) / embeddings.length));
  return { version: 1, model: modelName, embedding: average, consistency, createdAt: Date.now() };
}
