import { expect, it, vi } from "vitest";
import { documentTools } from "../tools/documents";
import type { McpToolContext } from "../types";
import { toToolCallResult } from "@/modules/mcp/utils/serialize";

it("validates and round-trips Mermaid diagram Markdown through the document MCP handlers and shared gatekeeper", async () => {
  const state = {
    version: 1,
    source: "flowchart TD\n  A[Start] --> B[Done]",
    theme: "redux",
    nodes: [
      {
        id: "A",
        position: { x: 0, y: 0 },
        data: { label: "Start", kind: "start", fill: "#E1BEE7" },
      },
      {
        id: "B",
        position: { x: 0, y: 160 },
        data: { label: "Done", kind: "end" },
      },
    ],
    edges: [
      {
        id: "e1",
        source: "A",
        target: "B",
        type: "smoothstep",
        style: "solid",
        arrow: "end",
      },
    ],
  };
  const contentMarkdown = `Before\n\n\`\`\`tms-mermaid\n${JSON.stringify(state)}\n\`\`\`\n\nAfter`;
  let document = {
    id: 17,
    projectId: 7,
    title: "Workflow",
    contentMarkdown: "",
    version: 1,
    attachments: [],
  };
  const update = vi.fn(
    async ({ data }: { data: { title: string; contentMarkdown: string } }) => {
      document = {
        ...document,
        title: data.title,
        contentMarkdown: data.contentMarkdown,
        version: document.version + 1,
      };
      return document;
    },
  );
  const audit = vi.fn();
  const createNote=vi.fn(async ({data}:{data:Record<string,unknown>})=>({...data,id:8,createdAt:new Date(),replyToId:null}));
  const db = {
    documentAttachment:{create:createNote},user:{findMany:async()=>[{id:9,fullName:"Tester"}]},
    userCompanyRole: { findUnique: async () => ({ role: "SUPER_ADMIN" }) },
    project: { findFirst: async () => ({ id: 7 }) },
    projectDocument: { findFirst: async () => document, update },
    documentNoteRead: { findUnique: async () => null },
    auditLog: { create: audit },
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
      callback(db),
  };
  const ctx = { userId: 9, companyId: 3, db } as unknown as McpToolContext;
  const write = documentTools.find((tool) => tool.name === "documents.update")!;
  const read = documentTools.find((tool) => tool.name === "documents.get")!;
  expect(write.description).toContain("tms-mermaid");
  expect(write.description).toContain("theme");
  const input = {
    documentId: 17,
    title: "Workflow",
    contentMarkdown,
    version: 1,
  };
  await expect(
    write.handler(ctx, {
      ...input,
      contentMarkdown: contentMarkdown.replace(
        '"kind":"start"',
        '"kind":"bogus"',
      ),
    }),
  ).rejects.toThrow("Mermaid diagram 1");
  await expect(
    write.handler(ctx, {
      ...input,
      contentMarkdown: "```mermaid\nunknownDiagram\nA->>B: Hi\n```",
    }),
  ).rejects.toThrow("Mermaid diagram 1");
  expect(update).not.toHaveBeenCalled();
  await write.handler(ctx, input);
  expect(update).toHaveBeenCalledOnce();
  expect(audit).toHaveBeenCalledOnce();
  const result = toToolCallResult(await read.handler(ctx, { documentId: 17 }));
  const response = result.content[0];
  if (response?.type !== "text") throw new Error("Expected document response.");
  expect(JSON.parse(response.text).payload).toMatchObject({
    contentMarkdown,
    version: 2,
  });
  const anchorsResult = toToolCallResult(
    await read.handler(ctx, { documentId: 17, includeDiagramAnchors: true }),
  );
  const anchorsResponse = anchorsResult.content[0];
  if (anchorsResponse?.type !== "text")
    throw new Error("Expected document response.");
  const catalog = JSON.parse(anchorsResponse.text).payload.diagrams[0];
  expect(catalog).toMatchObject({
    index: 0,
    key: expect.stringMatching(/^d/),
    groups: [],
  });
  expect(catalog.nodes).toMatchObject([
    { id: "A", label: "Start", kind: "start" },
    { id: "B", label: "Done", kind: "end" },
  ]);
  expect(catalog.nodes[0].anchor).toMatchObject({
    start: 0,
    quote: "Start",
    version: 2,
    diagram: {
      diagramKey: catalog.key,
      entityType: "node",
      entityId: "A",
      label: "Start",
    },
  });
  expect(catalog.edges[0]).toMatchObject({
    id: "e1",
    source: "A",
    target: "B",
    anchor: { diagram: { entityType: "edge", entityId: "e1" } },
  });
  await expect(write.handler(ctx, input)).rejects.toThrow(
    "Reload before saving",
  );
  expect(update).toHaveBeenCalledOnce();
  const rawMermaid =
    "Before\n\n```mermaid\nflowchart TD\n  A[Start] --> B[Done]\n```\n\n" +
    "```mermaid\nsequenceDiagram\nA->>B: Hi\n```\n\nAfter";
  await write.handler(ctx, {
    ...input,
    version: 2,
    contentMarkdown: rawMermaid,
  });
  expect(update).toHaveBeenCalledTimes(2);
  const rawRead = toToolCallResult(await read.handler(ctx, { documentId: 17 }));
  const rawResponse = rawRead.content[0];
  if (rawResponse?.type !== "text")
    throw new Error("Expected document response.");
  expect(JSON.parse(rawResponse.text).payload).toMatchObject({
    contentMarkdown: rawMermaid,
    version: 3,
  });
  async function diagrams(){const response=toToolCallResult(await read.handler(ctx,{documentId:17,includeDiagramAnchors:true})).content[0];if(response?.type!=="text") throw new Error("Expected diagram readback");return JSON.parse(response.text).payload.diagrams;}
  const [flow,seq]=await diagrams();
  expect(seq.nodes.map((n:{label:string})=>n.label)).toEqual(["A","B","Hi"]);
  const move={index:seq.index,diagramKey:seq.key,id:seq.nodes[0].id,x:15,y:-8};
  const updateInput={...input,version:3,contentMarkdown:rawMermaid};
  await expect(write.handler(ctx,{...updateInput,diagramMoves:[{...move,id:"bogus"}]})).rejects.toThrow("Unknown diagram");
  await expect(write.handler(ctx,{...updateInput,diagramMoves:[{...move,diagramKey:"stale"}]})).rejects.toThrow("Diagram changed");
  await write.handler(ctx,{...updateInput,diagramMoves:[move,{...move,index:0,diagramKey:flow.key,id:"A"}]});
  const [flowAfter,seqAfter]=await diagrams();
  expect(flowAfter.nodes[0].position).toEqual({x:15,y:-8});
  expect(seqAfter.nodes[0].offset).toEqual({x:15,y:-8});
  expect(seqAfter.key).toEqual(seq.key);
  const add=documentTools.find(tool=>tool.name==="documents.add_text_note")!;
  const note={documentId:17,text:"Check actor",passage:seqAfter.nodes[0].anchor};
  await expect(add.handler(ctx,{...note,passage:seq.nodes[0].anchor})).rejects.toThrow("document changed");
  await add.handler(ctx,note);
  expect(createNote).toHaveBeenCalledOnce();
  expect(JSON.parse(String(createNote.mock.calls[0]![0].data.anchorJson))).toEqual(note.passage);
});
