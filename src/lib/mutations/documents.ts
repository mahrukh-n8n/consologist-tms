import {
  attachmentAuthorNames,
  attachmentMetadata,
  presentAttachment,
  requireDocumentReplyTarget,
} from "@/lib/documents/attachment";
import {
  documentDiagrams,
  documentText,
  makeDiagramPassage,
  makePassage,
} from "@/lib/documents/passages";
import {
  applyDiagramChanges,
  documentMarkupError,
  repairDocumentMarkup,
} from "@/lib/documents/markdown";
import type { PrismaClient } from "@/generated/prisma/client";
import type { z } from "zod";
import { assertProjectWrite } from "@/lib/projects/access";
import {
  MAX_ATTACHMENT_BYTES,
  attachmentSchema,
  textNoteSchema,
  createDocumentSchema,
  repairDocumentSchema,
  setDocumentArchivedSchema,
  updateDocumentSchema,
} from "@/lib/documents/schema";

type Db = PrismaClient;
type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];

export async function gkCreateDocument(
  db: Db,
  companyId: number,
  userId: number,
  input: z.infer<typeof createDocumentSchema>,
) {
  const project = await db.project.findFirst({
    where: { id: input.projectId, group: { companyId } },
    select: { id: true },
  });
  if (!project) throw new Error("Project not found in this workspace.");
  await assertProjectWrite(db, companyId, userId, input.projectId);
  return db.projectDocument.create({
    data: {
      projectId: input.projectId,
      title: input.title,
      createdById: userId,
      updatedById: userId,
    },
  });
}

export async function gkUpdateDocument(
  db: Db,
  companyId: number,
  userId: number,
  rawInput: unknown,
) {
  const input = updateDocumentSchema.parse(rawInput);
  return db.$transaction(async (tx: Tx) => {
    const doc = await tx.projectDocument.findFirst({
      where: { id: input.documentId, project: { group: { companyId } } },
      select: {
        id: true,
        version: true,
        title: true,
        contentMarkdown: true,
        projectId: true,
      },
    });
    if (!doc) throw new Error("Document not found in this workspace.");
    await assertProjectWrite(tx, companyId, userId, doc.projectId);
    if (doc.version !== input.version) {
      throw new Error(
        "This document changed in another window. Reload before saving.",
      );
    }
    let contentMarkdown = input.contentMarkdown ?? doc.contentMarkdown;
    const title = input.title ?? doc.title;
    if (input.diagramMoves || input.diagramEdits) {
      if (doc.contentMarkdown !== contentMarkdown || title !== doc.title)
        throw new Error("Omit title and contentMarkdown or send both unchanged for diagram changes.");
      contentMarkdown = applyDiagramChanges(doc.contentMarkdown, input.diagramMoves, input.diagramEdits);
    }
    const markupError = documentMarkupError(contentMarkdown);
    if (markupError) throw new Error(markupError);
    const updated = await tx.projectDocument.update({
      where: { id: doc.id, version: input.version },
      data: {
        title,
        contentMarkdown,
        updatedById: userId,
        version: { increment: 1 },
      },
    });
    await tx.auditLog.create({
      data: {
        companyId,
        userId,
        tableName: "project_documents",
        recordId: doc.id,
        action: "UPDATE",
        oldValues: {
          title: doc.title,
          contentLength: doc.contentMarkdown.length,
          version: doc.version,
        },
        newValues: {
          title: updated.title,
          contentLength: updated.contentMarkdown.length,
          version: updated.version,
        },
        changedFields: title === doc.title ? ["contentMarkdown"] : ["title", "contentMarkdown"],
      },
    });
    return updated;
  });
}

export async function gkRepairDocumentMarkdown(
  db: Db,
  companyId: number,
  userId: number,
  rawInput: unknown,
) {
  const input = repairDocumentSchema.parse(rawInput);
  return db.$transaction(async (tx: Tx) => {
    const doc = await tx.projectDocument.findFirst({
      where: { id: input.documentId, project: { group: { companyId } } },
      select: {
        id: true,
        version: true,
        title: true,
        contentMarkdown: true,
        projectId: true,
      },
    });
    if (!doc) throw new Error("Document not found in this workspace.");
    await assertProjectWrite(tx, companyId, userId, doc.projectId);
    if (doc.version !== input.version) {
      throw new Error(
        "This document changed in another window. Reload before saving.",
      );
    }
    const repaired = repairDocumentMarkup(doc.contentMarkdown);
    if (!repaired.repairs)
      throw new Error(
        "This document has no raw HTML or angle-bracket links to repair.",
      );
    const updated = await tx.projectDocument.update({
      where: { id: doc.id, version: input.version },
      data: {
        contentMarkdown: repaired.markdown,
        updatedById: userId,
        version: { increment: 1 },
      },
      select: { id: true, version: true, title: true, contentMarkdown: true },
    });
    await tx.auditLog.create({
      data: {
        companyId,
        userId,
        tableName: "project_documents",
        recordId: doc.id,
        action: "UPDATE",
        oldValues: {
          title: doc.title,
          contentLength: doc.contentMarkdown.length,
          version: doc.version,
        },
        newValues: {
          title: updated.title,
          contentLength: updated.contentMarkdown.length,
          version: updated.version,
          repairedMarkup: repaired.repairs,
        },
        changedFields: ["contentMarkdown"],
      },
    });
    return { ...updated, repairs: repaired.repairs };
  });
}

export async function gkAddDocumentAttachment(
  db: Db,
  companyId: number,
  userId: number,
  input: z.infer<typeof attachmentSchema> | z.infer<typeof textNoteSchema>,
) {
  const note =
    "text" in input
      ? textNoteSchema.parse(input)
      : attachmentSchema.parse(input);
  const isText = "text" in note;
  const bytes = isText ? new Uint8Array(0) : Buffer.from(note.base64, "base64");
  if (!isText && !bytes.length) throw new Error("Attachment is empty.");
  if (bytes.length > MAX_ATTACHMENT_BYTES)
    throw new Error("Attachments are limited to 5 MB.");
  return db.$transaction(async (tx) => {
    const doc = await tx.projectDocument.findFirst({
      where: { id: note.documentId, project: { group: { companyId } } },
      select: {
        id: true,
        projectId: true,
        version: true,
        contentMarkdown: !!note.passage,
      },
    });
    if (!doc) throw new Error("Document not found in this workspace.");
    await assertProjectWrite(tx, companyId, userId, doc.projectId);
    const passage = note.passage;
    if (note.replyToId !== undefined) {
      await requireDocumentReplyTarget(
        tx,
        companyId,
        doc.id,
        note.replyToId,
        isText ? "TEXT" : note.kind,
        !!passage,
      );
    }
    let anchorJson: string | null = null;
    if (passage) {
      if (!isText && note.kind !== "AUDIO")
        throw new Error(
          "Select a passage or diagram entity for a text or voice note.",
        );
      if (passage.version !== doc.version)
        throw new Error(
          "The document changed. Reopen it and select the passage or diagram entity again.",
        );
      if (passage.diagram) {
        const anchor = passage.diagram;
        const diagram = documentDiagrams(doc.contentMarkdown).find(
          (item) => item.key === anchor.diagramKey,
        );
        if (!diagram)
          throw new Error("Select an entity from the saved diagram.");
        const exists =
          anchor.entityType === "node"
            ? diagram.nodes.some((node) => node.id === anchor.entityId)
            : anchor.entityType === "group"
              ? diagram.groups.some((group) => group.id === anchor.entityId)
              : diagram.edges.some((edge) => edge.id === anchor.entityId);
        if (!exists) throw new Error("That diagram entity no longer exists.");
        anchorJson = JSON.stringify(makeDiagramPassage(anchor, doc.version));
      } else {
        const text = documentText(doc.contentMarkdown);
        if (
          !passage.quote.trim() ||
          !text.startsWith(passage.quote, passage.start)
        ) {
          throw new Error("Select a passage from the saved document.");
        }
        anchorJson = JSON.stringify(
          makePassage(
            text,
            passage.start,
            passage.start + passage.quote.length,
            doc.version,
          ),
        );
      }
    }
    const row = await tx.documentAttachment.create({
      data: {
        documentId: doc.id,
        createdById: userId,
        anchorJson,
        replyToId: note.replyToId,
        kind: isText ? "TEXT" : note.kind,
        fileName: isText ? "Text note" : note.fileName,
        mimeType: isText ? "text/plain" : note.mimeType,
        size: isText ? Buffer.byteLength(note.text) : bytes.length,
        data: bytes,
        noteText: isText ? note.text : null,
      },
      select: attachmentMetadata,
    });
    const authorName = await attachmentAuthorNames(tx, [row]);
    return presentAttachment(row, authorName(row.createdById));
  });
}

export async function gkDeleteDocumentAttachment(
  db: Db,
  companyId: number,
  userId: number,
  attachmentId: number,
  reason = "Removed from the document",
) {
  if (!reason.trim()) throw new Error("A deletion reason is required.");
  return db.$transaction(
    async (tx) => {
      const item = await tx.documentAttachment.findFirst({
        where: {
          id: attachmentId,
          document: { project: { group: { companyId } } },
        },
        select: {
          ...attachmentMetadata,
          documentId: true,
          createdById: true,
          document: { select: { projectId: true } },
        },
      });
      if (!item)
        throw new Error("Note or attachment not found in this workspace.");
      await assertProjectWrite(tx, companyId, userId, item.document.projectId);
      if (
        await tx.documentAttachment.count({ where: { replyToId: item.id } })
      ) {
        throw new Error("Delete this note’s replies first.");
      }
      await tx.deletionAudit.create({
        data: {
          companyId,
          actorId: userId,
          entityId: item.id,
          entityType: "DocumentAttachment",
          reason: reason.trim(),
          snapshot: { ...item, createdAt: item.createdAt.toISOString() },
        },
      });
      await tx.documentAttachment.delete({ where: { id: item.id } });
    },
    { isolationLevel: "Serializable" },
  );
}

export async function gkSetDocumentArchived(
  db: Db,
  companyId: number,
  userId: number,
  input: unknown,
) {
  const { documentId, archived } = setDocumentArchivedSchema.parse(input);
  return db.$transaction(async (tx) => {
    const doc = await tx.projectDocument.findFirst({
      where: { id: documentId, project: { group: { companyId } } },
      select: { projectId: true },
    });
    if (!doc) throw new Error("Document not found in this workspace.");
    await assertProjectWrite(tx, companyId, userId, doc.projectId);
    const archivedAt = archived ? new Date() : null;
    const changed = await tx.projectDocument.updateMany({
      where: { id: documentId, archivedAt: archived ? null : { not: null } },
      data: { archivedAt, updatedById: userId },
    });
    if (changed.count) {
      await tx.auditLog.create({
        data: {
          companyId,
          userId,
          tableName: "project_documents",
          recordId: documentId,
          action: "UPDATE",
          newValues: { archivedAt: archivedAt?.toISOString() ?? null },
          changedFields: ["archivedAt"],
        },
      });
    }
    return tx.projectDocument.findUniqueOrThrow({
      where: { id: documentId },
      select: { id: true, archivedAt: true },
    });
  });
}

/** Audited document deletion. Attachment bytes are not copied into the audit snapshot. */
export async function deleteDocumentWithAudit(
  db: Db,
  input: {
    companyId: number;
    actorId: number;
    documentId: number;
    reason: string;
  },
) {
  if (!input.reason.trim()) throw new Error("A deletion reason is required.");
  return db.$transaction(async (tx: Tx) => {
    const doc = await tx.projectDocument.findFirst({
      where: {
        id: input.documentId,
        project: { group: { companyId: input.companyId } },
      },
      include: {
        project: { select: { id: true, name: true } },
        attachments: { select: { ...attachmentMetadata, createdById: true } },
        noteReads: { select: { id: true, userId: true, lastSeenAt: true } },
      },
    });
    if (!doc) throw new Error("Document not found in this workspace.");
    await assertProjectWrite(tx, input.companyId, input.actorId, doc.projectId);
    const audit = await tx.deletionAudit.create({
      data: {
        companyId: input.companyId,
        actorId: input.actorId,
        entityType: "ProjectDocument",
        entityId: doc.id,
        reason: input.reason.trim(),
        snapshot: {
          document: { ...doc, attachments: undefined, noteReads: undefined },
          attachments: doc.attachments,
          noteReads: doc.noteReads,
        },
      },
    });
    await tx.projectDocument.delete({ where: { id: doc.id } });
    return audit;
  });
}
