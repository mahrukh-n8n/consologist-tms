import { expect, it, vi } from "vitest";
import { approvalHandler } from "@/lib/approval/executor";
import { documentDiagrams, makeDiagramPassage } from "@/lib/documents/passages";
import { toolRegistry } from "@/modules/mcp";
import { createMcpServer } from "@/modules/mcp/services/create-mcp-server";
import { registerMcpTools } from "../register-tools";

const contentMarkdown = "Intro\n\n```mermaid\nflowchart TD\nA[Start] --> B[End]\n```";
const text = { version: 1, start: 0, quote: "Intro" };
const diagram = makeDiagramPassage({
  diagramKey: documentDiagrams(contentMarkdown)[0]!.key,
  entityType: "node", entityId: "A", label: "Start",
}, 1);

function fixture() {
  registerMcpTools();
  const note = (id: number, replyToId: number | null, passage?: unknown) => ({
    id, replyToId, kind: "TEXT", createdById: 3, createdAt: new Date(id),
    anchorJson: passage ? JSON.stringify(passage) : null,
  });
  const attachments = [
    { ...note(1, null, text), createdById: 9 }, note(2, null, diagram),
    note(3, 1), note(4, null, text), { ...note(5, 3), kind: "AUDIO" },
    note(6, null, diagram), { ...note(7, null), kind: "FILE" },
  ];
  const doc = { id: 1, projectId: 2, version: 1, contentMarkdown, attachments };
  let marker: { lastSeenAt: Date } | null = null;
  const db = {
    projectDocument: { findFirst: async () => doc },
    documentNoteRead: {
      findUnique: async () => marker,
      upsert: vi.fn(async ({ update }) => { marker = update; }),
    },
    documentAttachment: {
      create: vi.fn(async ({ data }) => ({ ...note(8, null), ...data })),
      findFirst: async ({ where }: { where: { id: number } }) => ({
        ...attachments.find(item => item.id === where.id), document: { projectId: 2 },
      }),
      count: async () => 0, delete: vi.fn(),
    },
    deletionAudit: { create: vi.fn() },
    user: { findMany: async () => [] },
    userCompanyRole: { findUnique: async () => ({ role: "SUPER_ADMIN" }) },
    project: { findFirst: vi.fn(async (): Promise<{ id: number } | null> => ({ id: 2 })) },
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(db),
  };
  const permissionChecker = vi.fn(async () => ({ needsApproval: false }));
  const approvalRouter = vi.fn(async () => ({ pendingApprovalId: 42 }));
  const server = createMcpServer(
    { userId: 9, companyId: 8, requestId: "notes" }, toolRegistry,
    { db: db as never, apiKeyValidator: vi.fn(), auditWriter: vi.fn(), approvalRouter, permissionChecker },
  );
  const call = (name: string, args: Record<string, unknown> = { documentId: 1 }) =>
    server.handleCallTool({ name: `documents.${name}`, arguments: args });
  return { call, db, permissionChecker, approvalRouter };
}

it("reads in thread order without marking, then explicitly marks only the caller", async () => {
  const { call, db, permissionChecker } = fixture();
  expect((await call("get")).payload).toMatchObject({
    unreadNoteIds: [2, 3, 4, 5, 6], orderedUnreadNoteIds: [3, 5, 2, 4, 6],
    unreadByRoot: { 1: 2, 2: 1, 4: 1, 6: 1 },
    unreadByAnchor: [
      { rootIds: [1, 4], count: 3, passage: text },
      { rootIds: [2, 6], count: 2, passage: diagram },
    ],
  });
  expect(db.documentNoteRead.upsert).not.toHaveBeenCalled();
  expect(await call("mark_notes_read")).toMatchObject({ kind: "commit", payload: { notesSeenAt: expect.any(String) } });
  expect(permissionChecker).toHaveBeenCalledWith(9, 8, "documents", "PROJECT_WRITE");
  expect(db.documentNoteRead.upsert).toHaveBeenCalledWith(expect.objectContaining({
    where: { documentId_userId: { documentId: 1, userId: 9 } },
  }));
  expect((await call("get")).payload).toMatchObject({ orderedUnreadNoteIds: [], unreadByRoot: { 1: 0 } });
});

it("defers marking and rechecks project access for the submitter", async () => {
  const { call, db, permissionChecker, approvalRouter } = fixture();
  permissionChecker.mockResolvedValue({ needsApproval: true });
  expect((await call("mark_notes_read")).payload).toMatchObject({ pendingApprovalId: 42 });
  const name = "documents.mark_notes_read";
  const args = { documentId: 1 };
  expect(approvalRouter).toHaveBeenCalledWith(9, 8, "documents", name, args);
  const approve = approvalHandler(name)!;
  db.project.findFirst.mockResolvedValueOnce(null);
  await expect(approve(db as never, args, 9, 8)).rejects.toThrow(/Project not found/);
  expect(db.documentNoteRead.upsert).not.toHaveBeenCalled();
  await expect(approve(db as never, args, 9, 8)).resolves.toMatchObject({ entityId: 1 });
  expect(db.documentNoteRead.upsert).toHaveBeenCalledOnce();
});

it.each([text, diagram])("accepts anchored audio and inherited audio replies, not files: $quote", async (passage) => {
  const { call, db } = fixture();
  const audio = { documentId: 1, kind: "AUDIO", fileName: "a.webm", mimeType: "audio/webm", base64: "AQID" };
  expect((await call("add_attachment", { ...audio, passage })).payload).toMatchObject({ kind: "AUDIO", passage });
  const replyToId = passage === diagram ? 2 : 5;
  expect((await call("add_attachment", { ...audio, replyToId })).payload).toMatchObject({ kind: "AUDIO", replyToId, passage: null });
  for (const invalid of [{ passage, replyToId: 5 }, { kind: "FILE", passage }, { kind: "IMAGE", replyToId: 5 }]) {
    expect((await call("add_attachment", { ...audio, ...invalid })).ok).toBe(false);
  }
  expect(db.documentAttachment.create).toHaveBeenCalledTimes(2);
});

it("audits voice note deletion without a typed reason", async () => {
  const { call, db } = fixture();
  expect((await call("delete_attachment", { attachmentId: 5 })).ok).toBe(true);
  expect(db.deletionAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({
    actorId: 9, entityId: 5, reason: "Removed from the document", snapshot: expect.objectContaining({ kind: "AUDIO" }),
  }) });
  expect(db.documentAttachment.delete).toHaveBeenCalledWith({ where: { id: 5 } });
});