import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { zipSync } from "fflate";
import { OfficeConverter } from "officeparser";
import { readWorkAudio } from "../electron/ai.js";
import { WorkIndex } from "../electron/work-context.js";
import { readWorkFileParts } from "../electron/work-files.js";

test("configured model prereads mixed files and reuses the cached content across index instances", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "translate-files-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = path.join(root, "materials");
  await mkdir(folder);
  const config = { signal: AbortSignal.timeout(10_000), cache: path.join(root, "index"), modelCache: path.join(root, "models") };
  const document = await OfficeConverter.convert(Buffer.from("# Sample size\n\nSection ALPHA document contains 37 participants."), "docx", { parseConfig: { fileType: "md" } });
  const workbook = await OfficeConverter.convert(Buffer.from("Group,Participants\nControl,37\n"), "xlsx", { parseConfig: { fileType: "csv" } });
  await writeFile(path.join(folder, "research.docx"), document.value);
  await writeFile(path.join(folder, "figures.xlsx"), workbook.value);
  await writeFile(path.join(folder, "notes.zip"), zipSync({ "nested/notes.txt": Buffer.from("Archive marker DELTA keeps the source path.") }));
  await writeFile(path.join(folder, "diagram.png"), createCanvas(2, 2).toBuffer("image/png"));
  await writeFile(path.join(folder, "unknown.bin"), Buffer.from([0, 1, 2]));
  await mkdir(path.join(folder, "Tools.app"));
  await writeFile(path.join(folder, "Tools.app", "readme.txt"), "should stay outside the selected material");
  const requests: { source: string; material: string; images: number }[] = [];
  const reader = {
    ...config,
    async read(source: string, material: string, visuals: unknown[]) {
      requests.push({ source, material, images: visuals.length });
      return visuals.length ? "Chart code XERXES" : "Structured notes";
    },
  };
  const index = new WorkIndex(folder, reader);
  const result = await index.refresh();
  assert.equal(result.total, 4);
  assert.equal(result.unreadable, 0);
  assert.equal(result.details?.modelRead, 4);
  assert.equal(result.details?.skipped, 2);
  assert.ok(requests.some(({ source, material }) => source === "research.docx" && material.includes("ALPHA")));
  assert.ok(requests.some(({ source, material }) => source === "figures.xlsx" && /Control[\s|\t,-]+37/.test(material)));
  assert.ok(requests.some(({ source, material }) => source === "notes.zip" && material.includes("nested/notes.txt") && material.includes("DELTA")));
  assert.ok(requests.some(({ source, images }) => source === "diagram.png" && images === 1));
  assert.match(index.search("XERXES")!.sections[0].title, /diagram.png/);
  assert.match(index.search("DELTA")!.sections[0].title, /notes.zip · nested\/notes.txt/);
  requests.length = 0;
  await new WorkIndex(folder, reader).refresh();
  assert.equal(requests.length, 0);
  await writeFile(path.join(folder, "notes.zip"), zipSync({ "nested/notes.txt": Buffer.from("Archive marker GAMMA.") }));
  const changed = new WorkIndex(folder, reader);
  await changed.refresh();
  assert.deepEqual(requests.map(({ source }) => source), ["notes.zip"]);
  assert.match(changed.search("GAMMA")!.sections[0].content, /GAMMA/);
});

test("a failed image read is visible and local text stays searchable when the model is unavailable", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "translate-files-fallback-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = path.join(root, "materials");
  await mkdir(folder);
  await writeFile(path.join(folder, "map.png"), createCanvas(2, 2).toBuffer("image/png"));
  await writeFile(path.join(folder, "note.txt"), "Resilience factor");
  const index = new WorkIndex(folder, {
    cache: path.join(root, "index"), modelCache: root, signal: AbortSignal.timeout(10_000),
    read: async () => { throw new Error("测试模型不可用"); },
  });
  const result = await index.refresh();
  assert.equal(result.unreadable, 1);
  assert.equal(result.details?.partial, 1);
  assert.equal(result.details?.modelRead, 0);
  assert.ok(result.details?.issues.some(({ source, reason }) => source === "map.png" && reason.includes("模型无法读取图像")));
  assert.match(index.search("Resilience")!.sections[0].content, /Resilience/);
});

test("a scanned PDF page is rendered as a model input instead of becoming a filename-only entry", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "translate-scan-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = path.join(root, "scan.pdf");
  const elements = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 120 120] /Contents 4 0 R >>",
    "<< /Length 17 >>\nstream\n0 0 80 80 re f\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = elements.map((element, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${element}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 5\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Root 1 0 R /Size 5 >>\nstartxref\n${xref}\n%%EOF\n`;
  await writeFile(source, pdf);
  const parts = [];
  for await (const part of readWorkFileParts(source, "scan.pdf", (await stat(source)).size,
    { signal: AbortSignal.timeout(10_000), visual: true, modelCache: root })) parts.push(part);
  assert.equal(parts.length, 1);
  assert.equal(parts[0].title, "第 1 页");
  assert.equal(parts[0].content, "");
  assert.ok(parts[0].visual?.data);
});

test("compatible audio requests preserve the selected model and forward a WAV input", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://adapter.test/v1/chat/completions");
    const body = JSON.parse(init.body as string);
    assert.equal(body.model, "my-audio-model");
    assert.equal(body.messages[1].content[1].type, "input_audio");
    assert.deepEqual(body.messages[1].content[1].input_audio, { format: "wav", data: "UklGRg==" });
    return Response.json({ choices: [{ message: { content: '{"transcript":"대조군은 37명입니다."}' } }] });
  });
  const result = await readWorkAudio("clip.wav · 00:00:00", Buffer.from("RIFF"), {
    sonioxKey: "", role: "", terms: "", aiProvider: "compatible", aiBaseUrl: "https://adapter.test/v1",
    aiModel: "my-audio-model", aiApiKey: "test",
  }, AbortSignal.timeout(1000));
  assert.equal(result, "대조군은 37명입니다.");
});
