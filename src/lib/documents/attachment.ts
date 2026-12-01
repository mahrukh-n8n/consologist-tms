import { passageSchema } from "./schema";

export const attachmentMetadata = {
  id: true, kind: true, fileName: true, mimeType: true, size: true, createdAt: true, noteText: true, anchorJson: true,
} as const;

export function presentAttachment(row: {
  id: number; kind: string; fileName: string; mimeType: string; size: number; createdAt: Date;
  noteText: string | null; anchorJson: string | null;
}) {
  const { anchorJson, createdAt, ...meta } = row;
  return { ...meta, createdAt: createdAt.toISOString(), passage: anchorJson ? passageSchema.parse(JSON.parse(anchorJson)) : null };
}

export type DocumentAttachmentMeta = ReturnType<typeof presentAttachment>;
