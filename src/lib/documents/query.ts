import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { z } from "zod";
import {
  canSeeAllProjects,
  projectVisibilityWhere,
} from "@/lib/projects/access";
import { MAX_ATTACHMENT_BYTES, type listDocumentsSchema } from "./schema";

import {
  attachmentAuthorNames,
  attachmentMetadata,
  presentAttachment,
} from "./attachment";
import { findDocumentMarkupIssues } from "./markdown";

type DocumentFilters = z.infer<typeof listDocumentsSchema>;

function documentListQuery(
  companyId: number,
  { archived, projectId, afterId }: DocumentFilters,
  memberUserId?: number,
) {
  return {
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    ...(afterId ? { cursor: { id: afterId }, skip: 1 } : {}),
    where: {
      archivedAt: archived ? { not: null } : null,
      project: {
        group: { companyId },
        ...(projectId ? { id: projectId } : {}),
        ...(memberUserId
          ? { members: { some: { userId: memberUserId } } }
          : {}),
      },
    },
  } satisfies Prisma.ProjectDocumentFindManyArgs;
}

export const DOCUMENT_PAGE_SIZE = 25;

export function listDocumentRows(
  db: PrismaClient,
  companyId: number,
  filters: DocumentFilters,
  memberUserId?: number,
) {
  return db.projectDocument.findMany({
    ...documentListQuery(companyId, filters, memberUserId),
    select: {
      id: true,
      title: true,
      updatedAt: true,
      version: true,
      project: { select: { id: true, name: true } },
      _count: { select: { attachments: true } },
    },
    take: DOCUMENT_PAGE_SIZE + 1,
  });
}

export async function listDocuments(
  db: PrismaClient,
  companyId: number,
  filters: DocumentFilters,
  memberUserId?: number,
) {
  const docs = await db.projectDocument.findMany({
    ...documentListQuery(companyId, filters, memberUserId),
    include: {
      project: { select: { id: true, name: true } },
      attachments: {
        select: {
          id: true,
          replyToId: true,
          kind: true,
          fileName: true,
          mimeType: true,
          size: true,
          createdById: true,
          createdAt: true,
        },
      },
    },
    take: 100,
  });
  const authorName = await attachmentAuthorNames(
    db,
    docs.flatMap((doc) => doc.attachments),
  );
  return docs.map((doc) => ({
    ...doc,
    attachments: doc.attachments.map((item) => ({
      ...item,
      authorName: authorName(item.createdById),
    })),
  }));
}

export async function getDocument(
  db: PrismaClient,
  companyId: number,
  documentId: number,
) {
  const row = await db.projectDocument.findFirst({
    where: { id: documentId, project: { group: { companyId } } },
    include: {
      project: { select: { id: true, name: true } },
      attachments: {
        select: attachmentMetadata,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
  });
  if (!row) return null;
  const authorName = await attachmentAuthorNames(db, row.attachments);
  return {
    ...row,
    hasUnsupportedMarkup:
      findDocumentMarkupIssues(row.contentMarkdown).length > 0,
    attachments: row.attachments.map((item) =>
      presentAttachment(item, authorName(item.createdById)),
    ),
  };
}

export async function readAttachmentFile(
  db: PrismaClient,
  companyId: number,
  userId: number,
  attachmentId: number,
  options?: { voiceNoteOnDocument: number },
) {
  const seeAll = await canSeeAllProjects(db, userId, companyId);
  return db.documentAttachment.findFirst({
    where: {
      id: attachmentId,
      document: { project: projectVisibilityWhere(companyId, userId, seeAll) },
      ...(options
        ? {
            documentId: options.voiceNoteOnDocument,
            kind: "AUDIO",
            size: { gt: 0, lte: MAX_ATTACHMENT_BYTES },
          }
        : { kind: { not: "TEXT" } }),
    },
    select: { data: true, mimeType: true, fileName: true },
  });
}
