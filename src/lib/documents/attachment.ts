import type { PrismaClient } from "@/generated/prisma/client";
import { passageSchema } from "./schema";

export const attachmentMetadata = {
  id: true,
  replyToId: true,
  kind: true,
  fileName: true,
  mimeType: true,
  size: true,
  createdById: true,
  createdAt: true,
  noteText: true,
  anchorJson: true,
} as const;

export async function attachmentAuthorNames(
  db: Pick<PrismaClient, "user">,
  items: { createdById: number }[],
) {
  const ids = [...new Set(items.map((item) => item.createdById))];
  const users = ids.length
    ? await db.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, fullName: true },
      })
    : [];
  const names = new Map(users.map((user) => [user.id, user.fullName.trim()]));
  return (id: number) => names.get(id) || `User #${id}`;
}

export function presentAttachment(
  row: {
    id: number;
    kind: string;
    fileName: string;
    mimeType: string;
    size: number;
    createdAt: Date;
    createdById: number;
    replyToId: number | null;
    noteText: string | null;
    anchorJson: string | null;
  },
  authorName: string,
) {
  const { anchorJson, createdAt, ...meta } = row;
  return {
    ...meta,
    authorName,
    createdAt: createdAt.toISOString(),
    passage: anchorJson ? passageSchema.parse(JSON.parse(anchorJson)) : null,
  };
}

export type DocumentAttachmentMeta = ReturnType<typeof presentAttachment>;

export async function requireDocumentReplyTarget(
  db: Pick<PrismaClient, "documentAttachment">,
  companyId: number,
  documentId: number,
  replyToId: number,
  kind: string,
  hasPassage: boolean,
) {
  if (hasPassage) throw new Error("A reply uses its parent note’s passage.");
  if (kind !== "TEXT" && kind !== "AUDIO")
    throw new Error("Replies must be text or voice notes.");
  const parent = await db.documentAttachment.findFirst({
    where: {
      id: replyToId,
      documentId,
      kind: { in: ["TEXT", "AUDIO"] },
      document: { project: { group: { companyId } } },
    },
    select: { id: true },
  });
  if (!parent) throw new Error("Parent note not found on this document.");
}
