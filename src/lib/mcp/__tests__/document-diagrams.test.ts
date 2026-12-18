import { expect, it, vi } from "vitest";
import { documentTools } from "../tools/documents";
import type { McpToolContext } from "../types";
import { toToolCallResult } from "@/modules/mcp/utils/serialize";

it("validates and round-trips diagram Markdown through the document MCP handlers and shared gatekeeper", async () => {
  const contentMarkdown = 'Before\n\n```tms-diagram\n{"version":1,"nodes":[{"id":"start","position":{"x":0,"y":0},"data":{"label":"Start"}}],"edges":[]}\n```\n\nAfter';
  let document = { id: 17, projectId: 7, title: "Workflow", contentMarkdown: "", version: 1, attachments: [] };
  const update = vi.fn(async ({ data }: { data: { title: string; contentMarkdown: string } }) => {
    document = { ...document, title: data.title, contentMarkdown: data.contentMarkdown, version: document.version + 1 };
    return document;
  });
  const audit = vi.fn();
  const db = {
    userCompanyRole: { findUnique: async () => ({ role: "SUPER_ADMIN" }) },
    project: { findFirst: async () => ({ id: 7 }) },
    projectDocument: { findFirst: async () => document, update },
    documentNoteRead: { findUnique: async () => null },
    auditLog: { create: audit },
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(db),
  };
  const ctx = { userId: 9, companyId: 3, db } as unknown as McpToolContext;
  const write = documentTools.find(tool => tool.name === "documents.update")!;
  const read = documentTools.find(tool => tool.name === "documents.get")!;
  expect(write.description).toContain("tms-diagram");
  expect(write.description).toContain("tms-mermaid");
  const input = { documentId: 17, title: "Workflow", contentMarkdown, version: 1 };
  await expect(write.handler(ctx, { ...input, contentMarkdown: contentMarkdown.replace('"version":1', '"version":9') })).rejects.toThrow("Diagram 1");
  expect(update).not.toHaveBeenCalled();
  await write.handler(ctx, input);
  expect(update).toHaveBeenCalledOnce();
  expect(audit).toHaveBeenCalledOnce();
  const result = toToolCallResult(await read.handler(ctx, { documentId: 17 }));
  const response = result.content[0];
  if (response?.type !== "text") throw new Error("Expected document response.");
  expect(JSON.parse(response.text).payload).toMatchObject({ contentMarkdown, version: 2 });
  await expect(write.handler(ctx, input)).rejects.toThrow("Reload before saving");
  expect(update).toHaveBeenCalledOnce();
});
