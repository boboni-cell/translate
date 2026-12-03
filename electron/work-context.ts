import { createHash, randomUUID } from "node:crypto";
import { mkdir, opendir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { isReadableWorkFile, readWorkFileParts } from "./work-files.js";
import type { WorkIndexDetails } from "./types.js";

export type WorkSection = { title: string; content: string };
export type WorkVisual = { source: string; mimeType: "image/jpeg"; data: string };
export type WorkContext = {
  folder: string;
  source: string;
  modifiedAt: number;
  sections: WorkSection[];
  recentSources: string[];
  visuals?: WorkVisual[];
};

export function parseWorkNote(markdown: string): WorkSection[] {
  const text = markdown.replace(/^---\s*\n[\s\S]*?\n---\s*\n?/, "").trim();
  const blocks: { heading: string; lines: string[] }[] = [{ heading: "工作内容", lines: [] }];
  for (const line of text.split(/\r?\n/)) {
    const heading = line.match(/^#{1,6}\s+(.+?)\s*$/);
    if (heading) blocks.push({ heading: heading[1].replace(/[*_`]/g, "").trim(), lines: [] });
    else blocks.at(-1)!.lines.push(line);
  }
  return blocks
    .map(({ heading, lines }) => ({
      title: heading,
      content: lines.join("\n").replace(/!\[\[[^\]]+\]\]/g, "[附件]").trim(),
    }))
    .filter((section) => section.content);
}

function dateInName(file: string) {
  const match = path.basename(file).match(/(20\d{2})-(\d{2})-(\d{2})/);
  return match ? Number(`${match[1]}${match[2]}${match[3]}`) : 0;
}

export function rankWorkFiles<T extends { file: string; modifiedAt: number }>(files: T[]) {
  return [...files].sort((a, b) => {
    const daily = Number(/每日记录|日报/i.test(b.file)) - Number(/每日记录|日报/i.test(a.file));
    if (daily) return daily;
    const date = dateInName(b.file) - dateInName(a.file);
    if (date) return date;
    return b.modifiedAt - a.modifiedAt;
  });
}

async function findWorkFiles(root: string, signal?: AbortSignal) {
  const files: { file: string; modifiedAt: number; version: string; size: number }[] = [];
  const skipped = new Map<string, number>();
  function skip(format: string) { skipped.set(format, (skipped.get(format) ?? 0) + 1); }
  async function visit(directory: string) {
    const entries = await opendir(directory);
    for await (const entry of entries) {
      signal?.throwIfAborted();
      if (entry.name.startsWith(".")) continue;
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (/\.(app|framework|sdk|bundle|plugin|appex|kext|xcassets)$/i.test(entry.name)) {
          if (signal) skip(path.extname(entry.name).toLowerCase());
        } else if (entry.name !== "node_modules") await visit(target);
      } else if (entry.isFile()) {
        if (!(signal ? isReadableWorkFile(entry.name) : /\.(md|txt|pdf|png|jpe?g|webp)$/i.test(entry.name))) {
          if (signal) skip(path.extname(entry.name).toLowerCase() || "无扩展名");
          continue;
        }
        const info = await stat(target).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
        });
        const limit = /\.(pdf|png|jpe?g|webp)$/i.test(entry.name) ? 20 * 1024 * 1024 : 1024 * 1024;
        if (info && info.size > 0 && (signal || info.size <= limit))
          files.push({ file: target, modifiedAt: info.mtimeMs, size: info.size, version: `${info.ino}:${info.mtimeMs}:${info.ctimeMs}:${info.size}` });
      }
    }
  }
  await visit(root);
  return { files, skipped: [...skipped].sort((a, b) => b[1] - a[1]) };
}

async function readWorkFile(file: string) {
  if (/\.(png|jpe?g|webp)$/i.test(file)) return "";
  if (!/\.pdf$/i.test(file)) return readFile(file, "utf8");
  const bytes = new Uint8Array(await readFile(file));
  const loadingTask = getDocument({ data: bytes, useSystemFonts: true });
  try {
    const document = await loadingTask.promise;
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items.map((item) => "str" in item ? item.str : "").join(" ").trim();
      if (text) pages.push(`## 第 ${pageNumber} 页\n${text}`);
      page.cleanup();
    }
    return pages.join("\n\n");
  } finally {
    await loadingTask.destroy();
  }
}

async function imageVisual(file: string, source: string) {
  const image = await loadImage(await readFile(file));
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = createCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  return { source, mimeType: "image/jpeg" as const, data: canvas.toBuffer("image/jpeg", 82).toString("base64") };
}

async function pdfVisuals(file: string, source: string) {
  const loadingTask = getDocument({ data: new Uint8Array(await readFile(file)), useSystemFonts: true });
  try {
    const document = await loadingTask.promise;
    const visuals: { source: string; mimeType: "image/jpeg"; data: string }[] = [];
    for (let pageNumber = 1; pageNumber <= Math.min(document.numPages, 3); pageNumber++) {
      const page = await document.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(2, 1400 / Math.max(base.width, base.height)) });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvas: canvas as never, canvasContext: canvas.getContext("2d") as never, viewport }).promise;
      visuals.push({ source: `${source} · 第 ${pageNumber} 页`, mimeType: "image/jpeg", data: canvas.toBuffer("image/jpeg", 82).toString("base64") });
    }
    return visuals;
  } finally {
    await loadingTask.destroy();
  }
}

type FileRead = { sections: WorkSection[]; issue?: string; modelRead?: boolean };
type IndexedFile = FileRead & { version: string; chunks: { evidence: Evidence; terms: Set<string> }[] };
type Evidence = WorkSection & { source: string };
type ModelReader = {
  cache: string;
  modelCache: string;
  signal: AbortSignal;
  read: (source: string, material: string, visuals: WorkVisual[]) => Promise<string>;
  readAudio?: (source: string, wav: Buffer) => Promise<string | undefined>;
};
const visualFile = /\.(pdf|png|jpe?g|webp)$/i;

async function readWithModel(file: string, source: string, version: string, size: number, reader: ModelReader): Promise<FileRead> {
  const cacheFile = path.join(reader.cache, createHash("sha256").update(source).digest("hex") + ".json");
  try {
    const cached = JSON.parse(await readFile(cacheFile, "utf8")) as FileRead & { version: string };
    if (cached.version === version && cached.modelRead && Array.isArray(cached.sections)) return cached;
  } catch { /* Newly selected or changed files get parsed below. */ }

  const sections: WorkSection[] = [];
  const summaries: WorkSection[] = [];
  let problem: string | undefined;
  let pending = "";
  let modelAvailable = true;
  async function read(title: string, material: string, visuals: WorkVisual[] = []) {
    if (!modelAvailable && !visuals.length) return;
    reader.signal.throwIfAborted();
    try {
      summaries.push({ title: `${title} · AI 预读`, content: await reader.read(source, material, visuals) });
    } catch (error) {
      reader.signal.throwIfAborted();
      const message = error instanceof Error ? error.message : "模型读取失败";
      problem ??= visuals.length ? `模型无法读取图像：${message}` : message;
      if (!visuals.length) modelAvailable = false;
    }
  }
  async function flush() {
    if (!pending) return;
    const material = pending;
    pending = "";
    const title = material.split("\n", 1)[0].slice(0, 130);
    await read(title, material);
  }

  try {
    for await (const part of readWorkFileParts(file, source, size, {
      signal: reader.signal, visual: true, modelCache: reader.modelCache, readAudio: reader.readAudio,
    })) {
      if (part.issue) problem ??= `${part.title}：${part.issue}`;
      const markdown = /\.(md|markdown|key|pages|numbers)$/i.test(file) && part.title === "正文";
      const slices = markdown ? parseWorkNote(part.content) : [part];
      const frontmatter = markdown ? part.content.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/)?.[1] : undefined;
      if (frontmatter) slices.unshift({ title: "文件元数据", content: frontmatter });
      sections.push(...slices.filter((section) => section.content.trim()).map(({ title, content }) => ({ title, content })));
      if (part.visual) {
        await flush();
        await read(part.title, `${part.title}\n${part.content.slice(0, 6600)}`, [part.visual]);
      }
      for (const section of slices) {
        const startingAt = part.visual && section === part ? 6600 : 0;
        for (let offset = startingAt; offset < section.content.length; offset += 6600) {
          const text = `${section.title}\n${section.content.slice(offset, offset + 6600)}`;
          if (pending.length + text.length > 7000) await flush();
          pending += (pending ? "\n\n" : "") + text;
        }
      }
    }
  } catch (error) {
    reader.signal.throwIfAborted();
    problem ??= error instanceof Error ? error.message : "文件无法读取";
  }
  await flush();
  if (!sections.length && !summaries.length) problem ??= "没有提取到可检索的内容";
  const output = { sections: [...sections, ...summaries], ...(problem && { issue: problem.slice(0, 320) }), modelRead: summaries.length > 0 };
  if (output.modelRead && !problem) {
    const temporary = `${cacheFile}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify({ ...output, version }), { mode: 0o600 }).then(() => rename(temporary, cacheFile)).catch(() => {});
  }
  return output;
}

function searchTerms(text: string) {
  const terms = new Set<string>();
  for (const run of text.normalize("NFKC").toLowerCase().match(/[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]+|[a-z0-9]+/gu) ?? []) {
    if (/^[a-z0-9]+$/.test(run)) {
      if (run.length > 1) terms.add(run);
      continue;
    }
    const chars = [...run];
    for (let i = 1; i < chars.length; i++) terms.add(chars[i - 1] + chars[i]);
  }
  return terms;
}

export class WorkIndex {
  private files = new Map<string, IndexedFile>();
  private rendered = new Map<string, { version: string; visuals: WorkVisual[] }>();
  private postings = new Map<string, Evidence[]>();
  private preview?: WorkContext;

  constructor(readonly folder: string, private readonly reader?: ModelReader) {}

  async refresh(progress: (done: number, total: number, unreadable: number, details?: WorkIndexDetails) => void = () => {}, retryIncomplete = false) {
    const discovery = await findWorkFiles(this.folder, this.reader?.signal);
    const files = rankWorkFiles(discovery.files);
    if (this.reader) await mkdir(this.reader.cache, { recursive: true, mode: 0o700 }).catch(() => {});
    const details: WorkIndexDetails | undefined = this.reader ? {
      modelRead: 0, partial: 0, skipped: discovery.skipped.reduce((total, [, count]) => total + count, 0),
      skippedFormats: discovery.skipped.slice(0, 12).map(([format, count]) => ({ format, count })), issues: [],
    } : undefined;
    const next = new Map<string, IndexedFile>();
    const postings = new Map<string, Evidence[]>();
    if (this.reader && !this.preview) this.postings = postings;
    let unreadable = 0;
    const report = (done: number) => progress(done, files.length, unreadable, details ? { ...details, issues: [...details.issues] } : undefined);
    report(0);
    for (const [i, item] of files.entries()) {
      const source = path.relative(this.folder, item.file);
      let indexed = this.files.get(source);
      this.reader?.signal.throwIfAborted();
      if (indexed?.version !== item.version || (retryIncomplete && indexed.issue)) {
        let result: FileRead;
        if (this.reader) {
          result = await readWithModel(item.file, source, item.version, item.size, this.reader);
        } else {
          try { result = { sections: parseWorkNote(await readWorkFile(item.file)) }; }
          catch { result = { sections: [], issue: "文件无法读取" }; }
        }
        const { sections } = result;
        const chunks: IndexedFile["chunks"] = [];
        for (const section of sections.length ? sections : [{ title: "", content: "" }]) {
          for (let offset = 0; offset < Math.max(1, section.content.length); offset += 1000) {
            const content = section.content.slice(offset, offset + 1100);
            const title = section.title ? `${source} · ${section.title}` : source;
            chunks.push({ evidence: { source, title, content }, terms: searchTerms(`${title}\n${content}`) });
          }
        }
        indexed = { ...result, version: item.version, chunks };
      }
      next.set(source, indexed);
      if (indexed.issue && !indexed.sections.length) unreadable++;
      if (details) {
        if (indexed.modelRead) details.modelRead++;
        if (indexed.issue && indexed.sections.length) details.partial++;
        if (indexed.issue && details.issues.length < 50) details.issues.push({ source, reason: indexed.issue });
      }
      for (const { evidence, terms } of indexed.chunks) {
        for (const term of terms) {
          let matches = postings.get(term);
          if (!matches) postings.set(term, matches = []);
          matches.push(evidence);
        }
      }
      if ((i + 1) % 10 === 0 || i + 1 === files.length) report(i + 1);
    }

    const recent = files.filter((item) => {
      const entry = next.get(path.relative(this.folder, item.file))!;
      return !entry.issue || entry.sections.length;
    }).slice(0, 8);
    const recentSources = recent.map((item) => path.relative(this.folder, item.file));
    const sections: WorkSection[] = [];
    let remaining = 80_000;
    for (const source of recentSources) {
      for (const section of next.get(source)!.sections.slice(0, 20)) {
        if (remaining <= 0 || sections.length >= 40) break;
        const content = section.content.slice(0, remaining);
        sections.push({ title: `${source} · ${section.title}`, content });
        remaining -= content.length;
      }
    }
    const visuals: WorkVisual[] = [];
    const rendered = new Map<string, { version: string; visuals: WorkVisual[] }>();
    for (const item of this.reader ? [] : recent.filter(({ file }) => visualFile.test(file))) {
      if (visuals.length >= 4) break;
      const source = path.relative(this.folder, item.file);
      let cached = this.rendered.get(source);
      if (cached?.version !== item.version || !cached.visuals.length) {
        let images: WorkVisual[] = [];
        try {
          images = /\.pdf$/i.test(item.file) ? await pdfVisuals(item.file, source) : [await imageVisual(item.file, source)];
        } catch { /* The text index remains available when rendering fails. */ }
        cached = { version: item.version, visuals: images };
      }
      rendered.set(source, cached);
      visuals.push(...cached.visuals.slice(0, 4 - visuals.length));
    }
    if (!sections.length && visuals.length)
      sections.push({ title: "视觉文件", content: visuals.map((visual) => visual.source).join("\n") });

    this.files = next;
    this.rendered = rendered;
    this.postings = postings;
    this.preview = recent.length ? {
      folder: this.folder,
      source: `${recentSources[0]}${recent.length > 1 ? `（另含 ${recent.length - 1} 个文件）` : ""}`,
      modifiedAt: recent[0].modifiedAt, sections, recentSources,
      visuals: visuals.length ? visuals : undefined,
    } : undefined;
    return { total: files.length, unreadable, ...(details && { details }) };
  }

  latest() {
    if (!this.preview) throw new Error("所选文件夹中没有可索引的文件。");
    const { visuals: _, ...preview } = this.preview;
    return preview;
  }

  search(question: string, fallback = false, related = ""): WorkContext | undefined {
    const scores = new Map<Evidence, number>();
    const primary = searchTerms(question);
    const terms = new Set([...primary, ...searchTerms(related)]);
    for (const term of terms) {
      const matches = this.postings.get(term);
      if (!matches) continue;
      const weight = (primary.has(term) ? 1 : 0.2) / Math.sqrt(matches.length);
      for (const match of matches) scores.set(match, (scores.get(match) ?? 0) + weight);
    }
    const ranked = [...scores].sort((a, b) => b[1] - a[1]).map(([match]) => match);
    const sections = ranked.filter((match) => match.content).slice(0, 6);
    const sources = new Set(ranked.slice(0, 6).map((match) => match.source));
    const visuals = fallback || !sections.length
      ? [...sources].flatMap((source) => this.rendered.get(source)?.visuals ?? []).slice(0, 4)
      : [];
    if (!sections.length && !visuals.length) return fallback ? this.preview : undefined;
    const usedSources = [...new Set([
      ...sections.map((section) => section.source),
      ...visuals.map((visual) => visual.source),
    ])];
    return {
      folder: this.folder,
      source: usedSources.join("、"),
      modifiedAt: this.preview?.modifiedAt ?? 0,
      sections,
      recentSources: usedSources,
      visuals: visuals.length ? visuals : undefined,
    };
  }
}
