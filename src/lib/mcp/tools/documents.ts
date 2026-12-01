import type { McpToolDefinition } from "@/lib/mcp/types";
import {
  attachmentSchema,
  textNoteSchema,
  createDocumentSchema,
  deleteAttachmentSchema,
  deleteDocumentSchema,
  getDocumentSchema,
  listDocumentsSchema,
  setDocumentArchivedSchema,
  updateDocumentSchema,
} from "@/lib/documents/schema";
import { getDocument, listDocuments } from "@/lib/documents/query";
import {
  deleteDocumentWithAudit,
  gkAddDocumentAttachment,
  gkCreateDocument,
  gkDeleteDocumentAttachment,
  gkUpdateDocument,
  gkSetDocumentArchived,
} from "@/lib/mutations/documents";
import { assertProjectAccess, canSeeAllProjects } from "@/lib/projects/access";
import { commitResult, dataResult } from "@/modules/mcp/utils/serialize";

export const documentTools: McpToolDefinition[] = [
  {
    name: "documents.list",
    description: "List active project documents or pass archived=true for archived documents. Continue after the last document with afterId.",
    inputSchema: listDocumentsSchema,
    requiredPageKey: "documents",
    accessLevel: "READ",
    async handler(ctx, input) {
      const filters = listDocumentsSchema.parse(input);
      const seeAll = await canSeeAllProjects(ctx.db, ctx.userId, ctx.companyId);
      return dataResult({ documents: await listDocuments(ctx.db, ctx.companyId, filters, seeAll ? undefined : ctx.userId) });
    },
  },
  {
    name: "documents.get",
    description: "Read one document with markdown content and attachments.",
    inputSchema: getDocumentSchema,
    requiredPageKey: "documents",
    accessLevel: "READ",
    async handler(ctx, input) {
      const documentId = (input as { documentId: number }).documentId;
      const doc = await getDocument(ctx.db, ctx.companyId, documentId);
      if (!doc) throw new Error("Document not found in this workspace.");
      await assertProjectAccess(ctx.db, ctx.companyId, ctx.userId, doc.projectId);
      return dataResult(doc);
    },
  },
  {
    name: "documents.create",
    description: "Create a project document.",
    inputSchema: createDocumentSchema,
    requiredPageKey: "documents",
    accessLevel: "WRITE",
    async handler(ctx, input) {
      const doc = await gkCreateDocument(ctx.db, ctx.companyId, ctx.userId, input as never);
      return commitResult(doc);
    },
  },
  {
    name: "documents.update",
    description: "Update a document title/content. Pass the current version for conflict detection.",
    inputSchema: updateDocumentSchema,
    requiredPageKey: "documents",
    accessLevel: "WRITE",
    async handler(ctx, input) {
      const doc = await gkUpdateDocument(ctx.db, ctx.companyId, ctx.userId, input as never);
      return commitResult(doc);
    },
  },
  {
    name: "documents.set_archived",
    description: "Archive a document or restore it to the active list. Its content and attachments are preserved.",
    inputSchema: setDocumentArchivedSchema,
    requiredPageKey: "documents",
    accessLevel: "WRITE",
    async handler(ctx, input) {
      return commitResult(await gkSetDocumentArchived(ctx.db, ctx.companyId, ctx.userId, input));
    },
  },
  {
    name: "documents.delete",
    description: "Delete a document with an immutable audit snapshot. A reason is required.",
    inputSchema: deleteDocumentSchema,
    requiredPageKey: "documents",
    accessLevel: "WRITE",
    async handler(ctx, input) {
      const data = input as { documentId: number; reason: string };
      const audit = await deleteDocumentWithAudit(ctx.db, {
        companyId: ctx.companyId,
        actorId: ctx.userId,
        documentId: data.documentId,
        reason: data.reason,
      });
      return commitResult({ deleted: true, deletionAuditId: audit.id });
    },
  },
  {
    name: "documents.add_text_note",
    description: "Add a written note to a document. An optional passage identifies rendered text by UTF-16 offset, exact quote and saved document version. Context is computed on save.",
    inputSchema: textNoteSchema,
    requiredPageKey: "documents",
    accessLevel: "WRITE",
    async handler(ctx, input) {
      return commitResult(await gkAddDocumentAttachment(ctx.db, ctx.companyId, ctx.userId, textNoteSchema.parse(input)));
    },
  },
  {
    name: "documents.add_attachment",
    description: "Attach a base64 audio/image/file (max 5 MB). Audio notes accept an optional passage from the saved document.",
    inputSchema: attachmentSchema,
    requiredPageKey: "documents",
    accessLevel: "WRITE",
    async handler(ctx, input) {
      const attachment = await gkAddDocumentAttachment(ctx.db, ctx.companyId, ctx.userId, input as never);
      return commitResult(attachment);
    },
  },
  {
    name: "documents.delete_attachment",
    description: "Delete a document attachment.",
    inputSchema: deleteAttachmentSchema,
    requiredPageKey: "documents",
    accessLevel: "WRITE",
    async handler(ctx, input) {
      const { attachmentId, reason } = deleteAttachmentSchema.parse(input);
      await gkDeleteDocumentAttachment(ctx.db, ctx.companyId, ctx.userId, attachmentId, reason);
      return commitResult({ deleted: true });
    },
  },
];
