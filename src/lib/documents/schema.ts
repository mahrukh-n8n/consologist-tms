import { z } from "zod";
import { DIAGRAM_NODE_KINDS, MAX_DIAGRAM_LABEL, MAX_DIAGRAM_NODES, MAX_DIAGRAMS } from "./diagrams";

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export const listDocumentsSchema = z.object({
  archived: z.boolean().optional(),
  afterId: z.coerce.number().int().positive().max(2147483647).optional(),
  projectId: z.coerce.number().int().positive().max(2147483647).optional(),
});

export const getDocumentSchema = z.object({
  documentId: z.coerce.number().int().positive(),
});

export const readDocumentSchema = getDocumentSchema.extend({
  audioAttachmentId: z.coerce
    .number()
    .int()
    .positive()
    .max(2147483647)
    .optional()
    .describe("ID of a voice note on this document to return as audio."),
  includeDiagramAnchors: z
    .boolean()
    .optional()
    .describe(
      "Include each Mermaid diagram's stable key and node/group/edge IDs and labels for creating entity-anchored notes.",
    ),
});

export const setDocumentArchivedSchema = getDocumentSchema.extend({
  archived: z.boolean(),
});

export const createDocumentSchema = z.object({
  projectId: z.coerce.number().int().positive(),
  title: z.string().trim().min(1).max(200),
});

const diagramTarget = {
  index: z.number().int().min(0).max(MAX_DIAGRAMS - 1),
  diagramKey: z.string().regex(/^[a-z0-9-]{1,64}$/),
  id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
};
const diagramMove = z.strictObject({
  ...diagramTarget, x: z.number().finite(), y: z.number().finite(),
});
const color = z.string().regex(/^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20})$/);
const diagramEdit = z.strictObject({
  ...diagramTarget,
  op: z.enum(["add", "update"]),
  label: z.string().min(1).max(MAX_DIAGRAM_LABEL).regex(/\S/).optional(),
  fill: color.optional(),
  stroke: color.optional(),
  textColor: color.optional(),
  kind: z.enum(DIAGRAM_NODE_KINDS).optional(),
}).refine(({ op, label, fill, stroke, textColor, kind }) =>
  op === "add" ? !!label : !!(label || fill || stroke || textColor || kind),
  "Add requires a label; update requires at least one changed field.",
);
export type DiagramEdit = z.infer<typeof diagramEdit>;
export type DiagramMove = z.infer<typeof diagramMove>;

export const updateDocumentSchema = getDocumentSchema.extend({
  title: z.string().trim().min(1).max(200).optional(),
  contentMarkdown: z.string().max(500_000).optional(),
  diagramMoves: z.array(diagramMove).min(1).max(MAX_DIAGRAM_NODES).optional()
    .describe("Set flowchart position or native diagram offset in pixels."),
  diagramEdits: z.array(diagramEdit).min(1).max(MAX_DIAGRAM_NODES).optional()
    .describe("Add an independent flowchart node with a new ID and label, or update only supplied fields."),
  version: z.coerce.number().int().positive(),
}).refine(input => !!(input.diagramMoves || input.diagramEdits) ||
  (input.title !== undefined && input.contentMarkdown !== undefined),
  "Send both title and contentMarkdown for a full save, or provide diagram changes.",
);

export const repairDocumentSchema = z.object({
  documentId: z.coerce.number().int().positive(),
  version: z.coerce.number().int().positive(),
});

export const deleteDocumentSchema = z.object({
  documentId: z.coerce.number().int().positive(),
  reason: z.string().trim().min(1).max(500),
});

export const diagramAnchorSchema = z.object({
  diagramKey: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  entityType: z.enum(["node", "group", "edge"]),
  entityId: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z0-9_-]+$/),
  label: z.string().min(1).max(8000),
});
export type DiagramAnchor = z.infer<typeof diagramAnchorSchema>;

export const passageSchema = z.object({
  start: z.number().int().nonnegative().max(1_000_000),
  quote: z.string().min(1).max(8000),
  prefix: z.string().max(48).default(""),
  suffix: z.string().max(48).default(""),
  version: z.number().int().positive(),
  diagram: diagramAnchorSchema.optional(),
});
export type Passage = z.infer<typeof passageSchema>;

export const reanchorNoteSchema = z.strictObject({
  documentId: z.number().int().positive().max(2147483647),
  attachmentId: z.number().int().positive().max(2147483647),
  expectedPassage: passageSchema.nullable(),
  passage: passageSchema,
});

const replyTarget = z.coerce
  .number()
  .int()
  .positive()
  .max(2147483647)
  .optional()
  .describe(
    "ID of a text or voice note on this document to reply to. Omit passage when replying.",
  );

export const attachmentSchema = z.object({
  documentId: z.coerce.number().int().positive(),
  kind: z.enum(["AUDIO", "IMAGE", "FILE"]).default("FILE"),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(150),
  base64: z
    .string()
    .min(1)
    .max(Math.ceil(MAX_ATTACHMENT_BYTES / 3) * 4),
  passage: passageSchema.optional(),
  replyToId: replyTarget,
});

export const deleteAttachmentSchema = z.object({
  attachmentId: z.coerce.number().int().positive(),
  reason: z.string().trim().min(1).max(500).optional(),
});

export const textNoteSchema = getDocumentSchema.extend({
  text: z.string().trim().min(1).max(4000),
  passage: passageSchema.optional(),
  replyToId: replyTarget,
});
