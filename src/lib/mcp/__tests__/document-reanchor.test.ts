import { expect, it, vi } from "vitest";
import { approvalHandler } from "@/lib/approval/executor";
import type { Passage } from "@/lib/documents/schema";
import { toolRegistry } from "@/modules/mcp";
import { createMcpServer } from "@/modules/mcp/services/create-mcp-server";
import { registerMcpTools } from "../register-tools";

it("discovers and moves a voice thread between saved anchors, rechecking queued changes on approval", async () => {
  registerMcpTools();
  const name = "documents.reanchor_note";
  const note = {
    id: 7, kind: "AUDIO", createdById: 3, createdAt: new Date(0),
    replyToId: null, anchorJson: null as string | null, noteText: null,
    fileName: "voice.webm", mimeType: "audio/webm", size: 4,
  };
  const reply = { ...note, id: 8, kind: "TEXT", replyToId: 7, noteText: "Keep" };
  const doc = {
    id: 1, projectId: 2, version: 4, archivedAt: null, attachments: [note, reply],
    contentMarkdown: "**Before**\n\n```mermaid\nflowchart TD\nA[Start] --> B[End]\n```",
  };
  const updateMany = vi.fn(async ({ data }: { data: { anchorJson: string } }) => {
    Object.assign(note, data);
    return { count: 1 };
  });
  const db = {
    projectDocument: { findFirst: async () => doc },
    documentAttachment: { findFirst: async () => ({ ...note }), updateMany },
    documentNoteRead: { findUnique: async () => null },
    user: { findMany: async () => [{ id: 3, fullName: "Author" }] },
    userCompanyRole: { findUnique: async () => ({ role: "SUPER_ADMIN" }) },
    project: { findFirst: async () => ({ id: 2 }) },
    auditLog: { create: vi.fn() },
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(db),
  };
  let needsApproval = false;
  const approvalRouter = vi.fn(async () => ({ pendingApprovalId: 42 }));
  const server = createMcpServer(
    { userId: 9, companyId: 8, requestId: "move" }, toolRegistry,
    { db: db as never, apiKeyValidator: vi.fn(), auditWriter: vi.fn(), approvalRouter,
      permissionChecker: async () => ({ needsApproval }) },
  );
  const tools = (await server.handleListTools()).tools;
  expect(tools.find(t => t.name === name)?.inputSchema).toMatchObject({
    required: expect.arrayContaining(["documentId", "attachmentId", "expectedPassage", "passage"]),
  });
  const read = async () => {
    const result = await server.handleCallTool({ name: "documents.get", arguments: { documentId: 1, includeDiagramAnchors: true } });
    expect(result.ok).toBe(true);
    return result.payload as {
      renderedText: string; version: number; attachments: { passage: Passage | null }[];
      diagrams: { nodes: { anchor: Passage }[] }[];
    };
  };
  const before = await read();
  const passage = before.diagrams[0]!.nodes[0]!.anchor;
  const target = { documentId: 1, attachmentId: 7, passage };
  expect((await server.handleCallTool({ name, arguments: target })).errorCode).toBe("VALIDATION_ERROR");
  const moved = await server.handleCallTool({ name, arguments: { ...target, expectedPassage: before.attachments[0]!.passage } });
  expect(moved).toMatchObject({ kind: "commit", payload: { id: 7, createdById: 3, passage } });
  const current = await read();
  expect(current.attachments[0]).toMatchObject({ passage, download: { tool: "documents.get" } });
  needsApproval = true;
  const text = { version: current.version, start: current.renderedText.indexOf("Before"), quote: "Before", prefix: "", suffix: "" };
  const input = { ...target, expectedPassage: current.attachments[0]!.passage, passage: text };
  expect(await server.handleCallTool({ name, arguments: input })).toMatchObject({ payload: { pendingApprovalId: 42 } });
  expect(approvalRouter).toHaveBeenCalledWith(9, 8, "documents", name, input);
  expect(updateMany).toHaveBeenCalledOnce();
  const approve = approvalHandler(name)!;
  await expect(approve(db as never, input, 9, 8)).resolves.toMatchObject({ entityId: 7, result: { createdById: 3, passage: { quote: "Before" } } });
  await expect(approve(db as never, input, 9, 8)).rejects.toThrow();
  expect(updateMany).toHaveBeenCalledTimes(2);
  expect((await read()).attachments).toMatchObject([
    { id: 7, createdById: 3, passage: { quote: "Before" } },
    { id: 8, replyToId: 7, noteText: "Keep", passage: null },
  ]);
});