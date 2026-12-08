import { execFile } from "node:child_process";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createCanvas, ImageData, loadImage, type Canvas } from "@napi-rs/canvas";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { gunzipSync, unzipSync } from "fflate";
import type { WorkSection, WorkVisual } from "./work-context.js";

const exec = promisify(execFile);
const office = /^(docx|docm|dotx|dotm|xlsx|xlsm|xltx|xltm|pptx|pptm|ppsx|ppsm|potx|potm|odt|ods|odp|odg|rtf|epub|html?|tex)$/;
const plain = /^(md|markdown|txt|csv|tsv|jsonl?|jsonc|xml|yaml|yml|toml|ini|log|srt|vtt|xsl|xsd|svg|command|reg|fish|tex|qml|css|js|jsx|ts|tsx|mjs|cjs|py|rb|sh|zsh|ps1|bat|sql|swift|m|mm|c|cpp|h|rs|go|java|kt|rst|org|eml|properties|conf|plist|svg)$/;
const image = /^(jpe?g|png|webp|gif|bmp|tiff?|heic|heif|avif|ico|svg)$/;
const media = /^(mp3|wav|aiff?|aac|m4a|ogg|opus|flac|wma|mp4|mov|mkv|webm|avi|m4v|mpeg|mpg)$/;
const design = /^(psd|psb|ai|eps|key|pages|numbers|glb|gltf)$/;
const archive = /^(zip|tar|tgz|gz|7z|rar)$/;
const ext = (file: string) => path.extname(file).toLowerCase().slice(1);
export function isReadableWorkFile(file: string) {
  const type = ext(file);
  return /^(pdf|hwp|hwpx|doc|xls|xlsb|ppt)$/.test(type) ||
    office.test(type) || plain.test(type) || image.test(type) || media.test(type) || design.test(type) || archive.test(type);
}

export type WorkFilePart = WorkSection & { visual?: WorkVisual; issue?: string };
const pdfResources = new URL("../../", import.meta.resolve("pdfjs-dist/legacy/build/pdf.mjs"));
type ReadOptions = {
  signal: AbortSignal; visual: boolean; modelCache: string;
  readAudio?: (source: string, wav: Buffer) => Promise<string | undefined>;
};
const mbi = 1024 * 1024;

function issue(title: string, reason: string): WorkFilePart {
  return { title, content: "", issue: reason };
}

function workVisual(canvas: Canvas, source: string): WorkVisual {
  return { source, mimeType: "image/jpeg", data: canvas.toBuffer("image/jpeg", 84).toString("base64") };
}

async function picture(bytes: Uint8Array, source: string) {
  const decoded = await loadImage(Buffer.from(bytes));
  const scale = Math.min(1, 1800 / Math.max(decoded.width, decoded.height));
  const canvas = createCanvas(Math.max(1, Math.round(decoded.width * scale)), Math.max(1, Math.round(decoded.height * scale)));
  canvas.getContext("2d").drawImage(decoded, 0, 0, canvas.width, canvas.height);
  return workVisual(canvas, source);
}

async function pdfPage(page: Awaited<ReturnType<Awaited<ReturnType<typeof getDocument>["promise"]>["getPage"]>>, source: string) {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(2.5, 1800 / Math.max(base.width, base.height)) });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvas: canvas as never, canvasContext: canvas.getContext("2d") as never, viewport }).promise;
  return workVisual(canvas, source);
}

async function* readPdf(bytes: Uint8Array, source: string, options: ReadOptions): AsyncGenerator<WorkFilePart> {
  const task = getDocument({
    data: new Uint8Array(bytes), useSystemFonts: true,
    cMapUrl: fileURLToPath(new URL("cmaps/", pdfResources)),
    standardFontDataUrl: fileURLToPath(new URL("standard_fonts/", pdfResources)),
    wasmUrl: fileURLToPath(new URL("wasm/", pdfResources)),
  });
  try {
    const document = await task.promise;
    for (let i = 1; i <= document.numPages; i++) {
      options.signal.throwIfAborted();
      const page = await document.getPage(i);
      const text = await page.getTextContent();
      const content = text.items.map((item) => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("").trim();
      const title = `第 ${i} 页`;
      try {
        const hasFigures = options.visual && (await page.getOperatorList()).fnArray.some((op) =>
          op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject || op === OPS.paintImageMaskXObject ||
          op === OPS.constructPath);
        const visual = options.visual && (content.length < 80 || hasFigures) ? await pdfPage(page, `${source} · ${title}`) : undefined;
        yield { title, content, visual };
      } catch {
        yield { title, content, issue: "页面图像无法渲染" };
      } finally {
        page.cleanup();
      }
    }
  } finally {
    await task.destroy();
  }
}

async function withInputFile<T>(file: string | undefined, name: string, bytes: Uint8Array, fn: (input: string, folder: string) => Promise<T>) {
  const folder = await mkdtemp(path.join(tmpdir(), "translate-read-"));
  try {
    const input = file ?? path.join(folder, `input.${ext(name) || "dat"}`);
    if (!file) await writeFile(input, bytes, { mode: 0o600 });
    return await fn(input, folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function convertImage(bytes: Uint8Array, source: string, options: ReadOptions, file?: string) {
  try { return await picture(bytes, source); }
  catch {
    return withInputFile(file, source, bytes, async (input, folder) => {
      const output = path.join(folder, "picture.png");
      await exec("/usr/bin/sips", ["-s", "format", "png", "-Z", "1800", input, "--out", output], { timeout: 30_000, signal: options.signal });
      return picture(await readFile(output), source);
    });
  }
}

let hwpEngine: Promise<typeof import("@rhwp/core")> | undefined;
async function* readHwp(bytes: Uint8Array, options: ReadOptions): AsyncGenerator<WorkFilePart> {
  hwpEngine ??= import("@rhwp/core").then(async (module) => {
    const wasm = new URL("./rhwp_bg.wasm", import.meta.resolve("@rhwp/core"));
    await module.default({ module_or_path: await readFile(wasm) });
    return module;
  }).catch((error) => { hwpEngine = undefined; throw error; });
  const { HwpDocument } = await hwpEngine;
  const document = new HwpDocument(new Uint8Array(bytes));
  try {
    const pages = document.pageCount();
    for (let i = 0; i < pages; i++) {
      options.signal.throwIfAborted();
      const title = `第 ${i + 1} 页`;
      const content = document.getPageText(i).trim();
      if (content) yield { title, content };
      else if (options.visual) yield { title, content, visual: await picture(Buffer.from(document.renderPageSvg(i)), title) };
    }
  } finally {
    document.free();
  }
}

async function* readOffice(bytes: Uint8Array, source: string, options: ReadOptions): AsyncGenerator<WorkFilePart> {
  const { OfficeParser } = await import("officeparser");
  const fileType = ext(source) === "htm" ? "html" : undefined;
  const document = await OfficeParser.parseOffice(Buffer.from(bytes), { extractAttachments: options.visual, fileType });
  const sheets = document.content.filter((node) => node.type === "sheet");
  if (sheets.length) {
    for (const [index, sheet] of sheets.entries()) {
      const title = `工作表 ${sheet.metadata?.sheetName ?? index + 1}`;
      const rows = (sheet.children ?? []).filter((node) => node.type === "row").map((row) => {
        const columns: string[] = [];
        for (const [i, cell] of (row.children ?? []).entries()) {
          if (cell.type === "cell") columns[cell.metadata?.col ?? i] = cell.text ?? "";
        }
        return columns.join("\t");
      });
      yield { title, content: rows.join("\n") };
    }
  } else {
    const splitBy = /^p[po]/.test(ext(source)) || ext(source) === "odp" ? "slide" : "heading";
    const chunks = (await document.to("chunks", { chunksConfig: { strategy: "document-structure", splitBy, maxChunkSize: 6000, tableSplitStrategy: "row" } })).value;
    const slides = new Map<number, string[]>();
    for (const [i, chunk] of chunks.entries()) {
      const { slideNumber, closestHeading } = chunk.metadata;
      if (slideNumber) {
        let slide = slides.get(slideNumber);
        if (!slide) slides.set(slideNumber, slide = []);
        slide.push(chunk.text);
      } else {
        yield { title: closestHeading || `正文 ${i + 1}`, content: chunk.text };
      }
    }
    for (const [slide, contents] of slides) yield { title: `第 ${slide} 张幻灯片`, content: contents.join("\n") };
  }
  for (const attachment of document.attachments ?? []) {
    const title = `嵌入内容 ${attachment.name}`;
    if (attachment.type === "chart") {
      yield { title, content: Buffer.from(attachment.data, "base64").toString("utf8") };
    } else {
      try {
        yield { title, content: "", visual: await convertImage(Buffer.from(attachment.data, "base64"), title, options) };
      } catch { yield issue(title, "嵌入图像无法渲染"); }
    }
  }
}

async function* readPsd(bytes: Uint8Array, source: string, options: ReadOptions): AsyncGenerator<WorkFilePart> {
  const { initializeCanvas, readPsd } = await import("ag-psd");
  initializeCanvas((width, height) => createCanvas(width, height) as unknown as HTMLCanvasElement,
    (width, height) => new ImageData(width, height) as unknown as globalThis.ImageData);
  const header = Buffer.from(bytes.subarray(0, 26));
  const renderComposite = options.visual && header.length >= 26 && header.readUInt32BE(14) * header.readUInt32BE(18) <= 30_000_000;
  const psd = readPsd(bytes, { skipLayerImageData: true, skipCompositeImageData: !renderComposite, skipThumbnail: true, useImageData: true });
  const entries: string[] = [];
  function layers(nodes: NonNullable<typeof psd.children>, prefix = "") {
    for (const node of nodes) {
      const name = [prefix, node.name].filter(Boolean).join(" / ");
      if (name || node.text?.text) entries.push([name, node.text?.text].filter(Boolean).join(" — "));
      if (node.children) layers(node.children, name);
    }
  }
  layers(psd.children ?? []);
  yield { title: "画布与图层", content: [`画布 ${psd.width} × ${psd.height}`, ...entries].join("\n") };
  if (psd.imageData && psd.imageData.width * psd.imageData.height <= 30_000_000) {
    const canvas = createCanvas(psd.imageData.width, psd.imageData.height);
    const rgba = Uint8ClampedArray.from(psd.imageData.data, (value) =>
      psd.bitsPerChannel === 16 ? value / 257 : psd.bitsPerChannel === 32 ? value * 255 : value);
    canvas.getContext("2d").putImageData(new ImageData(rgba, canvas.width, canvas.height), 0, 0);
    yield { title: "合成画面", content: "", visual: await picture(canvas.toBuffer("image/png"), source) };
  } else if (options.visual) {
    yield issue("合成画面", "没有合成画面或画布过大");
  }
}

async function commandOnMac(command: string) {
  for (const root of ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]) {
    const location = path.join(root, command);
    try {
      await access(location);
      return location;
    } catch { /* Search the other installation locations. */ }
  }
  return command;
}

let speech: Promise<import("@huggingface/transformers").AutomaticSpeechRecognitionPipeline> | undefined;
async function transcribe(pcm: Buffer, cacheDir: string) {
  speech ??= import("@huggingface/transformers").then(({ pipeline }) =>
    pipeline("automatic-speech-recognition", "onnx-community/whisper-small", { dtype: "q8", cache_dir: cacheDir })
  ).catch((error) => { speech = undefined; throw error; });
  const samples = new Float32Array(pcm.length / 4);
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.readFloatLE(i * 4);
  const recognizer = await speech;
  const { Tensor } = await import("@huggingface/transformers");
  const config = recognizer.model.generation_config as { decoder_start_token_id: number; lang_to_id: Record<string, number> } | null;
  if (!config?.lang_to_id) throw new Error("本地语音模型缺少语言识别配置");
  const features = await recognizer.processor(samples.subarray(0, 30 * 16_000));
  const decoderInput = new Tensor("int64", [BigInt(config.decoder_start_token_id)], [1, 1]);
  const { logits } = await recognizer.model({ ...features, decoder_input_ids: decoderInput }) as { logits: { data: Float32Array } };
  const languages = Object.entries(config.lang_to_id);
  const [language] = languages.reduce((best, candidate) =>
    logits.data[candidate[1]] > logits.data[best[1]] ? candidate : best);
  const result = await recognizer(samples, { chunk_length_s: 30, stride_length_s: 5, language, task: "transcribe" });
  return (Array.isArray(result) ? result : [result]).map(({ text }) => text.trim()).filter(Boolean).join("\n");
}

export async function readRecordingPcm(file: string, offset: number, duration: number, signal?: AbortSignal) {
  const ffmpeg = await commandOnMac("ffmpeg");
  const { stdout } = await exec(ffmpeg, ["-v", "error", "-protocol_whitelist", "file,pipe", "-ss", String(offset),
    "-i", file, "-t", String(duration), "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"],
    { encoding: "buffer", signal, timeout: 60_000, maxBuffer: 9 * mbi });
  return stdout;
}

export async function* transcribeRecording(file: string, cacheDir: string, signal: AbortSignal) {
  for (let offset = 0; ; offset += 120) {
    signal.throwIfAborted();
    const pcm = await readRecordingPcm(file, offset, 120, signal);
    if (!pcm.length) break;
    yield { offset, text: await transcribe(pcm, cacheDir) };
    if (pcm.length < 119 * 16000 * 4) break;
  }
}

function pcmToWav(pcm: Buffer) {
  const samples = pcm.length / 4;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16_000, 24);
  wav.writeUInt32LE(32_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm.readFloatLE(i * 4))) * 32767), 44 + i * 2);
  return wav;
}

async function* readMedia(bytes: Uint8Array, source: string, options: ReadOptions, file?: string): AsyncGenerator<WorkFilePart> {
  const folder = file ? undefined : await mkdtemp(path.join(tmpdir(), "translate-media-"));
  const input = file ?? path.join(folder!, `media.${ext(source)}`);
  try {
    if (!file) await writeFile(input, bytes, { mode: 0o600 });
    const [ffmpeg, ffprobe] = await Promise.all(["ffmpeg", "ffprobe"].map(commandOnMac));
    const processOptions = { encoding: "buffer" as const, signal: options.signal, timeout: 60_000, maxBuffer: 8 * mbi };
    const { stdout } = await exec(ffprobe, ["-v", "error", "-protocol_whitelist", "file,pipe", "-show_entries", "format=duration:stream=codec_type", "-of", "json", input], processOptions)
      .catch(() => { throw new Error("音视频需要可用的 FFmpeg 和 FFprobe，或文件无法解码"); });
    const info = JSON.parse(stdout.toString()) as { format?: { duration?: string }; streams?: { codec_type: string }[] };
    const duration = Number(info.format?.duration);
    if (!Number.isFinite(duration) || duration <= 0) throw new Error("无法取得音视频时长");
    const at = (seconds: number) => new Date(seconds * 1000).toISOString().slice(11, 19);
    if (info.streams?.some((stream) => stream.codec_type === "audio")) {
      for (let start = 0; start < duration; start += 120) {
        options.signal.throwIfAborted();
        const title = `语音 ${at(start)}–${at(Math.min(start + 120, duration))}`;
        try {
          const { stdout: audio } = await exec(ffmpeg, ["-v", "error", "-protocol_whitelist", "file,pipe", "-ss", String(start), "-i", input, "-t", "120",
            "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"], { ...processOptions, maxBuffer: 9 * mbi });
          if (!audio.length) continue;
          const content = (options.readAudio && await options.readAudio(`${source} · ${title}`, pcmToWav(audio)))
            || await transcribe(audio, options.modelCache);
          if (content) yield { title, content };
        } catch {
          yield issue(title, "音轨提取或本地转写失败");
          break;
        }
      }
    }
    if (info.streams?.some((stream) => stream.codec_type === "video") && options.visual) {
      const count = Math.min(12, Math.max(1, Math.ceil(duration / 20)));
      for (let i = 0; i < count; i++) {
        options.signal.throwIfAborted();
        const seconds = duration * (i + 0.5) / count;
        const title = `视频画面 ${at(seconds)}`;
        try {
          const { stdout: frame } = await exec(ffmpeg, ["-v", "error", "-protocol_whitelist", "file,pipe", "-ss", String(seconds), "-i", input,
            "-frames:v", "1", "-vf", "scale=1280:1280:force_original_aspect_ratio=decrease", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"], processOptions);
          yield { title, content: "", visual: await picture(frame, title) };
        } catch {
          yield issue(title, "关键帧提取失败");
          break;
        }
      }
    }
  } finally {
    if (folder) await rm(folder, { recursive: true, force: true });
  }
}

function textFromBytes(bytes: Uint8Array) {
  const decoder = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" :
    bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  const text = new TextDecoder(decoder, { fatal: true }).decode(bytes);
  if (text.includes("\0")) throw new Error("内容是二进制数据");
  return text;
}

function archiveMembers(bytes: Uint8Array, previewOnly = false) {
  let expanded = 0;
  return unzipSync(bytes, { filter: ({ name, originalSize }) => {
    if (previewOnly) {
      const accepted = (/^(preview[^/]*\.(jpe?g|png)|QuickLook\/Preview\.pdf)$/i.test(name) ||
        (name.startsWith("Data/") && image.test(ext(name)))) && originalSize <= 32 * mbi;
      if (accepted) expanded += originalSize;
      return accepted && expanded <= 160 * mbi;
    }
    const parts = name.split("/");
    if (parts.some((part) => part.startsWith(".") || part === "node_modules" || part === "__MACOSX" || part.includes("\\") || /\.(app|sdk|framework)$/i.test(part)) || name.endsWith("/")) return false;
    expanded += originalSize;
    if (expanded > 160 * mbi || originalSize > 96 * mbi) throw new Error("压缩包解压体积过大");
    return true;
  } });
}

async function* readApple(bytes: Uint8Array, source: string, options: ReadOptions): AsyncGenerator<WorkFilePart> {
  try {
    const type = ext(source);
    const { toMarkdown } = type === "key" ? await import("@mdgate/keynote") :
      type === "pages" ? await import("@mdgate/pages") : await import("@mdgate/numbers");
    const content = (await toMarkdown(bytes, { path: source })).trim();
    if (!content) throw new Error();
    yield { title: "正文", content };
  } catch {
    yield issue("文档正文", "无法解析 iWork 正文，已尝试读取内嵌预览");
  }
  if (!options.visual) return;
  for (const [name, data] of Object.entries(archiveMembers(bytes, true))) {
    if (/\.pdf$/i.test(name)) yield* readPdf(data, source, options);
    else if (!/preview-(?:micro|web)\./i.test(name)) {
      const title = name.startsWith("Data/") ? `嵌入图像 ${name}` : "内嵌预览";
      try { yield { title, content: "", visual: await convertImage(data, name, options) }; }
      catch { yield issue(title, "嵌入图像无法渲染"); }
    }
  }
}

async function* readParts(name: string, bytes: Uint8Array, options: ReadOptions, file?: string, depth = 0): AsyncGenerator<WorkFilePart> {
  const type = ext(name);
  if (type === "pdf" || (type === "ai" && Buffer.from(bytes.subarray(0, 5)).toString() === "%PDF-")) {
    yield* readPdf(bytes, name, options);
  } else if (/^hwpx?$/.test(type)) {
    yield* readHwp(bytes, options);
  } else if (office.test(type)) {
    yield* readOffice(bytes, name, options);
  } else if (type === "doc") {
    const content = await withInputFile(file, name, bytes, async (input) => (await exec("/usr/bin/textutil",
      ["-convert", "txt", "-stdout", input], { signal: options.signal, timeout: 30_000, maxBuffer: 24 * mbi })).stdout);
    yield { title: "正文", content };
  } else if (/^(xls|xlsb|ppt)$/.test(type)) {
    yield* await withInputFile(file, name, bytes, async (input, folder) => {
      const application = "/Applications/LibreOffice.app/Contents/MacOS/soffice";
      const libreOffice = await access(application).then(() => application).catch(() => commandOnMac("soffice"));
      const outputType = type === "ppt" ? "pptx" : "xlsx";
      const converted = path.join(folder, `${path.parse(input).name}.${outputType}`);
      try {
        await exec(libreOffice, ["--headless", "--convert-to", outputType, "--outdir", folder, input], { signal: options.signal, timeout: 60_000 });
      } catch { throw new Error("此旧版 Office 格式需要 LibreOffice 转换"); }
      const parts: WorkFilePart[] = [];
      for await (const part of readOffice(await readFile(converted), converted, options)) parts.push(part);
      return parts;
    });
  } else if (/^ps[db]$/.test(type)) {
    yield* readPsd(bytes, name, options);
  } else if (/^(key|pages|numbers)$/.test(type)) {
    yield* readApple(bytes, name, options);
  } else if (/^(gltf|glb)$/.test(type)) {
    const data = Buffer.from(bytes);
    const document = JSON.parse(type === "glb" ? data.subarray(20, 20 + data.readUInt32LE(12)).toString() : textFromBytes(bytes));
    const { asset, scenes, meshes, materials, animations } = document;
    yield { title: "3D 场景资料", content: JSON.stringify({ asset, scenes, meshes: meshes?.map(({ name }: { name?: string }) => name),
      materials: materials?.map(({ name }: { name?: string }) => name), animations: animations?.map(({ name }: { name?: string }) => name) }, null, 2) };
  } else if (image.test(type) || /^(ai|eps)$/.test(type)) {
    if (type === "svg") yield { title: "SVG 源内容", content: textFromBytes(bytes) };
    if (type === "eps") {
      const content = Buffer.from(bytes).toString("latin1").split(/\r?\n/)
        .filter((line) => /^%%(?:Title|Creator|BoundingBox|Pages|DocumentFonts):/.test(line)).join("\n");
      if (content) yield { title: "EPS 文档信息", content };
    }
    if (options.visual) {
      try { yield { title: "图像", content: "", visual: await convertImage(bytes, name, options, file) }; }
      catch { yield issue("图像", "本机无法渲染此图像格式"); }
    }
  } else if (media.test(type)) {
    yield* readMedia(bytes, name, options, file);
  } else if (type === "zip") {
    if (depth >= 2) throw new Error("压缩包嵌套层级过深");
    for (const [member, data] of Object.entries(archiveMembers(bytes))) {
      options.signal.throwIfAborted();
      if (!isReadableWorkFile(member)) {
        yield issue(member, "压缩包内的格式无法解析");
        continue;
      }
      try {
        for await (const part of readParts(member, data, options, undefined, depth + 1))
          yield { ...part, title: `${member} · ${part.title}` };
      } catch (error) {
        yield issue(member, error instanceof Error ? error.message : "压缩包内的文件无法读取");
      }
    }
  } else if (type === "gz" && !/\.tar\.gz$/i.test(name)) {
    if (depth >= 2) throw new Error("压缩包嵌套层级过深");
    const member = name.slice(0, -3);
    if (bytes.length < 18 || Buffer.from(bytes.subarray(-4)).readUInt32LE() > 96 * mbi) throw new Error("压缩包解压体积过大");
    for await (const part of readParts(member, gunzipSync(bytes), options, undefined, depth + 1))
      yield { ...part, title: `${path.basename(member)} · ${part.title}` };
  } else if (archive.test(type)) {
    if (depth >= 2) throw new Error("压缩包嵌套层级过深");
    const parts = await withInputFile(file, name, bytes, async (input) => {
      const { stdout } = await exec("/usr/bin/tar", ["-tf", input], { signal: options.signal, timeout: 30_000, maxBuffer: 4 * mbi });
      const collected: WorkFilePart[] = [];
      for (const member of stdout.split("\n").filter((entry) => entry && !entry.endsWith("/"))) {
        const clean = member.replace(/^\.\//, "");
        if (!isReadableWorkFile(clean) || clean.startsWith("/") || clean.split("/").some((part) => part.startsWith("."))) continue;
        try {
          const { stdout: data } = await exec("/usr/bin/tar", ["-xOf", input, "--", member],
            { encoding: "buffer", signal: options.signal, timeout: 30_000, maxBuffer: 32 * mbi });
          for await (const part of readParts(clean, data, options, undefined, depth + 1))
            collected.push({ ...part, title: `${clean} · ${part.title}` });
        } catch { collected.push(issue(clean, "无法读取压缩包成员")); }
      }
      return collected;
    });
    yield* parts;
  } else {
    yield { title: "正文", content: textFromBytes(bytes) };
  }
}

export async function* readWorkFileParts(file: string, source: string, size: number, options: ReadOptions) {
  const type = ext(file);
  if (!media.test(type) && size > 128 * mbi) throw new Error("单个非音视频文件超过 128 MiB");
  yield* readParts(source, media.test(type) ? Buffer.alloc(0) : await readFile(file), options, file);
}
