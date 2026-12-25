import { z } from "zod";
import {
  MAX_PDF_FILE_BYTES,
  MAX_PDF_TOTAL_BYTES,
  PDF_TOOL_BY_KEY,
  type PdfToolDefinition,
} from "./catalog";
import type { ToolFileMap, ToolParams, ToolParamValue } from "./operations";

const FILE_INPUT_SCHEMA = z.object({
  name: z.string().trim().min(1).max(300),
  mimeType: z.string().max(200).default("application/octet-stream"),
  bytes: z.instanceof(Buffer),
});

export const toolKeySchema = z.string().trim().min(1).max(80);
export const toolRunIdSchema = z.coerce.number().int().positive();
export const toolOutputIdSchema = z.coerce.number().int().positive();

export const listToolRunsSchema = z.object({
  toolKey: z.string().trim().max(80).optional(),
  afterId: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const deleteToolRunSchema = z.object({
  runId: toolRunIdSchema,
  reason: z.string().trim().min(1).max(500).default("Deleted from PDF Tools history"),
});

export const runPdfToolSchema = z.object({
  toolKey: toolKeySchema,
  params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
});

export type RunPdfToolInput = z.infer<typeof runPdfToolSchema>;

export function requireToolDefinition(toolKey: string): PdfToolDefinition {
  const definition = PDF_TOOL_BY_KEY.get(toolKey);
  if (!definition) throw new Error(`Unknown PDF tool "${toolKey}".`);
  return definition;
}

function normalizeParams(
  definition: PdfToolDefinition,
  raw: Record<string, unknown>,
): ToolParams {
  const result: ToolParams = {};
  for (const field of definition.fields) {
    const value = raw[field.name];
    if (field.type === "checkbox") {
      result[field.name] =
        typeof value === "boolean"
          ? value
          : typeof value === "string"
            ? value === "true" || value === "on" || value === "1"
            : Boolean(field.defaultValue);
      continue;
    }
    const rawText =
      value === undefined || value === null
        ? ""
        : typeof value === "string"
          ? value
          : String(value);
    const trimmed = rawText.trim();
    if (trimmed === "") {
      if (field.required) throw new Error(`"${field.label}" is required.`);
      const fallback = field.defaultValue;
      if (fallback !== undefined && fallback !== "") {
        result[field.name] = field.type === "number" ? Number(fallback) : String(fallback);
      } else if (field.type === "number") {
        result[field.name] = 0;
      } else {
        result[field.name] = "";
      }
      continue;
    }
    if (field.type === "number") {
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed)) throw new Error(`"${field.label}" must be a number.`);
      if (field.min !== undefined && parsed < field.min) {
        throw new Error(`"${field.label}" must be at least ${field.min}.`);
      }
      if (field.max !== undefined && parsed > field.max) {
        throw new Error(`"${field.label}" must be at most ${field.max}.`);
      }
      result[field.name] = parsed;
      continue;
    }
    if (field.type === "select") {
      const allowed = field.options?.some((option) => option.value === trimmed);
      if (!allowed) throw new Error(`"${field.label}" has an unsupported value.`);
      result[field.name] = trimmed;
      continue;
    }
    if (field.type === "color") {
      const normalized = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
      if (!/^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/.test(normalized)) {
        throw new Error(`"${field.label}" must be a hex color like #112233.`);
      }
      result[field.name] = normalized;
      continue;
    }
    if (field.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      throw new Error(`"${field.label}" must use YYYY-MM-DD.`);
    }
    const maxLength = field.type === "textarea" ? 20000 : 2000;
    if (trimmed.length > maxLength) {
      throw new Error(`"${field.label}" is too long.`);
    }
    result[field.name] = trimmed;
  }
  return result;
}

export function parseToolParams(
  toolKey: string,
  rawParams: Record<string, unknown> | FormData,
): ToolParams {
  const definition = requireToolDefinition(toolKey);
  const raw: Record<string, unknown> = {};
  for (const field of definition.fields) {
    if (rawParams instanceof FormData) {
      raw[field.name] = rawParams.get(`param.${field.name}`) ?? undefined;
      if (field.type === "checkbox") {
        raw[field.name] = rawParams.get(`param.${field.name}`) === "true";
      }
    } else {
      raw[field.name] = rawParams[field.name];
    }
  }
  return normalizeParams(definition, raw);
}

function isPdf(file: { name: string; mimeType: string }): boolean {
  return (
    file.mimeType.toLowerCase() === "application/pdf" ||
    /\.pdf$/i.test(file.name)
  );
}

function isImage(file: { name: string; mimeType: string }): boolean {
  const mime = file.mimeType.toLowerCase();
  return (
    mime === "image/png" ||
    mime === "image/jpeg" ||
    mime === "image/jpg" ||
    /\.(?:png|jpe?g)$/i.test(file.name)
  );
}

export function parseToolFiles(
  toolKey: string,
  files: ToolFileMap,
): ToolFileMap {
  const definition = requireToolDefinition(toolKey);
  const result: ToolFileMap = {};
  let totalBytes = 0;
  for (const spec of definition.inputs) {
    const incoming = files[spec.name] ?? [];
    const allowed = incoming.filter((file) => file.bytes.length > 0);
    if (spec.required && allowed.length === 0) {
      throw new Error(`"${spec.label}" is required.`);
    }
    if (!spec.multiple && allowed.length > 1) {
      throw new Error(`Choose only one file for "${spec.label}".`);
    }
    const maxFiles = spec.multiple ? (spec.maxFiles ?? 10) : 1;
    if (allowed.length > maxFiles) {
      throw new Error(`"${spec.label}" accepts at most ${maxFiles} files.`);
    }
    const minFiles = spec.multiple ? (spec.minFiles ?? 1) : 0;
    if (spec.required && allowed.length < minFiles) {
      throw new Error(`"${spec.label}" needs at least ${minFiles} files.`);
    }
    const checked: { name: string; mimeType: string; bytes: Buffer }[] = [];
    for (const raw of incoming) {
      const parsed = FILE_INPUT_SCHEMA.safeParse(raw);
      if (!parsed.success) throw new Error(`Invalid file for "${spec.label}".`);
      const file = parsed.data;
      if (file.bytes.length === 0) {
        if (spec.required) throw new Error(`"${file.name}" is empty.`);
        continue;
      }
      if (file.bytes.length > MAX_PDF_FILE_BYTES) {
        throw new Error(`"${file.name}" exceeds the 20 MB per-file limit.`);
      }
      totalBytes += file.bytes.length;
      if (totalBytes > MAX_PDF_TOTAL_BYTES) {
        throw new Error("The combined selected files exceed the 40 MB limit.");
      }
      if (spec.kind === "pdf" || spec.kind === "pdfs") {
        if (!isPdf(file)) throw new Error(`"${file.name}" must be a PDF file.`);
      } else if (spec.kind === "image") {
        if (!isImage(file)) throw new Error(`"${file.name}" must be a PNG or JPEG image.`);
      }
      checked.push({
        name: file.name,
        mimeType: file.mimeType || "application/octet-stream",
        bytes: file.bytes,
      });
    }
    result[spec.name] = checked;
  }
  return result;
}

export type ParsedPdfRun = {
  toolKey: string;
  params: ToolParams;
  files: ToolFileMap;
  inputSummary: { role: string; name: string; size: number; mimeType: string }[];
};

export function parsePdfRun(raw: {
  toolKey: unknown;
  params: unknown;
  files: ToolFileMap;
}): ParsedPdfRun {
  const toolKey = toolKeySchema.parse(raw.toolKey);
  requireToolDefinition(toolKey);
  const rawParams =
    raw.params && typeof raw.params === "object" && !Array.isArray(raw.params)
      ? (raw.params as Record<string, unknown>)
      : {};
  const params = parseToolParams(toolKey, rawParams);
  const files = parseToolFiles(toolKey, raw.files);
  const definition = requireToolDefinition(toolKey);
  const inputSummary = definition.inputs.flatMap((spec) =>
    (files[spec.name] ?? []).map((file) => ({
      role: spec.label,
      name: file.name,
      size: file.bytes.length,
      mimeType: file.mimeType,
    })),
  );
  return { toolKey, params, files, inputSummary };
}

export type ToolParamValueExport = ToolParamValue;

export const pdfRunBase64FileSchema = z.object({
  name: z.string().trim().min(1).max(300),
  mimeType: z.string().max(200).default("application/octet-stream"),
  base64: z.string().min(1),
});

export const runPdfToolMcpSchema = z.object({
  toolKey: toolKeySchema,
  params: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .default({}),
  files: z.record(z.string(), z.array(pdfRunBase64FileSchema)).default({}),
});

export function decodeMcpFiles(
  files: Record<string, { name: string; mimeType: string; base64: string }[]>,
): ToolFileMap {
  return Object.fromEntries(
    Object.entries(files).map(([name, list]) => [
      name,
      (list ?? []).map((file) => ({
        name: file.name,
        mimeType: file.mimeType || "application/octet-stream",
        bytes: Buffer.from(file.base64, "base64"),
      })),
    ]),
  );
}
