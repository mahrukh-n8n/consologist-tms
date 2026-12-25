import { describe, expect, it } from "vitest";
import {
  PDFDocument,
  PDFName,
  StandardFonts,
  rgb,
} from "@cantoo/pdf-lib";
import { runPdfOperation, parsePageSelection, type ToolFile } from "./operations";
import { parseToolFiles, parseToolParams } from "./schema";

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3J0wAAAABJRU5ErkJggg==",
  "base64",
);
const JPEG_1X1 = Buffer.from(
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==",
  "base64",
);

async function makePdf(options: { pages?: number; widths?: number[]; text?: string; image?: boolean } = {}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const widths = options.widths ?? Array.from({ length: options.pages ?? 1 }, () => 300);
  let embeddedImage;
  if (options.image) embeddedImage = await doc.embedPng(PNG_1X1);
  for (let i = 0; i < widths.length; i++) {
    const page = doc.addPage([widths[i]!, 400]);
    page.drawText(options.text ?? `Page ${i + 1}`, { x: 20, y: 20, size: 12, font, color: rgb(0, 0, 0) });
    if (embeddedImage) page.drawImage(embeddedImage, { x: 20, y: 100, width: 50, height: 50 });
  }
  return Buffer.from(await doc.save());
}

function pdfFile(name: string, bytes: Buffer): ToolFile {
  return { name, mimeType: "application/pdf", bytes };
}

async function load(bytes: Buffer) {
  return PDFDocument.load(bytes, { updateMetadata: false });
}

async function pageWidths(bytes: Buffer): Promise<number[]> {
  const doc = await load(bytes);
  return doc.getPages().map((page) => Math.round(page.getWidth()));
}

describe("page selection", () => {
  it("parses ranges in listed order and rejects out-of-range pages", () => {
    expect(parsePageSelection("3,1-2", 4, { allowOutOfOrder: true })).toEqual([2, 0, 1]);
    expect(() => parsePageSelection("5", 4)).toThrow(/outside/);
    expect(() => parsePageSelection("bad", 4)).toThrow(/Invalid page selection/);
  });
});

describe("PDF tools operations", () => {
  it("merges PDFs in input order", async () => {
    const [a, b] = [await makePdf({ widths: [100, 110] }), await makePdf({ widths: [200, 210, 220] })];
    const outputs = await runPdfOperation("merge-pdfs", {}, { files: [pdfFile("a.pdf", a), pdfFile("b.pdf", b)] });
    expect(outputs).toHaveLength(1);
    expect(await pageWidths(outputs[0]!.bytes)).toEqual([100, 110, 200, 210, 220]);
  });

  it("splits by chunk size and by page groups", async () => {
    const source = await makePdf({ pages: 5 });
    const every = await runPdfOperation("split-pdf", { mode: "every-n-pages", chunkSize: 2 }, { source: [pdfFile("f.pdf", source)] });
    expect(every).toHaveLength(3);
    expect((await load(every[0]!.bytes)).getPageCount()).toBe(2);
    expect((await load(every[2]!.bytes)).getPageCount()).toBe(1);
    expect(every[0]!.fileName).toBe("f-part-1.pdf");

    const grouped = await runPdfOperation("split-pdf", { mode: "by-ranges", ranges: "1-2, 3-5" }, { source: [pdfFile("f.pdf", source)] });
    expect(grouped).toHaveLength(2);
    expect((await load(grouped[1]!.bytes)).getPageCount()).toBe(3);
  });

  it("extracts selected pages", async () => {
    const source = await makePdf({ widths: [100, 200, 300] });
    const [out] = await runPdfOperation("extract-pages", { pages: "1,3" }, { source: [pdfFile("f.pdf", source)] });
    expect(await pageWidths(out!.bytes)).toEqual([100, 300]);
  });

  it("removes pages and refuses to remove every page", async () => {
    const source = await makePdf({ widths: [100, 200, 300] });
    const [out] = await runPdfOperation("remove-pages", { pages: "2" }, { source: [pdfFile("f.pdf", source)] });
    expect(await pageWidths(out!.bytes)).toEqual([100, 300]);
    await expect(runPdfOperation("remove-pages", { pages: "1-3" }, { source: [pdfFile("f.pdf", source)] })).rejects.toThrow(/At least one page/);
  });

  it("reorders pages and appends omitted pages", async () => {
    const source = await makePdf({ widths: [100, 200, 300] });
    const [out] = await runPdfOperation("reorder-pages", { order: "3,1" }, { source: [pdfFile("f.pdf", source)] });
    expect(await pageWidths(out!.bytes)).toEqual([300, 100, 200]);
  });

  it("rotates pages", async () => {
    const source = await makePdf({ pages: 2 });
    const [out] = await runPdfOperation("rotate-pages", { pages: "1", angle: 90 }, { source: [pdfFile("f.pdf", source)] });
    const doc = await load(out!.bytes);
    expect(doc.getPage(0).getRotation().angle).toBe(90);
    expect(doc.getPage(1).getRotation().angle).toBe(0);
  });

  it("crops pages", async () => {
    const source = await makePdf({ pages: 1 });
    const [out] = await runPdfOperation("crop-pages", { pages: "all", top: 10, right: 20, bottom: 30, left: 40 }, { source: [pdfFile("f.pdf", source)] });
    const box = (await load(out!.bytes)).getPage(0).getCropBox();
    expect(box).toMatchObject({ x: 40, y: 30, width: 240, height: 360 });
  });

  it("inserts pages from another PDF at a position", async () => {
    const base = await makePdf({ widths: [100, 110] });
    const source = await makePdf({ widths: [200, 210] });
    const [out] = await runPdfOperation("insert-pages", { sourcePages: "1", position: 2 }, {
      base: [pdfFile("base.pdf", base)],
      source: [pdfFile("src.pdf", source)],
    });
    expect(await pageWidths(out!.bytes)).toEqual([100, 200, 110]);
  });

  it("adds blank pages with the chosen size", async () => {
    const source = await makePdf({ pages: 1 });
    const [out] = await runPdfOperation("add-blank-pages", { count: 2, position: 0, size: "letter" }, { source: [pdfFile("f.pdf", source)] });
    const doc = await load(out!.bytes);
    expect(doc.getPageCount()).toBe(3);
    expect(doc.getPage(2).getSize()).toEqual({ width: 612, height: 792 });
  });

  it("duplicates pages at the end", async () => {
    const source = await makePdf({ widths: [100, 200] });
    const [out] = await runPdfOperation("duplicate-pages", { pages: "1", copies: 2 }, { source: [pdfFile("f.pdf", source)] });
    expect(await pageWidths(out!.bytes)).toEqual([100, 200, 100, 100]);
  });

  it("overlays one PDF page onto base pages", async () => {
    const base = await makePdf({ pages: 2 });
    const overlay = await makePdf({ pages: 1, text: "STAMP" });
    const [out] = await runPdfOperation("overlay-pdf", { pages: "1-2", overlayPage: 1, fit: "fit", opacity: 0.5 }, {
      base: [pdfFile("base.pdf", base)],
      overlay: [pdfFile("overlay.pdf", overlay)],
    });
    const doc = await load(out!.bytes);
    expect(doc.getPageCount()).toBe(2);
    const xObjects = doc.getPage(0).node.Resources()?.lookup(PDFName.of("XObject"));
    expect(xObjects).toBeTruthy();
  });

  it("adds tiled and centered watermarks", async () => {
    const source = await makePdf({ pages: 2 });
    for (const tile of [true, false]) {
      const [out] = await runPdfOperation("add-watermark", { text: "CONFIDENTIAL", tile, opacity: 0.2, pages: "all" }, { source: [pdfFile("f.pdf", source)] });
      const doc = await load(out!.bytes);
      expect(doc.getPageCount()).toBe(2);
      expect(out!.bytes.length).toBeGreaterThan(source.length);
    }
  });

  it("adds page numbers in custom format", async () => {
    const source = await makePdf({ pages: 3 });
    const [out] = await runPdfOperation("add-page-numbers", {
      pages: "all",
      format: "custom",
      customFormat: "Page {page} / {total}",
      position: "top-right",
      startNumber: 1,
    }, { source: [pdfFile("f.pdf", source)] });
    expect((await load(out!.bytes)).getPageCount()).toBe(3);
    expect(out!.bytes.length).toBeGreaterThan(source.length);
  });

  it("adds wrapped, aligned and rotated text", async () => {
    const source = await makePdf({ pages: 1 });
    const [out] = await runPdfOperation("add-text", {
      text: "Hello world this is a longer wrapped paragraph",
      pages: "all",
      position: "center",
      width: 120,
      align: "center",
      rotation: 15,
      opacity: 0.6,
      color: "#336699",
      fontSize: 16,
    }, { source: [pdfFile("f.pdf", source)] });
    expect((await load(out!.bytes)).getPageCount()).toBe(1);
    expect(out!.bytes.length).toBeGreaterThan(source.length);
  });

  it("adds PNG and JPEG images", async () => {
    const source = await makePdf({ pages: 1 });
    for (const [name, bytes, mime] of [
      ["logo.png", PNG_1X1, "image/png"],
      ["photo.jpg", JPEG_1X1, "image/jpeg"],
    ] as const) {
      const [out] = await runPdfOperation("add-image", {
        width: 80,
        height: 0,
        keepAspect: true,
        position: "bottom-right",
        rotation: 10,
        opacity: 0.8,
      }, { source: [pdfFile("f.pdf", source)], image: [{ name, mimeType: mime, bytes }] });
      const doc = await load(out!.bytes);
      const xObjects = doc.getPage(0).node.Resources()?.lookup(PDFName.of("XObject"));
      expect(xObjects).toBeTruthy();
    }
    await expect(runPdfOperation("add-image", { width: 10 }, {
      source: [pdfFile("f.pdf", source)],
      image: [{ name: "bad.gif", mimeType: "image/gif", bytes: Buffer.from("GIF89a") }],
    })).rejects.toThrow(/PNG and JPEG/);
  });

  it("draws rectangle, ellipse and line shapes", async () => {
    const source = await makePdf({ pages: 1 });
    for (const shape of ["rectangle", "ellipse", "line"]) {
      const [out] = await runPdfOperation("draw-shape", {
        shape,
        pages: "all",
        x: 10,
        y: 10,
        width: 100,
        height: 50,
        fill: true,
        fillColor: "#FFFFFF",
        borderColor: "#000000",
        borderWidth: 2,
        opacity: 0.9,
      }, { source: [pdfFile("f.pdf", source)] });
      expect(out!.bytes.length).toBeGreaterThan(source.length);
    }
  });

  it("removes raster images while keeping page content", async () => {
    const source = await makePdf({ pages: 1, image: true, text: "KEEP ME" });
    const [out] = await runPdfOperation("remove-images", { pages: "all" }, { source: [pdfFile("f.pdf", source)] });
    const doc = await load(out!.bytes);
    const xObjects = doc.getPage(0).node.Resources()?.lookup(PDFName.of("XObject"));
    const entries = xObjects && typeof xObjects === "object" && "entries" in xObjects
      ? [...(xObjects as { entries: () => [unknown, unknown][] }).entries()]
      : [];
    expect(entries).toHaveLength(0);
    await expect(runPdfOperation("remove-images", { pages: "all" }, { source: [pdfFile("plain.pdf", await makePdf({ pages: 1 }))] })).rejects.toThrow(/No removable/);
  });

  it("edits and clears metadata", async () => {
    const source = await makePdf({ pages: 1 });
    const [out] = await runPdfOperation("edit-metadata", {
      title: "Quarterly report",
      author: "Consologist",
      subject: "Finance",
      keywords: "invoice, 2026",
      creator: "TMS",
      producer: "TMS",
      creationDate: "2026-01-02",
      modificationDate: "2026-02-03",
    }, { source: [pdfFile("f.pdf", source)] });
    const doc = await load(out!.bytes);
    expect(doc.getTitle()).toBe("Quarterly report");
    expect(doc.getAuthor()).toBe("Consologist");
    expect(doc.getKeywords()).toBe("invoice 2026");
    expect(doc.getCreationDate()?.toISOString().slice(0, 10)).toBe("2026-01-02");
    expect(doc.getModificationDate()?.toISOString().slice(0, 10)).toBe("2026-02-03");

    const [cleared] = await runPdfOperation("edit-metadata", { title: "", clearUnset: true }, { source: [pdfFile("f.pdf", out!.bytes)] });
    expect((await load(cleared!.bytes)).getTitle() ?? "").toBe("");
  });

  it("attaches files to a PDF", async () => {
    const source = await makePdf({ pages: 1 });
    const [out] = await runPdfOperation("attach-file", {
      description: "Supporting notes",
      attachmentName: "notes.txt",
    }, {
      source: [pdfFile("f.pdf", source)],
      attachment: [{ name: "notes.txt", mimeType: "text/plain", bytes: Buffer.from("hello attachment") }],
    });
    const doc = await load(out!.bytes);
    const attachments = doc.getAttachments();
    expect(attachments.map((a) => a.name)).toContain("notes.txt");
    expect(Buffer.from(attachments[0]!.data).toString()).toBe("hello attachment");
  });

  it("rejects malformed PDFs and unknown tools", async () => {
    await expect(runPdfOperation("rotate-pages", {}, { source: [{ name: "bad.pdf", mimeType: "application/pdf", bytes: Buffer.from("not a pdf") }] })).rejects.toThrow(/not a readable PDF/);
    await expect(runPdfOperation("nope", {}, {})).rejects.toThrow(/Unknown PDF tool/);
  });
});

describe("tool input validation", () => {
  it("normalizes and validates tool params from catalog fields", () => {
    expect(parseToolParams("add-text", { text: "Hello", fontSize: "18", opacity: "0.5", color: "#fff", align: "center", position: "custom", rotate: "x" })).toMatchObject({
      text: "Hello",
      fontSize: 18,
      opacity: 0.5,
      color: "#fff",
      align: "center",
      position: "custom",
    });
    expect(() => parseToolParams("add-text", { text: "" })).toThrow(/required/);
    expect(() => parseToolParams("add-text", { text: "Hi", fontSize: "abc" })).toThrow(/must be a number/);
    expect(() => parseToolParams("add-text", { text: "Hi", color: "red" })).toThrow(/hex color/);
    expect(() => parseToolParams("add-text", { text: "Hi", align: "justify" })).toThrow(/unsupported value/);
  });

  it("enforces file kinds, counts and size limits", () => {
    const pdf = { name: "a.pdf", mimeType: "application/pdf", bytes: Buffer.from("%PDF-1.7") };
    expect(parseToolFiles("merge-pdfs", { files: [pdf, { ...pdf, name: "b.pdf" }] }).files).toHaveLength(2);
    expect(() => parseToolFiles("merge-pdfs", { files: [pdf] })).toThrow(/at least 2/);
    expect(() => parseToolFiles("rotate-pages", { source: [{ ...pdf, name: "a.txt", mimeType: "text/plain" }] })).toThrow(/must be a PDF/);
    expect(() => parseToolFiles("add-image", { source: [pdf], image: [{ name: "x.gif", mimeType: "image/gif", bytes: Buffer.from("x") }] })).toThrow(/PNG or JPEG/);
    expect(() => parseToolFiles("rotate-pages", { source: [{ ...pdf, bytes: Buffer.alloc(21 * 1024 * 1024) }] })).toThrow(/20 MB/);
  });

  it("merges params from FormData", () => {
    const form = new FormData();
    form.set("param.text", "Hi there");
    form.set("param.tile", "false");
    form.set("param.fontSize", "20");
    expect(parseToolParams("add-watermark", form)).toMatchObject({ text: "Hi there", tile: false, fontSize: 20 });
  });
});
