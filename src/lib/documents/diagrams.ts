import type { Element } from "hast";
import { z } from "zod";

export const DIAGRAM_LANGUAGE = "tms-diagram";
export const MAX_DIAGRAMS = 20;
export const MAX_DIAGRAM_NODES = 100;
export const MAX_DIAGRAM_EDGES = 300;
export const MAX_DIAGRAM_LABEL = 200;
export const MAX_DIAGRAM_COORDINATE = 1_000_000;
export const DIAGRAM_NODE_KINDS = ["start", "process", "decision", "data", "database", "circle", "hexagon", "subroutine", "end", "note", "text"] as const;
export const DIAGRAM_COLORS = ["slate", "blue", "green", "amber", "red", "purple", "pink", "teal", "orange", "gray"] as const;
export const DIAGRAM_EDGE_TYPES = ["default", "straight", "step", "smoothstep"] as const;
export const DIAGRAM_EDGE_STYLES = ["solid", "dashed", "dotted"] as const;
export const DIAGRAM_ARROWS = ["end", "start", "both", "none"] as const;
export const DIAGRAM_TEXT_ALIGNS = ["left", "center", "right"] as const;
export const DIAGRAM_FONT_SIZES = ["sm", "md", "lg"] as const;
export const DIAGRAM_BACKGROUNDS = ["default", ...DIAGRAM_COLORS] as const;
export type DiagramNodeKind = (typeof DIAGRAM_NODE_KINDS)[number];
export type DiagramColor = (typeof DIAGRAM_COLORS)[number];
export type DiagramEdgeType = (typeof DIAGRAM_EDGE_TYPES)[number];
export type DiagramEdgeStyle = (typeof DIAGRAM_EDGE_STYLES)[number];
export type DiagramArrow = (typeof DIAGRAM_ARROWS)[number];
export type DiagramTextAlign = (typeof DIAGRAM_TEXT_ALIGNS)[number];
export type DiagramFontSize = (typeof DIAGRAM_FONT_SIZES)[number];
export type DiagramBackground = (typeof DIAGRAM_BACKGROUNDS)[number];

const id = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/);
const coordinate = z.number().min(-MAX_DIAGRAM_COORDINATE).max(MAX_DIAGRAM_COORDINATE);
const label = z.string().max(MAX_DIAGRAM_LABEL);

export const diagramSchema = z.strictObject({
  version: z.literal(1),
  title: label.optional(),
  background: z.enum(DIAGRAM_BACKGROUNDS).optional(),
  nodes: z.array(z.strictObject({
    id,
    position: z.strictObject({ x: coordinate, y: coordinate }),
    data: z.strictObject({
      label,
      kind: z.enum(DIAGRAM_NODE_KINDS).optional(),
      color: z.enum(DIAGRAM_COLORS).optional(),
      align: z.enum(DIAGRAM_TEXT_ALIGNS).optional(),
      fontSize: z.enum(DIAGRAM_FONT_SIZES).optional(),
    }),
  })).max(MAX_DIAGRAM_NODES),
  edges: z.array(z.strictObject({
    id, source: id, target: id, label: label.optional(),
    type: z.enum(DIAGRAM_EDGE_TYPES).optional(),
    style: z.enum(DIAGRAM_EDGE_STYLES).optional(),
    arrow: z.enum(DIAGRAM_ARROWS).optional(),
    color: z.enum(DIAGRAM_COLORS).optional(),
    animated: z.boolean().optional(),
  })).max(MAX_DIAGRAM_EDGES),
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
  `Embed editable diagrams using a fenced ${DIAGRAM_LANGUAGE} block containing JSON {"version":1,"title":"Workflow","background":"slate","nodes":[{"id":"a","position":{"x":0,"y":0},"data":{"label":"Start\nline 2","kind":"start","color":"green"}}],"edges":[]}. ` +
  `Optional diagram title and background (${DIAGRAM_BACKGROUNDS.join(", ")}) are supported. Node labels may contain newlines. Node data supports optional kind (${DIAGRAM_NODE_KINDS.join(", ")}), color (${DIAGRAM_COLORS.join(", ")}), align (${DIAGRAM_TEXT_ALIGNS.join(", ")}) and fontSize (${DIAGRAM_FONT_SIZES.join(", ")}). ` +
  `Each edge has id, source, target and optional label, type (${DIAGRAM_EDGE_TYPES.join(", ")}), style (${DIAGRAM_EDGE_STYLES.join(", ")}), arrow (${DIAGRAM_ARROWS.join(", ")}), color (${DIAGRAM_COLORS.join(", ")}) and animated boolean. Use unique IDs (letters, numbers, underscore or hyphen, max 100 characters) and existing node IDs for endpoints. ` +
  `Limits: ${MAX_DIAGRAMS} diagrams per document, ${MAX_DIAGRAM_NODES} nodes and ${MAX_DIAGRAM_EDGES} edges per diagram, ${MAX_DIAGRAM_LABEL} characters per label, coordinates within ±${MAX_DIAGRAM_COORDINATE}.`;

/** Arrange nodes into simple layers following edge direction. Cyclic nodes are placed last. */
export function layoutDiagram(diagram: Diagram, direction: "vertical" | "horizontal" = "vertical"): Diagram {
  const order = new Map(diagram.nodes.map((node, index) => [node.id, index]));
  const outgoing = new Map(diagram.nodes.map(node => [node.id, [] as string[]]));
  const incoming = new Map(diagram.nodes.map(node => [node.id, 0]));
  for (const edge of diagram.edges) {
    if (edge.source === edge.target) continue;
    outgoing.get(edge.source)?.push(edge.target);
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
  }
  const layers = new Map(diagram.nodes.map(node => [node.id, 0]));
  const queue = diagram.nodes.filter(node => incoming.get(node.id) === 0).map(node => node.id)
    .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  const processed = new Set<string>();
  while (queue.length) {
    const current = queue.shift()!;
    if (processed.has(current)) continue;
    processed.add(current);
    for (const target of outgoing.get(current) ?? []) {
      layers.set(target, Math.max(layers.get(target) ?? 0, (layers.get(current) ?? 0) + 1));
      incoming.set(target, (incoming.get(target) ?? 1) - 1);
      if (incoming.get(target) === 0) queue.push(target);
    }
  }
  const lastLayer = Math.max(0, ...layers.values());
  for (const node of diagram.nodes) if (!processed.has(node.id)) layers.set(node.id, lastLayer + 1);
  const groups = new Map<number, typeof diagram.nodes>();
  for (const node of diagram.nodes) {
    const layer = layers.get(node.id) ?? 0;
    groups.set(layer, [...(groups.get(layer) ?? []), node]);
  }
  const positions = new Map<string, { x: number; y: number }>();
  const layersSorted = [...groups.keys()].sort((a, b) => a - b);
  layersSorted.forEach((layer, layerIndex) => {
    const nodes = [...(groups.get(layer) ?? [])].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    nodes.forEach((node, index) => {
      const cross = index - (nodes.length - 1) / 2;
      positions.set(node.id, direction === "vertical"
        ? { x: Math.round(cross * 220), y: Math.round(layerIndex * 160) }
        : { x: Math.round(layerIndex * 260), y: Math.round(cross * 140) });
    });
  });
  return { ...diagram, nodes: diagram.nodes.map(node => ({ ...node, position: positions.get(node.id) ?? node.position })) };
}
