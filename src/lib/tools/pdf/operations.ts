import {
  PDFDocument,
  PDFName,
  PDFArray,
  StandardFonts,
  degrees,
  rgb,
  pushGraphicsState,
  popGraphicsState,
  setGraphicsState,
  decodePDFRawStream,
  type PDFFont,
  type PDFPage,
  type PDFImage,
  type Color,
  type RGB,
} from "@cantoo/pdf-lib";

export type ToolParamValue = string | number | boolean;
export type ToolParams = Record<string, ToolParamValue>;
export type ToolFile = { name: string; mimeType: string; bytes: Buffer };
export type ToolOutputFile = { fileName: string; mimeType: string; bytes: Buffer };
export type ToolFileMap = Record<string, ToolFile[]>;

const A4: [number, number] = [595.28, 841.89];
const LETTER: [number, number] = [612, 792];
const LEGAL: [number, number] = [612, 1008];

function str(params: ToolParams, key: string, fallback = ""): string {
  const value = params[key];
  if (value === undefined || value === null) return fallback;
  return String(value);
}

function num(params: ToolParams, key: string, fallback: number): number {
  const value = params[key];
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  return fallback;
}

function bool(params: ToolParams, key: string, fallback: boolean): boolean {
  const value = params[key];
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value === "true" || value === "on" || value === "1";
  return fallback;
}

function getFiles(files: ToolFileMap, name: string): ToolFile[] {
  return files[name] ?? [];
}

function requireFile(files: ToolFileMap, name: string): ToolFile {
  const file = getFiles(files, name)[0];
  if (!file) throw new Error(`A file is required for "${name}".`);
  if (file.bytes.length === 0) throw new Error(`"${file.name}" is empty.`);
  return file;
}

async function loadPdf(file: ToolFile): Promise<PDFDocument> {
  try {
    if (file.bytes.subarray(0, 5).toString("latin1") !== "%PDF-") {
      throw new Error("Missing PDF header");
    }
    return await PDFDocument.load(file.bytes, { updateMetadata: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/encrypt/i.test(message)) {
      throw new Error(`"${file.name}" is encrypted or password-protected and cannot be edited.`);
    }
    throw new Error(`"${file.name}" is not a readable PDF file.`);
  }
}

const STANDARD_FONTS: Record<string, StandardFonts> = {
  Helvetica: StandardFonts.Helvetica,
  "Helvetica-Bold": StandardFonts.HelveticaBold,
  "Helvetica-Oblique": StandardFonts.HelveticaOblique,
  TimesRoman: StandardFonts.TimesRoman,
  "TimesRoman-Bold": StandardFonts.TimesRomanBold,
  Courier: StandardFonts.Courier,
  "Courier-Bold": StandardFonts.CourierBold,
};

async function embedFont(doc: PDFDocument, name: string): Promise<PDFFont> {
  return doc.embedFont(STANDARD_FONTS[name] ?? StandardFonts.Helvetica);
}

function parseColor(hexRaw: string): RGB {
  const hex = hexRaw.trim().replace(/^#/, "");
  const expanded =
    hex.length === 3
      ? hex.split("").map((c) => c + c).join("")
      : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(expanded)) {
    throw new Error(`Invalid color "${hexRaw}". Use a hex value like #112233.`);
  }
  const int = parseInt(expanded, 16);
  return rgb(((int >> 16) & 255) / 255, ((int >> 8) & 255) / 255, (int & 255) / 255);
}

/** Parse 1-based page numbers/ranges. Returns unique 0-based indices in listed order. */
export function parsePageSelection(
  spec: string,
  total: number,
  options: { allowEmpty?: boolean; allowDuplicates?: boolean; allowOutOfOrder?: boolean } = {},
): number[] {
  const raw = (spec ?? "").trim();
  if (!raw || raw.toLowerCase() === "all") {
    if (options.allowEmpty === false) throw new Error("Select at least one page.");
    return Array.from({ length: total }, (_, i) => i);
  }
  const indices: number[] = [];
  const seen = new Set<number>();
  for (const token of raw.split(/[,\s]+/).filter(Boolean)) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(token);
    if (!match) throw new Error(`Invalid page selection "${token}". Use numbers and ranges like 1-3,5.`);
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (start < 1 || end < start || end > total) {
      throw new Error(`Page selection "${token}" is outside this document's ${total} page${total === 1 ? "" : "s"}.`);
    }
    for (let page = start; page <= end; page++) {
      const index = page - 1;
      if (seen.has(index)) {
        if (!options.allowDuplicates) continue;
      }
      seen.add(index);
      indices.push(index);
    }
  }
  if (indices.length === 0 && options.allowEmpty === false) {
    throw new Error("Select at least one page.");
  }
  if (options.allowOutOfOrder === false) indices.sort((a, b) => a - b);
  return indices;
}

function parsePageGroups(spec: string, total: number): number[][] {
  const groups = spec.split(",").map((part) => part.trim()).filter(Boolean);
  if (groups.length < 2) {
    throw new Error("Enter at least two comma-separated page groups, e.g. 1-3, 4-6.");
  }
  return groups.map((group) => parsePageSelection(group, total, { allowEmpty: false }));
}

async function copyMetadata(source: PDFDocument, target: PDFDocument): Promise<void> {
  try {
    const title = source.getTitle();
    if (title !== undefined) target.setTitle(title);
    const author = source.getAuthor();
    if (author !== undefined) target.setAuthor(author);
    const subject = source.getSubject();
    if (subject !== undefined) target.setSubject(subject);
    const keywords = source.getKeywords();
    if (keywords !== undefined) target.setKeywords(keywords.split(/\s+/).filter(Boolean));
    const creator = source.getCreator();
    if (creator !== undefined) target.setCreator(creator);
    const producer = source.getProducer();
    if (producer !== undefined) target.setProducer(producer);
    const created = source.getCreationDate();
    if (created !== undefined) target.setCreationDate(created);
    const modified = source.getModificationDate();
    if (modified !== undefined) target.setModificationDate(modified);
  } catch {
    // Metadata is optional and may use unsupported encodings.
  }
}

function baseName(name: string, suffix: string, ext = ".pdf"): string {
  const cleaned = name.replace(/\.[^.]+$/, "") || "document";
  return `${cleaned}${suffix}${ext}`;
}

async function save(doc: PDFDocument): Promise<Buffer> {
  const bytes = await doc.save();
  return Buffer.from(bytes);
}

function ensureResources(page: PDFPage): import("@cantoo/pdf-lib").PDFDict {
  const existing = page.node.Resources();
  if (existing) return existing;
  const created = page.doc.context.obj({});
  page.node.set(PDFName.of("Resources"), created);
  return created;
}

function withOpacity(page: PDFPage, opacity: number, draw: () => void): void {
  if (opacity >= 0.999) {
    draw();
    return;
  }
  const key = `ReaOpacity${Math.round(opacity * 1000)}`;
  const resources = ensureResources(page);
  const existing = resources.lookup(PDFName.of("ExtGState"));
  const dict =
    existing && typeof existing === "object" && "set" in existing
      ? (existing as import("@cantoo/pdf-lib").PDFDict)
      : page.doc.context.obj({});
  dict.set(
    PDFName.of(key),
    page.doc.context.obj({ Type: "ExtGState", ca: opacity, CA: opacity }),
  );
  resources.set(PDFName.of("ExtGState"), dict);
  page.pushOperators(pushGraphicsState(), setGraphicsState(key));
  draw();
  page.pushOperators(popGraphicsState());
}

function parseDateOnly(value: string, label: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`${label} must use YYYY-MM-DD.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw new Error(`${label} is not a valid date.`);
  return date;
}

function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string[] {
  const result: string[] = [];
  for (const paragraph of text.replace(/\r\n/g, "\n").split("\n")) {
    if (!paragraph.trim()) {
      result.push("");
      continue;
    }
    if (maxWidth <= 0) {
      result.push(paragraph);
      continue;
    }
    const words = paragraph.split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) result.push(current);
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        current = word;
      } else {
        let piece = "";
        for (const char of word) {
          if (font.widthOfTextAtSize(piece + char, size) > maxWidth && piece) {
            result.push(piece);
            piece = char;
          } else {
            piece += char;
          }
        }
        current = piece;
      }
    }
    if (current) result.push(current);
  }
  return result.length ? result : [""];
}

function placePreset(
  pageWidth: number,
  pageHeight: number,
  position: string,
  margin: number,
  itemWidth: number,
  itemHeight: number,
): { x: number; y: number } {
  let x = margin;
  let y = margin;
  if (position.endsWith("center") || position === "center") {
    x = (pageWidth - itemWidth) / 2;
  } else if (position.endsWith("right")) {
    x = pageWidth - margin - itemWidth;
  }
  if (position.startsWith("top")) {
    y = pageHeight - margin - itemHeight;
  } else if (position === "center") {
    y = (pageHeight - itemHeight) / 2;
  }
  return { x, y };
}

function lineColor(params: ToolParams, key: string, fallback: string): RGB {
  return parseColor(str(params, key, fallback));
}

/** Run one PDF tool operation. Throws user-readable errors. */
export async function runPdfOperation(
  toolKey: string,
  params: ToolParams,
  files: ToolFileMap,
): Promise<ToolOutputFile[]> {
  switch (toolKey) {
    case "merge-pdfs": {
      const inputs = getFiles(files, "files");
      if (inputs.length < 2) throw new Error("Select at least two PDF files to merge.");
      const merged = await PDFDocument.create();
      for (const file of inputs) {
        const doc = await loadPdf(file);
        const copied = await merged.copyPages(doc, doc.getPageIndices());
        for (const page of copied) merged.addPage(page);
      }
      return [{ fileName: "merged.pdf", mimeType: "application/pdf", bytes: await save(merged) }];
    }

    case "split-pdf": {
      const sourceFile = requireFile(files, "source");
      const source = await loadPdf(sourceFile);
      const total = source.getPageCount();
      const mode = str(params, "mode", "every-n-pages");
      let groups: number[][];
      if (mode === "by-ranges") {
        groups = parsePageGroups(str(params, "ranges", ""), total);
      } else {
        const chunk = Math.trunc(num(params, "chunkSize", 1));
        if (chunk < 1) throw new Error("Pages per file must be at least 1.");
        groups = [];
        for (let start = 0; start < total; start += chunk) {
          groups.push(Array.from({ length: Math.min(chunk, total - start) }, (_, i) => start + i));
        }
      }
      if (groups.length > 100) {
        throw new Error("Splitting would create more than 100 files. Increase pages per file or use fewer groups.");
      }
      const outputs: ToolOutputFile[] = [];
      for (let i = 0; i < groups.length; i++) {
        const doc = await PDFDocument.create();
        const copied = await doc.copyPages(source, groups[i]!);
        for (const page of copied) doc.addPage(page);
        await copyMetadata(source, doc);
        outputs.push({
          fileName: baseName(sourceFile.name, `-part-${i + 1}`),
          mimeType: "application/pdf",
          bytes: await save(doc),
        });
      }
      return outputs;
    }

    case "extract-pages": {
      const sourceFile = requireFile(files, "source");
      const source = await loadPdf(sourceFile);
      const pages = parsePageSelection(str(params, "pages", ""), source.getPageCount(), { allowEmpty: false });
      const doc = await PDFDocument.create();
      const copied = await doc.copyPages(source, pages);
      for (const page of copied) doc.addPage(page);
      await copyMetadata(source, doc);
      return [{ fileName: baseName(sourceFile.name, "-extracted"), mimeType: "application/pdf", bytes: await save(doc) }];
    }

    case "remove-pages": {
      const sourceFile = requireFile(files, "source");
      const doc = await loadPdf(sourceFile);
      const total = doc.getPageCount();
      const remove = new Set(parsePageSelection(str(params, "pages", ""), total, { allowEmpty: false }));
      if (remove.size >= total) throw new Error("At least one page must remain in the PDF.");
      for (const index of [...remove].sort((a, b) => b - a)) doc.removePage(index);
      return [{ fileName: baseName(sourceFile.name, "-pages-removed"), mimeType: "application/pdf", bytes: await save(doc) }];
    }

    case "reorder-pages": {
      const sourceFile = requireFile(files, "source");
      const source = await loadPdf(sourceFile);
      const total = source.getPageCount();
      const listed = parsePageSelection(str(params, "order", ""), total, {
        allowEmpty: false,
        allowDuplicates: false,
        allowOutOfOrder: true,
      });
      const seen = new Set(listed);
      const order = [...listed, ...Array.from({ length: total }, (_, i) => i).filter((i) => !seen.has(i))];
      if (order.length !== total) throw new Error("The new order must include each page at most once.");
      const doc = await PDFDocument.create();
      const copied = await doc.copyPages(source, order);
      for (const page of copied) doc.addPage(page);
      await copyMetadata(source, doc);
      return [{ fileName: baseName(sourceFile.name, "-reordered"), mimeType: "application/pdf", bytes: await save(doc) }];
    }

    case "rotate-pages": {
      const sourceFile = requireFile(files, "source");
      const doc = await loadPdf(sourceFile);
      const pages = parsePageSelection(str(params, "pages", "all"), doc.getPageCount());
      const angle = Math.trunc(num(params, "angle", 90));
      if (![90, 180, 270].includes(angle)) throw new Error("Rotation must be 90, 180 or 270 degrees.");
      for (const index of pages) {
        const page = doc.getPage(index);
        page.setRotation(degrees((page.getRotation().angle + angle) % 360));
      }
      return [{ fileName: baseName(sourceFile.name, "-rotated"), mimeType: "application/pdf", bytes: await save(doc) }];
    }

    case "crop-pages": {
      const sourceFile = requireFile(files, "source");
      const doc = await loadPdf(sourceFile);
      const pages = parsePageSelection(str(params, "pages", "all"), doc.getPageCount());
      const top = num(params, "top", 0);
      const right = num(params, "right", 0);
      const bottom = num(params, "bottom", 0);
      const left = num(params, "left", 0);
      if ([top, right, bottom, left].some((value) => value < 0)) {
        throw new Error("Crop margins cannot be negative.");
      }
      for (const index of pages) {
        const page = doc.getPage(index);
        const box = page.getCropBox();
        const width = box.width - left - right;
        const height = box.height - top - bottom;
        if (width <= 0 || height <= 0) throw new Error("Crop margins remove the whole page.");
        page.setCropBox(box.x + left, box.y + bottom, width, height);
      }
      return [{ fileName: baseName(sourceFile.name, "-cropped"), mimeType: "application/pdf", bytes: await save(doc) }];
    }

    case "insert-pages": {
      const baseFile = requireFile(files, "base");
      const sourceFile = requireFile(files, "source");
      const base = await loadPdf(baseFile);
      const source = await loadPdf(sourceFile);
      const sourcePages = parsePageSelection(str(params, "sourcePages", "all"), source.getPageCount(), { allowEmpty: false });
      const positionRaw = Math.trunc(num(params, "position", 0));
      const total = base.getPageCount();
      const insertIndex = positionRaw <= 0 ? total : Math.min(positionRaw - 1, total);
      const copied = await base.copyPages(source, sourcePages);
      copied.forEach((page, offset) => base.insertPage(insertIndex + offset, page));
      return [{ fileName: baseName(baseFile.name, "-with-inserted-pages"), mimeType: "application/pdf", bytes: await save(base) }];
    }

    case "add-blank-pages": {
      const sourceFile = requireFile(files, "source");
      const doc = await loadPdf(sourceFile);
      const count = Math.trunc(num(params, "count", 1));
      if (count < 1 || count > 100) throw new Error("Number of blank pages must be between 1 and 100.");
      const total = doc.getPageCount();
      const positionRaw = Math.trunc(num(params, "position", 0));
      const insertIndex = positionRaw <= 0 ? total : Math.min(positionRaw - 1, total);
      const size = str(params, "size", "a4");
      let dimensions: [number, number];
      if (size === "match") {
        if (total > 0) {
          const size = doc.getPage(0).getSize();
          dimensions = [size.width, size.height];
        } else dimensions = A4;
      } else if (size === "a4") dimensions = A4;
      else if (size === "letter") dimensions = LETTER;
      else if (size === "legal") dimensions = LEGAL;
      else {
        const width = num(params, "width", 595);
        const height = num(params, "height", 842);
        if (width < 36 || height < 36 || width > 5000 || height > 5000) {
          throw new Error("Custom page size must be between 36 and 5000 points.");
        }
        dimensions = [width, height];
      }
      for (let i = 0; i < count; i++) doc.insertPage(insertIndex + i, dimensions);
      return [{ fileName: baseName(sourceFile.name, "-blank-pages"), mimeType: "application/pdf", bytes: await save(doc) }];
    }

    case "duplicate-pages": {
      const sourceFile = requireFile(files, "source");
      const doc = await loadPdf(sourceFile);
      const pages = parsePageSelection(str(params, "pages", "all"), doc.getPageCount(), { allowEmpty: false });
      const copies = Math.trunc(num(params, "copies", 1));
      if (copies < 1 || copies > 50) throw new Error("Copies must be between 1 and 50.");
      for (let i = 0; i < copies; i++) {
        const copied = await doc.copyPages(doc, pages);
        for (const page of copied) doc.addPage(page);
      }
      return [{ fileName: baseName(sourceFile.name, "-duplicated"), mimeType: "application/pdf", bytes: await save(doc) }];
    }

    case "overlay-pdf": {
      const baseFile = requireFile(files, "base");
      const overlayFile = requireFile(files, "overlay");
      const base = await loadPdf(baseFile);
      const overlay = await loadPdf(overlayFile);
      const overlayPageNumber = Math.trunc(num(params, "overlayPage", 1));
      if (overlayPageNumber < 1 || overlayPageNumber > overlay.getPageCount()) {
        throw new Error(`Overlay PDF has ${overlay.getPageCount()} pages; page ${overlayPageNumber} does not exist.`);
      }
      const pages = parsePageSelection(str(params, "pages", "all"), base.getPageCount());
      const overlayPage = overlay.getPage(overlayPageNumber - 1);
      const overlaySize = overlayPage.getSize();
      const embedded = await base.embedPage(overlayPage);
      const fit = str(params, "fit", "fit");
      const opacity = num(params, "opacity", 1);
      if (opacity < 0.05 || opacity > 1) throw new Error("Opacity must be between 0.05 and 1.");
      for (const index of pages) {
        const page = base.getPage(index);
        const { width, height } = page.getSize();
        let drawWidth = overlaySize.width;
        let drawHeight = overlaySize.height;
        if (fit === "stretch") {
          drawWidth = width;
          drawHeight = height;
        } else if (fit === "fit") {
          const scale = Math.min(width / overlaySize.width, height / overlaySize.height);
          drawWidth = overlaySize.width * scale;
          drawHeight = overlaySize.height * scale;
        }
        const x = (width - drawWidth) / 2;
        const y = (height - drawHeight) / 2;
        withOpacity(page, opacity, () => {
          page.drawPage(embedded, { x, y, width: drawWidth, height: drawHeight });
        });
      }
      return [{ fileName: baseName(baseFile.name, "-overlaid"), mimeType: "application/pdf", bytes: await save(base) }];
    }

    case "add-watermark": {
      const sourceFile = requireFile(files, "source");
      const doc = await loadPdf(sourceFile);
      const text = str(params, "text", "").trim();
      if (!text) throw new Error("Enter watermark text.");
      const pages = parsePageSelection(str(params, "pages", "all"), doc.getPageCount());
      const font = await embedFont(doc, str(params, "font", "Helvetica-Bold"));
      const fontSize = num(params, "fontSize", 48);
      const color = lineColor(params, "color", "#9CA3AF");
      const opacity = num(params, "opacity", 0.15);
      if (opacity < 0.05 || opacity > 1) throw new Error("Opacity must be between 0.05 and 1.");
      const rotation = num(params, "rotation", -45);
      const tile = bool(params, "tile", true);
      const spacingX = num(params, "spacingX", 220);
      const spacingY = num(params, "spacingY", 160);
      const textWidth = font.widthOfTextAtSize(text, fontSize);
      for (const index of pages) {
        const page = doc.getPage(index);
        const { width, height } = page.getSize();
        withOpacity(page, opacity, () => {
          if (!tile) {
            page.drawText(text, {
              x: (width - textWidth) / 2,
              y: height / 2 - fontSize / 3,
              size: fontSize,
              font,
              color,
              rotate: degrees(rotation),
            });
            return;
          }
          for (let y = -spacingY; y < height + spacingY; y += spacingY) {
            for (let x = -spacingX; x < width + spacingX; x += spacingX) {
              page.drawText(text, {
                x,
                y,
                size: fontSize,
                font,
                color,
                rotate: degrees(rotation),
              });
            }
          }
        });
      }
      return [{ fileName: baseName(sourceFile.name, "-watermarked"), mimeType: "application/pdf", bytes: await save(doc) }];
    }

    case "add-page-numbers": {
      const sourceFile = requireFile(files, "source");
      const doc = await loadPdf(sourceFile);
      const total = doc.getPageCount();
      const pages = parsePageSelection(str(params, "pages", "all"), total);
      const format = str(params, "format", "page-n-of-total");
      const customFormat = str(params, "customFormat", "Page {page} of {total}");
      const position = str(params, "position", "bottom-center");
      const margin = num(params, "margin", 24);
      const fontSize = num(params, "fontSize", 10);
      const font = await embedFont(doc, str(params, "font", "Helvetica"));
      const color = lineColor(params, "color", "#000000");
      const startNumber = Math.trunc(num(params, "startNumber", 1));
      for (const index of pages) {
        const page = doc.getPage(index);
        const pageNumber = startNumber + index;
        const label =
          format === "n"
            ? String(pageNumber)
            : format === "page-n"
              ? `Page ${pageNumber}`
              : format === "n-of-total"
                ? `${pageNumber} of ${total}`
                : format === "custom"
                  ? customFormat.replaceAll("{page}", String(pageNumber)).replaceAll("{total}", String(total))
                  : `Page ${pageNumber} of ${total}`;
        if (!label) continue;
        const { width, height } = page.getSize();
        const textWidth = font.widthOfTextAtSize(label, fontSize);
        let x = margin;
        if (position.endsWith("center")) x = (width - textWidth) / 2;
        else if (position.endsWith("right")) x = width - margin - textWidth;
        const y = position.startsWith("top") ? height - margin - fontSize : margin;
        page.drawText(label, { x, y, size: fontSize, font, color });
      }
      return [{ fileName: baseName(sourceFile.name, "-numbered"), mimeType: "application/pdf", bytes: await save(doc) }];
    }

    case "add-text": {
      const sourceFile = requireFile(files, "source");
      const doc = await loadPdf(sourceFile);
      const text = str(params, "text", "");
      if (!text.trim()) throw new Error("Enter text to add.");
      const pages = parsePageSelection(str(params, "pages", "all"), doc.getPageCount());
      const font = await embedFont(doc, str(params, "font", "Helvetica"));
      const fontSize = num(params, "fontSize", 14);
      const color = lineColor(params, "color", "#000000");
      const opacity = num(params, "opacity", 1);
      if (opacity < 0.05 || opacity > 1) throw new Error("Opacity must be between 0.05 and 1.");
      const position = str(params, "position", "top-left");
      const margin = num(params, "margin", 36);
      const customX = num(params, "x", 36);
      const customY = num(params, "y", 750);
      const maxWidth = num(params, "width", 0);
      const align = str(params, "align", "left");
      const lineHeight = num(params, "lineHeight", 1.3);
      const rotation = num(params, "rotation", 0);
      const lines = wrapText(text, font, fontSize, maxWidth);
      const step = fontSize * lineHeight;
      const blockHeight = lines.length * step;
      const blockWidth = Math.max(...lines.map((line) => font.widthOfTextAtSize(line, fontSize)), 0);
      for (const index of pages) {
        const page = doc.getPage(index);
        const { width: pageWidth, height: pageHeight } = page.getSize();
        let anchorX: number;
        let firstBaselineY: number;
        if (position === "custom") {
          anchorX = customX;
          firstBaselineY = customY;
        } else {
          const placed = placePreset(pageWidth, pageHeight, position, margin, blockWidth, blockHeight);
          anchorX = placed.x;
          firstBaselineY = placed.y + blockHeight - fontSize;
        }
        withOpacity(page, opacity, () => {
          lines.forEach((line, lineIndex) => {
            const lineWidth = font.widthOfTextAtSize(line, fontSize);
            let x = anchorX;
            if (align === "center") x = anchorX + (blockWidth - lineWidth) / 2;
            else if (align === "right") x = anchorX + (blockWidth - lineWidth);
            page.drawText(line, {
              x,
              y: firstBaselineY - lineIndex * step,
              size: fontSize,
              font,
              color,
              rotate: degrees(rotation),
            });
          });
        });
      }
      return [{ fileName: baseName(sourceFile.name, "-text-added"), mimeType: "application/pdf", bytes: await save(doc) }];
    }

    case "add-image": {
      const sourceFile = requireFile(files, "source");
      const imageFile = requireFile(files, "image");
      const doc = await loadPdf(sourceFile);
      const pages = parsePageSelection(str(params, "pages", "all"), doc.getPageCount());
      let image: PDFImage;
      const mime = imageFile.mimeType.toLowerCase();
      const isPng = mime === "image/png" || imageFile.name.toLowerCase().endsWith(".png");
      const isJpg = mime === "image/jpeg" || mime === "image/jpg" || /\.jpe?g$/i.test(imageFile.name);
      try {
        if (isPng) image = await doc.embedPng(imageFile.bytes);
        else if (isJpg) image = await doc.embedJpg(imageFile.bytes);
        else throw new Error("unsupported");
      } catch {
        throw new Error("Only PNG and JPEG images are supported.");
      }
      const requestedWidth = num(params, "width", 0);
      const requestedHeight = num(params, "height", 0);
      const keepAspect = bool(params, "keepAspect", true);
      let drawWidth = requestedWidth;
      let drawHeight = requestedHeight;
      if (keepAspect) {
        if (drawWidth > 0 && drawHeight <= 0) drawHeight = (drawWidth / image.width) * image.height;
        else if (drawHeight > 0 && drawWidth <= 0) drawWidth = (drawHeight / image.height) * image.width;
        else if (drawWidth > 0 && drawHeight > 0) {
          const scale = Math.min(drawWidth / image.width, drawHeight / image.height);
          drawWidth = image.width * scale;
          drawHeight = image.height * scale;
        } else {
          drawWidth = image.width;
          drawHeight = image.height;
        }
      } else {
        if (drawWidth <= 0) drawWidth = image.width;
        if (drawHeight <= 0) drawHeight = image.height;
      }
      const position = str(params, "position", "center");
      const margin = num(params, "margin", 36);
      const opacity = num(params, "opacity", 1);
      if (opacity < 0.05 || opacity > 1) throw new Error("Opacity must be between 0.05 and 1.");
      const rotation = num(params, "rotation", 0);
      for (const index of pages) {
        const page = doc.getPage(index);
        const { width: pageWidth, height: pageHeight } = page.getSize();
        let x = num(params, "x", 36);
        let y = num(params, "y", 36);
        if (position !== "custom") {
          const placed = placePreset(pageWidth, pageHeight, position, margin, drawWidth, drawHeight);
          x = placed.x;
          y = placed.y;
        }
        page.drawImage(image, {
          x,
          y,
          width: drawWidth,
          height: drawHeight,
          opacity,
          rotate: degrees(rotation),
        });
      }
      return [{ fileName: baseName(sourceFile.name, "-image-added"), mimeType: "application/pdf", bytes: await save(doc) }];
    }

    case "draw-shape": {
      const sourceFile = requireFile(files, "source");
      const doc = await loadPdf(sourceFile);
      const pages = parsePageSelection(str(params, "pages", "all"), doc.getPageCount());
      const shape = str(params, "shape", "rectangle");
      const x = num(params, "x", 36);
      const y = num(params, "y", 36);
      const width = num(params, "width", 200);
      const height = num(params, "height", 100);
      const fill = bool(params, "fill", true);
      const fillColor = lineColor(params, "fillColor", "#FFFFFF");
      const borderColor = lineColor(params, "borderColor", "#000000");
      const borderWidth = num(params, "borderWidth", 1);
      const opacity = num(params, "opacity", 1);
      if (opacity < 0.05 || opacity > 1) throw new Error("Opacity must be between 0.05 and 1.");
      for (const index of pages) {
        const page = doc.getPage(index);
        if (shape === "line") {
          page.drawLine({
            start: { x, y },
            end: { x: x + width, y: y + height },
            thickness: borderWidth > 0 ? borderWidth : 1,
            color: fill ? fillColor : borderColor,
            opacity,
          });
        } else if (shape === "ellipse") {
          page.drawEllipse({
            x: x + width / 2,
            y: y + height / 2,
            xScale: width / 2,
            yScale: height / 2,
            color: fill ? fillColor : undefined,
            borderColor,
            borderWidth,
            opacity,
            borderOpacity: opacity,
          });
        } else {
          page.drawRectangle({
            x,
            y,
            width,
            height,
            color: fill ? fillColor : undefined,
            borderColor,
            borderWidth,
            opacity,
            borderOpacity: opacity,
          });
        }
      }
      return [{ fileName: baseName(sourceFile.name, "-shape"), mimeType: "application/pdf", bytes: await save(doc) }];
    }

    case "remove-images": {
      const sourceFile = requireFile(files, "source");
      const doc = await loadPdf(sourceFile);
      const pages = parsePageSelection(str(params, "pages", "all"), doc.getPageCount());
      let removedCount = 0;
      for (const index of pages) {
        const page = doc.getPage(index);
        const resources = ensureResources(page);
        const xObjects = resources.lookup(PDFName.of("XObject"));
        if (!xObjects || typeof xObjects !== "object" || !("entries" in xObjects)) continue;
        const imageNames: string[] = [];
        const dict = xObjects as import("@cantoo/pdf-lib").PDFDict;
        for (const [name, value] of dict.entries()) {
          const resolved = doc.context.lookup(value);
          const objectDict =
            resolved && typeof resolved === "object" && "dict" in resolved
              ? (resolved as import("@cantoo/pdf-lib").PDFRawStream).dict
              : (resolved as import("@cantoo/pdf-lib").PDFDict | undefined);
          const subtype = objectDict?.get?.(PDFName.of("Subtype"));
          if (subtype && String(subtype) === "/Image") {
            imageNames.push(name.asString());
            dict.delete(name);
            removedCount++;
          }
        }
        if (imageNames.length === 0) continue;
        const contents = page.node.Contents();
        if (!contents) continue;
        const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
        const parts: Buffer[] = [];
        for (const ref of refs) {
          const stream = doc.context.lookup(ref);
          if (!stream) continue;
          let decoded: Uint8Array;
          try {
            decoded = decodePDFRawStream(stream as import("@cantoo/pdf-lib").PDFRawStream).decode();
          } catch {
            continue;
          }
          let text = Buffer.from(decoded).toString("latin1");
          for (const name of imageNames) {
            const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            text = text.replace(new RegExp(`${escaped}\\s+Do\\b`, "g"), "");
          }
          parts.push(Buffer.from(text, "latin1"));
        }
        const joined = parts.length ? Buffer.concat(parts) : Buffer.from("", "latin1");
        page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(new Uint8Array(joined))));
      }
      if (removedCount === 0) throw new Error("No removable raster images were found on the selected pages.");
      return [{ fileName: baseName(sourceFile.name, "-images-removed"), mimeType: "application/pdf", bytes: await save(doc) }];
    }

    case "edit-metadata": {
      const sourceFile = requireFile(files, "source");
      const doc = await loadPdf(sourceFile);
      const clearUnset = bool(params, "clearUnset", false);
      const textFields: [string, string, (value: string) => void][] = [
        ["title", "Title", (value) => doc.setTitle(value)],
        ["author", "Author", (value) => doc.setAuthor(value)],
        ["subject", "Subject", (value) => doc.setSubject(value)],
        ["keywords", "Keywords", (value) => doc.setKeywords(value.split(",").map((k) => k.trim()).filter(Boolean))],
        ["creator", "Creator", (value) => doc.setCreator(value)],
        ["producer", "Producer", (value) => doc.setProducer(value)],
      ];
      for (const [key, , setter] of textFields) {
        const value = str(params, key, "").trim();
        if (value) setter(value);
        else if (clearUnset) setter("");
      }
      const creationRaw = str(params, "creationDate", "").trim();
      if (creationRaw) doc.setCreationDate(parseDateOnly(creationRaw, "Creation date"));
      const modificationRaw = str(params, "modificationDate", "").trim();
      if (modificationRaw) doc.setModificationDate(parseDateOnly(modificationRaw, "Modification date"));
      return [{ fileName: baseName(sourceFile.name, "-metadata"), mimeType: "application/pdf", bytes: await save(doc) }];
    }

    case "attach-file": {
      const sourceFile = requireFile(files, "source");
      const attachment = requireFile(files, "attachment");
      const doc = await loadPdf(sourceFile);
      const name = str(params, "attachmentName", "").trim() || attachment.name || "attachment";
      const description = str(params, "description", "").trim();
      const mimeType = attachment.mimeType || "application/octet-stream";
      try {
        await doc.attach(attachment.bytes, name, { mimeType, description });
      } catch (error) {
        throw new Error(
          `Could not attach "${attachment.name}": ${error instanceof Error ? error.message : "invalid attachment"}.`,
        );
      }
      return [{ fileName: baseName(sourceFile.name, "-attached"), mimeType: "application/pdf", bytes: await save(doc) }];
    }

    default:
      throw new Error(`Unknown PDF tool "${toolKey}".`);
  }
}

export function explainOperationError(toolKey: string, error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return `The ${toolKey} operation failed.`;
}

export type { Color };
