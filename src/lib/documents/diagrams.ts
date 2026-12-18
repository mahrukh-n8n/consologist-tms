import type { Element } from "hast";
import { z } from "zod";

export const DIAGRAM_LANGUAGE = "tms-diagram";
export const MAX_DIAGRAMS = 20;
export const MAX_DIAGRAM_NODES = 100;
export const MAX_DIAGRAM_EDGES = 300;
export const MAX_DIAGRAM_LABEL = 200;
export const MAX_DIAGRAM_COORDINATE = 1_000_000;

const id = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/);
const coordinate = z.number().min(-MAX_DIAGRAM_COORDINATE).max(MAX_DIAGRAM_COORDINATE);
const label = z.string().max(MAX_DIAGRAM_LABEL);

export const diagramSchema = z.strictObject({
  version: z.literal(1),
  nodes: z.array(z.strictObject({
    id,
    position: z.strictObject({ x: coordinate, y: coordinate }),
    data: z.strictObject({ label }),
  })).max(MAX_DIAGRAM_NODES),
  edges: z.array(z.strictObject({ id, source: id, target: id, label: label.optional() })).max(MAX_DIAGRAM_EDGES),
}).superRefine((diagram, ctx) => {
  const nodeIds = new Set(diagram.nodes.map(node => node.id));
  if (nodeIds.size !== diagram.nodes.length) {
    ctx.addIssue({ code: "custom", path: ["nodes"], message: "Node IDs must be unique." });
  }
  const edgeIds = new Set<string>();
  for (const [index, edge] of diagram.edges.entries()) {
    if (edgeIds.has(edge.id)) ctx.addIssue({ code: "custom", path: ["edges", index, "id"], message: "Edge IDs must be unique." });
    edgeIds.add(edge.id);
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      ctx.addIssue({ code: "custom", path: ["edges", index], message: "Both edge endpoints must reference existing nodes." });
    }
  }
});

export type Diagram = z.infer<typeof diagramSchema>;

export function parseDiagram(code: string): { diagram: Diagram; error?: never } | { diagram?: never; error: string } {
  let value: unknown;
  try { value = JSON.parse(code); }
  catch { return { error: "Expected valid diagram JSON." }; }
  const result = diagramSchema.safeParse(value);
  if (result.success) return { diagram: result.data };
  const issue = result.error.issues[0]!;
  return { error: `${issue.path.join(".") || "Diagram"}: ${issue.message}` };
}

/** The reader and passage index recognize the same fenced Markdown blocks. */
export function diagramCodeFromPre(element: Element): string | undefined {
  const code = element.children[0];
  if (element.tagName !== "pre" || code?.type !== "element" || code.tagName !== "code") return;
  const classes = code.properties.className;
  if (!Array.isArray(classes) || !classes.includes(`language-${DIAGRAM_LANGUAGE}`)) return;
  return code.children.map(child => child.type === "text" ? child.value : "").join("");
}

export const DIAGRAM_FORMAT_DESCRIPTION =
  `Embed editable diagrams using a fenced ${DIAGRAM_LANGUAGE} block containing JSON {"version":1,"nodes":[{"id":"a","position":{"x":0,"y":0},"data":{"label":"Start"}}],"edges":[]}. ` +
  `Each edge has id, source, target and optional label. Use unique IDs (letters, numbers, underscore or hyphen, max 100 characters) and existing node IDs for endpoints. ` +
  `Limits: ${MAX_DIAGRAMS} diagrams per document, ${MAX_DIAGRAM_NODES} nodes and ${MAX_DIAGRAM_EDGES} edges per diagram, ${MAX_DIAGRAM_LABEL} characters per label, coordinates within ±${MAX_DIAGRAM_COORDINATE}.`;
