import { expect, it, vi } from "vitest";
import { documentTools } from "../tools/documents";
import type { McpToolContext } from "../types";
import { toToolCallResult } from "@/modules/mcp/utils/serialize";

it("retrieves a voice note advertised by documents.get without embedding recordings in the document text", async () => {
  const documentId = 17;
  const note = {
    id: 24,
    kind: "AUDIO",
    fileName: "review.webm",
    mimeType: "audio/webm",
    size: 4,
    createdById: 9,
    createdAt: new Date(),
    noteText: null,
    anchorJson: null,
  };
  const bytes = Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3);
  const readFile = vi.fn().mockResolvedValue({ ...note, data: bytes });
  const ctx = {
    userId: 9,
    companyId: 3,
    requestId: "document-audio",
    db: {
      userCompanyRole: { findUnique: async () => ({ role: "READ_ONLY" }) },
      project: { findFirst: async () => ({ id: 7 }) },
      projectDocument: {
        findFirst: async () => ({
          id: documentId,
          projectId: 7,
          attachments: [note],
        }),
      },
      user: { findMany: async () => [{ id: 9, fullName: "Reviewer" }] },
      documentAttachment: { findFirst: readFile },
      documentNoteRead: { findUnique: async () => null },
    },
  } as unknown as McpToolContext;
  const get = documentTools.find((tool) => tool.name === "documents.get")!;
  const metadata = toToolCallResult(await get.handler(ctx, { documentId }));
  expect(readFile).not.toHaveBeenCalled();
  expect(metadata.content).toHaveLength(1);
  const [text] = metadata.content;
  if (text?.type !== "text") throw new Error("Expected document metadata.");
  const [listed] = JSON.parse(text.text).payload.attachments;
  expect(listed.authorName).toBe("Reviewer");
  expect(listed.download).toEqual({
    tool: get.name,
    arguments: { documentId, audioAttachmentId: note.id },
  });

  const recording = toToolCallResult(
    await get.handler(ctx, listed.download.arguments),
  );
  expect(readFile).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        id: note.id,
        documentId,
        kind: "AUDIO",
        document: {
          project: {
            group: { companyId: 3 },
            members: { some: { userId: 9 } },
          },
        },
      }),
    }),
  );
  expect(recording.content).toEqual([
    {
      type: "text",
      text: expect.not.stringContaining(Buffer.from(bytes).toString("base64")),
    },
    {
      type: "audio",
      mimeType: note.mimeType,
      data: Buffer.from(bytes).toString("base64"),
    },
  ]);
  readFile.mockResolvedValueOnce(null);
  await expect(get.handler(ctx, listed.download.arguments)).rejects.toThrow(
    "Voice note not found",
  );
});
