import { describe, expect, it, vi } from "vitest";
import { gkAddDocumentAttachment } from "./documents";
import { mermaidDiagramKey } from "@/lib/documents/mermaid-flow";
import { makeDiagramPassage } from "@/lib/documents/passages";

const source = "flowchart TD\n  A[Start] --> B[Done]";
const contentMarkdown = `Before\n\n\`\`\`mermaid\n${source}\n\`\`\``;
const key = mermaidDiagramKey(source);

function database() {
  const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
    id: 7,
    kind: data.kind,
    fileName: data.fileName,
    mimeType: data.mimeType,
    size: data.size,
    createdById: 3,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    noteText: data.noteText,
    anchorJson: data.anchorJson,
    replyToId: null,
  }));
  const db = {
    userCompanyRole: { findUnique: async () => ({ role: "SUPER_ADMIN" }) },
    projectDocument: {
      findFirst: async () => ({
        id: 1,
        projectId: 2,
        version: 4,
        contentMarkdown,
      }),
    },
    documentAttachment: { create },
    user: { findMany: async () => [{ id: 3, fullName: "Tester" }] },
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
      callback(db),
  };
  return { db, create };
}

describe("document diagram note anchors", () => {
  it("validates and stores a Mermaid entity anchor", async () => {
    const { db, create } = database();
    const anchor = makeDiagramPassage(
      { diagramKey: key, entityType: "node", entityId: "A", label: "Start" },
      4,
    );
    const result = await gkAddDocumentAttachment(db as never, 8, 3, {
      documentId: 1,
      text: "Start here",
      passage: anchor,
    });
    expect(result.passage?.diagram).toMatchObject({
      diagramKey: key,
      entityType: "node",
      entityId: "A",
    });
    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0]![0].data.anchorJson).toContain(
      '"entityId":"A"',
    );
  });

  it("rejects a diagram entity that is not in the saved document", async () => {
    const { db, create } = database();
    const anchor = makeDiagramPassage(
      {
        diagramKey: key,
        entityType: "node",
        entityId: "missing",
        label: "Missing",
      },
      4,
    );
    await expect(
      gkAddDocumentAttachment(db as never, 8, 3, {
        documentId: 1,
        text: "Missing",
        passage: anchor,
      }),
    ).rejects.toThrow("no longer exists");
    expect(create).not.toHaveBeenCalled();
  });
});
