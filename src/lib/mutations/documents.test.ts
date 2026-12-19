import { describe, expect, it, vi } from "vitest";
import { gkAddDocumentAttachment, gkReanchorDocumentNote } from "./documents";
import { mermaidDiagramKey } from "@/lib/documents/mermaid-flow";
import { makeDiagramPassage, makePassage } from "@/lib/documents/passages";

const source = "flowchart TD\n  A[Start] --> B[Done]";
const contentMarkdown = `Before\n\n\`\`\`mermaid\n${source}\n\`\`\``;
const key = mermaidDiagramKey(source);

function database(markdown = contentMarkdown) {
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
        contentMarkdown: markdown,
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

describe("reanchoring document comments", () => {
  const passage = makePassage("Before", 0, 6, 4);
  const target = makeDiagramPassage(
    { diagramKey: key, entityType: "node", entityId: "A", label: "Start" }, 4,
  );
  const input = { documentId: 1, attachmentId: 7, expectedPassage: null, passage };

  function fixture(kind = "TEXT", anchorJson: string | null = null, replyToId: number | null = null, markdown = contentMarkdown) {
    const { db } = database(markdown);
    const findFirst = vi.fn(async () => ({
      id: 7, createdById: 3, createdAt: new Date(0), kind, anchorJson, replyToId,
      fileName: "Note", size: 4, mimeType: "text/plain", noteText: "Keep",
    }));
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const audit = vi.fn();
    Object.assign(db.documentAttachment, { findFirst, updateMany });
    Object.assign(db, { auditLog: { create: audit } });
    const move = (raw: unknown) => gkReanchorDocumentNote(db as never, 8, 9, raw);
    return { move, findFirst, updateMany, audit, db };
  }

  it("moves stale audio to a saved entity with both CAS guards and an audit", async () => {
    const expectedPassage = makePassage("Gone", 0, 4, 1);
    const anchorJson = JSON.stringify(expectedPassage);
    const { move, updateMany, audit } = fixture("AUDIO", anchorJson);
    const result = await move({ ...input, expectedPassage, passage: target });
    expect(result).toMatchObject({ id: 7, createdById: 3, authorName: "Tester", passage: target });
    expect(updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: 7, documentId: 1, replyToId: null, anchorJson,
        document: expect.objectContaining({ version: 4, project: { group: { companyId: 8 } } }) }),
      data: { anchorJson: JSON.stringify(target) },
    });
    expect(audit).toHaveBeenCalledWith({ data: expect.objectContaining({
      recordId: 7, userId: 9, companyId: 8, action: "UPDATE", changedFields: ["anchorJson"],
    }) });
  });

  it("anchors an unanchored text root and rebuilds saved context", async () => {
    const { move, updateMany } = fixture("TEXT", null, null, "Before after");
    expect(await move(input)).toMatchObject({ noteText: "Keep", passage: { suffix: " after" } });
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ anchorJson: null }) }));
  });

  it.each(["FILE", "IMAGE", "reply"])("rejects %s", async (kind) => {
    const { move, updateMany } = kind === "reply" ? fixture("TEXT", null, 2) : fixture(kind);
    await expect(move(input)).rejects.toThrow();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("rejects stale expectations, versions, wrong offsets, and missing expectations", async () => {
    const { move, updateMany } = fixture();
    for (const raw of [
      { ...input, expectedPassage: passage }, { ...input, expectedPassage: undefined },
      { ...input, passage: { ...passage, version: 3 } },
      { ...input, passage: { ...passage, start: 1 } },
    ]) await expect(move(raw)).rejects.toThrow();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("limits the lookup to this document and workspace, without loading bytes", async () => {
    const { move, findFirst, updateMany } = fixture();
    findFirst.mockResolvedValueOnce(null as never);
    await expect(move(input)).rejects.toThrow(/not found/);
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: 7, documentId: 1, document: { project: { group: { companyId: 8 } } } },
      select: expect.not.objectContaining({ data: true }),
    });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("does not audit a lost race", async () => {
    const { move, updateMany, audit } = fixture();
    updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(move(input)).rejects.toThrow(/changed/);
    expect(audit).not.toHaveBeenCalled();
  });

  it("rejects duplicate diagram keys on both creation and reanchoring", async () => {
    const { db, move, updateMany } = fixture("TEXT", null, null, `${contentMarkdown}\n\n${contentMarkdown}`);
    await expect(move({ ...input, passage: target })).rejects.toThrow(/ambiguous/i);
    await expect(gkAddDocumentAttachment(db as never, 8, 9, {
      documentId: 1, text: "Note", passage: target,
    })).rejects.toThrow(/ambiguous/i);
    expect(updateMany).not.toHaveBeenCalled();
  });
});
