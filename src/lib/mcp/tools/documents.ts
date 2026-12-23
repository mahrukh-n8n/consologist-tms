import { MERMAID_FLOW_FORMAT_DESCRIPTION } from "@/lib/documents/mermaid-flow";
import type { McpToolDefinition } from "@/lib/mcp/types";
import {
  attachmentSchema,
  textNoteSchema,
  createDocumentSchema,
  deleteAttachmentSchema,
  deleteDocumentSchema,
  getDocumentSchema,
  type Passage,
  readDocumentSchema,
  reanchorNoteSchema,
  listDocumentsSchema,
  repairDocumentSchema,
  setDocumentArchivedSchema,
  updateDocumentSchema,
} from "@/lib/documents/schema";
import {
  getDocument,
  listDocuments,
  readAttachmentFile,
} from "@/lib/documents/query";
import { documentDiagrams, documentText, makeDiagramPassage } from "@/lib/documents/passages";
import { getDocumentNoteSeenAt, markDocumentNotesSeen, unreadNoteIds } from "@/lib/documents/reads";
import { threadEntries, unreadByRoot } from "@/lib/documents/threads";
import type { DocumentAttachmentMeta } from "@/lib/documents/attachment";
import {
  deleteDocumentWithAudit,
  gkAddDocumentAttachment,
  gkCreateDocument,
  gkDeleteDocumentAttachment,
  gkReanchorDocumentNote,
  gkRepairDocumentMarkdown,
  gkUpdateDocument,
  gkSetDocumentArchived,
} from "@/lib/mutations/documents";
import { assertProjectAccess, canSeeAllProjects } from "@/lib/projects/access";
import { commitResult, dataResult } from "@/modules/mcp/utils/serialize";

function unreadSummary(notes: DocumentAttachmentMeta[], ids: number[]) {
  const unread = new Set(ids);
  const counts = unreadByRoot(notes, ids);
  const anchors = new Map<string, { passage: Passage; rootIds: number[]; count: number }>();
  const orderedUnreadNoteIds: number[] = [];
  for (const { note, depth } of threadEntries(notes, [])) {
    if (unread.has(note.id)) orderedUnreadNoteIds.push(note.id);
    if (depth !== 0) continue;
    const count = counts.get(note.id) ?? 0;
    counts.set(note.id, count);
    const { passage } = note;
    if (!passage) continue;
    const { diagram, version, start, quote } = passage;
    const key = JSON.stringify(diagram
      ? [diagram.diagramKey, diagram.entityType, diagram.entityId]
      : [version, start, quote]);
    const group = anchors.get(key) ?? { passage, rootIds: [], count: 0 };
    group.rootIds.push(note.id);
    group.count += count;
    anchors.set(key, group);
  }
  return {
    unreadNoteIds: ids,
    orderedUnreadNoteIds,
    unreadByRoot: Object.fromEntries(counts),
    unreadByAnchor: [...anchors.values()],
  };
}

export const documentTools: McpToolDefinition[] = [
  {
    name: "documents.list",
    description:
      "List active project documents or pass archived=true for archived documents. Continue after the last document with afterId.",
    inputSchema: listDocumentsSchema,
    requiredPageKey: "documents",
    accessLevel: "READ",
    async handler(ctx, input) {
      const filters = listDocumentsSchema.parse(input);
      const seeAll = await canSeeAllProjects(ctx.db, ctx.userId, ctx.companyId);
      return dataResult({
        documents: await listDocuments(
          ctx.db,
          ctx.companyId,
          filters,
          seeAll ? undefined : ctx.userId,
        ),
      });
    },
  },
  {
    name: "documents.get",
    description:
      "Read saved Markdown and notes without marking them read. Use orderedUnreadNoteIds for depth-first traversal, unreadByRoot and unreadByAnchor for counts including replies. For documents.reanchor_note use a root attachment's id and stored passage (null for general notes). Replies have replyToId. Set includeDiagramAnchors=true for renderedText, stable diagram keys, node/group/edge anchors, IDs, labels and positions or native offsets for documents.update diagramMoves. Voice notes include a download call; pass audioAttachmentId for MCP audio content.",
    inputSchema: readDocumentSchema,
    requiredPageKey: "documents",
    accessLevel: "READ",
    async handler(ctx, input) {
      const { documentId, audioAttachmentId, includeDiagramAnchors } =
        readDocumentSchema.parse(input);
      if (audioAttachmentId !== undefined) {
        const file = await readAttachmentFile(
          ctx.db,
          ctx.companyId,
          ctx.userId,
          audioAttachmentId,
          {
            voiceNoteOnDocument: documentId,
          },
        );
        if (!file) throw new Error("Voice note not found on this document.");
        return {
          ...dataResult({
            documentId,
            audioAttachmentId,
            fileName: file.fileName,
            mimeType: file.mimeType,
          }),
          audio: {
            type: "audio",
            mimeType: file.mimeType,
            data: Buffer.from(file.data).toString("base64"),
          },
        };
      }
      const doc = await getDocument(ctx.db, ctx.companyId, documentId);
      if (!doc) throw new Error("Document not found in this workspace.");
      await assertProjectAccess(
        ctx.db,
        ctx.companyId,
        ctx.userId,
        doc.projectId,
      );
      const notesSeenAt = await getDocumentNoteSeenAt(
        ctx.db,
        documentId,
        ctx.userId,
      );
      const notes = doc.attachments.filter(
        (note) => note.kind === "TEXT" || note.kind === "AUDIO",
      );
      return dataResult({
        ...doc,
        notesSeenAt,
        ...unreadSummary(notes, unreadNoteIds(notes, notesSeenAt, ctx.userId)),
        attachments: doc.attachments.map((note) =>
          note.kind === "AUDIO"
            ? {
                ...note,
                download: {
                  tool: "documents.get",
                  arguments: { documentId, audioAttachmentId: note.id },
                },
              }
            : note,
        ),
        ...(includeDiagramAnchors
          ? {
              renderedText: documentText(doc.contentMarkdown),
              diagrams: documentDiagrams(doc.contentMarkdown).map(
                (diagram, index) => {
                  const anchor = (
                    entityType: "node" | "group" | "edge",
                    entityId: string,
                    label: string,
                  ) =>
                    makeDiagramPassage(
                      {
                        diagramKey: diagram.key,
                        entityType,
                        entityId,
                        label: label.slice(0, 8000) || entityId,
                      },
                      doc.version,
                    );
                  return {
                    index,
                    key: diagram.key,
                    nodes: diagram.nodes.map((node) => ({
                      ...node,
                      anchor: anchor("node", node.id, node.label),
                    })),
                    groups: diagram.groups.map((group) => ({
                      ...group,
                      anchor: anchor("group", group.id, group.label),
                    })),
                    edges: diagram.edges.map((edge) => ({
                      ...edge,
                      anchor: anchor(
                        "edge",
                        edge.id,
                        edge.label ?? `${edge.source} → ${edge.target}`,
                      ),
                    })),
                  };
                },
              ),
            }
          : {}),
      });
    },
  },
  {
    name: "documents.mark_notes_read",
    description: "Mark all notes on this document read for the authenticated user at execution time. Returns notesSeenAt.",
    inputSchema: getDocumentSchema,
    requiredPageKey: "documents",
    accessLevel: "PROJECT_WRITE",
    async handler(ctx, input) {
      const { documentId } = getDocumentSchema.parse(input);
      const notesSeenAt = await markDocumentNotesSeen(ctx.db, ctx.companyId, ctx.userId, documentId);
      return commitResult({ documentId, notesSeenAt });
    },
  },
  {
    name: "documents.create",
    description: "Create a project document.",
    inputSchema: createDocumentSchema,
    requiredPageKey: "documents",
    accessLevel: "PROJECT_WRITE",
    async handler(ctx, input) {
      const doc = await gkCreateDocument(
        ctx.db,
        ctx.companyId,
        ctx.userId,
        input as never,
      );
      return commitResult(doc);
    },
  },
  {
    name: "documents.update",
    description:
      "Pass documentId and current version. For diagramEdits or diagramMoves omit title and contentMarkdown. Use documents.get with includeDiagramAnchors for index, key (diagramKey) and IDs. Target each node once. For a full save send title and contentMarkdown (plain markdown, no raw HTML or angle-bracket links). " +
      MERMAID_FLOW_FORMAT_DESCRIPTION,
    inputSchema: updateDocumentSchema,
    requiredPageKey: "documents",
    accessLevel: "PROJECT_WRITE",
    async handler(ctx, input) {
      const doc = await gkUpdateDocument(
        ctx.db,
        ctx.companyId,
        ctx.userId,
        input,
      );
      return commitResult(doc);
    },
  },
  {
    name: "documents.repair_markup",
    description:
      "Repair a document that contains raw HTML or angle-bracket links by converting them to plain markdown. Pass the current version.",
    inputSchema: repairDocumentSchema,
    requiredPageKey: "documents",
    accessLevel: "PROJECT_WRITE",
    async handler(ctx, input) {
      const doc = await gkRepairDocumentMarkdown(
        ctx.db,
        ctx.companyId,
        ctx.userId,
        input,
      );
      return commitResult(doc);
    },
  },
  {
    name: "documents.set_archived",
    description:
      "Archive a document or restore it to the active list. Its content and attachments are preserved.",
    inputSchema: setDocumentArchivedSchema,
    requiredPageKey: "documents",
    accessLevel: "PROJECT_WRITE",
    async handler(ctx, input) {
      return commitResult(
        await gkSetDocumentArchived(ctx.db, ctx.companyId, ctx.userId, input),
      );
    },
  },
  {
    name: "documents.delete",
    description:
      "Delete a document with an immutable audit snapshot. A reason is required.",
    inputSchema: deleteDocumentSchema,
    requiredPageKey: "documents",
    accessLevel: "PROJECT_WRITE",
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
    description:
      "Add a written note to a document. An optional passage identifies rendered text by UTF-16 offset, exact quote and saved document version, or a Mermaid entity by diagramKey, entityType, entityId and label. To reply to a note or reply, pass replyToId instead of passage.",
    inputSchema: textNoteSchema,
    requiredPageKey: "documents",
    accessLevel: "PROJECT_WRITE",
    async handler(ctx, input) {
      return commitResult(
        await gkAddDocumentAttachment(
          ctx.db,
          ctx.companyId,
          ctx.userId,
          textNoteSchema.parse(input),
        ),
      );
    },
  },
  {
    name: "documents.add_attachment",
    description:
      "Attach a base64 audio/image/file (max 5 MB). Audio notes accept a text or Mermaid-entity passage, or a replyToId to record a reply.",
    inputSchema: attachmentSchema,
    requiredPageKey: "documents",
    accessLevel: "PROJECT_WRITE",
    async handler(ctx, input) {
      const attachment = await gkAddDocumentAttachment(
        ctx.db,
        ctx.companyId,
        ctx.userId,
        input as never,
      );
      return commitResult(attachment);
    },
  },
  {
    name: "documents.reanchor_note",
    description:
      "Move a root TEXT or AUDIO note, including a general or orphaned note, without changing IDs, authorship or replies. Read documents.get with includeDiagramAnchors=true. Pass documentId, attachmentId and the exact stored passage as expectedPassage (null if general). For passage use a node/group/edge anchor or {version, start, quote} with the current version and zero-based UTF-16 offset in renderedText. Returns updated attachment metadata. Re-read on conflict.",
    inputSchema: reanchorNoteSchema,
    requiredPageKey: "documents",
    accessLevel: "PROJECT_WRITE",
    async handler(ctx, input) {
      return commitResult(
        await gkReanchorDocumentNote(ctx.db, ctx.companyId, ctx.userId, input),
      );
    },
  },
  {
    name: "documents.delete_attachment",
    description: "Delete a note or attachment with an audit snapshot. Reason is optional. Delete replies first.",
    inputSchema: deleteAttachmentSchema,
    requiredPageKey: "documents",
    accessLevel: "PROJECT_WRITE",
    async handler(ctx, input) {
      const { attachmentId, reason } = deleteAttachmentSchema.parse(input);
      await gkDeleteDocumentAttachment(
        ctx.db,
        ctx.companyId,
        ctx.userId,
        attachmentId,
        reason,
      );
      return commitResult({ deleted: true });
    },
  },
];
