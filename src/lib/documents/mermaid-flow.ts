import type { Element } from "hast";
import { z } from "zod";
import {
  DIAGRAM_ARROWS, DIAGRAM_COLORS, DIAGRAM_EDGE_STYLES, DIAGRAM_EDGE_TYPES, DIAGRAM_NODE_KINDS,
  MAX_DIAGRAM_COORDINATE, MAX_DIAGRAM_EDGES, MAX_DIAGRAM_LABEL, MAX_DIAGRAM_NODES,
  layoutDiagram, type Diagram, type DiagramArrow, type DiagramColor, type DiagramEdgeStyle, type DiagramEdgeType,
  type DiagramNodeKind,
} from "./diagrams";

export const MERMAID_FLOW_LANGUAGE = "tms-mermaid";
export const RAW_MERMAID_LANGUAGE = "mermaid";
export const MAX_MERMAID_SOURCE = 50_000;

const idSchema = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/);
const coordinate = z.number().min(-MAX_DIAGRAM_COORDINATE).max(MAX_DIAGRAM_COORDINATE);
const label = z.string().max(MAX_DIAGRAM_LABEL);

export const mermaidFlowSchema = z.strictObject({
  version: z.literal(1),
  source: z.string().max(MAX_MERMAID_SOURCE),
  nodes: z.array(z.strictObject({
    id: idSchema,
    position: z.strictObject({ x: coordinate, y: coordinate }),
    data: z.strictObject({
      label,
      kind: z.enum(DIAGRAM_NODE_KINDS),
      color: z.enum(DIAGRAM_COLORS).optional(),
      locked: z.boolean().optional(),
    }),
  })).max(MAX_DIAGRAM_NODES),
  edges: z.array(z.strictObject({
    id: idSchema, source: idSchema, target: idSchema, label: label.optional(),
    type: z.enum(DIAGRAM_EDGE_TYPES).optional(), style: z.enum(DIAGRAM_EDGE_STYLES).optional(),
    arrow: z.enum(DIAGRAM_ARROWS).optional(), color: z.enum(DIAGRAM_COLORS).optional(),
    animated: z.boolean().optional(),
  })).max(MAX_DIAGRAM_EDGES),
}).superRefine((state, ctx) => {
  const nodeIds = new Set(state.nodes.map(node => node.id));
  if (nodeIds.size !== state.nodes.length) ctx.addIssue({ code: "custom", path: ["nodes"], message: "Node IDs must be unique." });
  const edgeIds = new Set<string>();
  for (const [index, edge] of state.edges.entries()) {
    if (edgeIds.has(edge.id)) ctx.addIssue({ code: "custom", path: ["edges", index, "id"], message: "Edge IDs must be unique." });
    edgeIds.add(edge.id);
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      ctx.addIssue({ code: "custom", path: ["edges", index], message: "Both edge endpoints must reference existing nodes." });
    }
  }
});

export type MermaidFlow = z.infer<typeof mermaidFlowSchema>;
export type MermaidFlowNode = MermaidFlow["nodes"][number];
export type MermaidFlowEdge = MermaidFlow["edges"][number];

const SHAPE_DELIMITERS: { open: string; close: string; kind: DiagramNodeKind }[] = [
  { open: "(((", close: ")))", kind: "circle" },
  { open: "((", close: "))", kind: "circle" },
  { open: "([", close: "])", kind: "start" },
  { open: "[[", close: "]]", kind: "subroutine" },
  { open: "[(", close: ")]", kind: "database" },
  { open: "{{", close: "}}", kind: "hexagon" },
  { open: "[/", close: "/]", kind: "data" },
  { open: "[\\", close: "\\]", kind: "data" },
  { open: "[", close: "]", kind: "process" },
  { open: "(", close: ")", kind: "process" },
  { open: "{", close: "}", kind: "decision" },
  { open: ">", close: "]", kind: "data" },
];

const FILL_TO_COLOR: Record<string, DiagramColor> = {
  "#dbeafe": "blue", "#eff6ff": "blue", "#60a5fa": "blue", "blue": "blue", "lightblue": "blue",
  "#dcfce7": "green", "#f0fdf4": "green", "#4ade80": "green", "green": "green", "lightgreen": "green",
  "#fef3c7": "amber", "#fffbeb": "amber", "#fbbf24": "amber", "yellow": "amber", "amber": "amber", "orange": "orange",
  "#fee2e2": "red", "#fef2f2": "red", "#f87171": "red", "red": "red", "pink": "pink", "#fce7f3": "pink",
  "#ede9fe": "purple", "#f5f3ff": "purple", "#a78bfa": "purple", "purple": "purple", "violet": "purple",
  "#ccfbf1": "teal", "#f0fdfa": "teal", "#2dd4bf": "teal", "teal": "teal", "cyan": "teal",
  "#ffedd5": "orange", "#fb923c": "orange",
  "#f1f5f9": "slate", "#f8fafc": "slate", "white": "slate", "lightgrey": "slate",
  "#f3f4f6": "gray", "#4b5563": "gray", "gray": "gray", "grey": "gray",
};

export function codeBlockFromPre(element: Element, language: string): string | undefined {
  const code = element.children[0];
  if (element.tagName !== "pre" || code?.type !== "element" || code.tagName !== "code") return;
  const classes = code.properties.className;
  if (!Array.isArray(classes) || !classes.includes(`language-${language}`)) return;
  return code.children.map(child => child.type === "text" ? child.value : "").join("");
}

export const MERMAID_FLOW_FORMAT_DESCRIPTION =
  `Editable Mermaid flowcharts use a fenced ${MERMAID_FLOW_LANGUAGE} block containing JSON {"version":1,"source":"flowchart TD\\n  A[Start] --> B[Done]","nodes":[...],"edges":[...]}. ` +
  `The source is Mermaid flowchart/graph text (${RAW_MERMAID_LANGUAGE} code blocks are also rendered read-only). The editor converts source into React Flow nodes/edges; node data includes label, kind (${DIAGRAM_NODE_KINDS.join(", ")}) and optional color/locked. ` +
  `Edges include id, source, target and optional label, type (${DIAGRAM_EDGE_TYPES.join(", ")}), style (${DIAGRAM_EDGE_STYLES.join(", ")}), arrow (${DIAGRAM_ARROWS.join(", ")}) and color. ` +
  `Limits: ${MAX_DIAGRAM_NODES} nodes, ${MAX_DIAGRAM_EDGES} edges, ${MAX_MERMAID_SOURCE} source characters and ${MAX_DIAGRAM_LABEL}-character labels.`;

export function parseMermaidFlowDocument(code: string): { state: MermaidFlow; error?: never } | { state?: never; error: string } {
  let value: unknown;
  try { value = JSON.parse(code); }
  catch { return { error: "Expected valid Mermaid editor JSON." }; }
  const parsed = mermaidFlowSchema.safeParse(value);
  if (parsed.success) return { state: parsed.data };
  const issue = parsed.error.issues[0]!;
  return { error: `${issue.path.join(".") || "Diagram"}: ${issue.message}` };
}

export function decodeMermaidLabel(raw: string): string {
  let value = raw.trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
  value = value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/#(\w+);/g, (match, name: string) => ({ quot: '"', amp: "&", lt: "<", gt: ">", apos: "'", nbsp: " " } as Record<string, string>)[name] ?? match)
    .replace(/&(#\d+|quot|amp|lt|gt|apos|nbsp);/g, (match, name: string) => {
      const named: Record<string, string> = { quot: '"', amp: "&", lt: "<", gt: ">", apos: "'", nbsp: " " };
      if (name.startsWith("#")) {
        const code = Number(name.slice(1));
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return named[name] ?? match;
    })
    .replace(/\\n/g, "\n");
  return value.trim().slice(0, MAX_DIAGRAM_LABEL);
}

function findClosing(text: string, from: number, close: string): number {
  let quote: string | null = null;
  for (let index = from; index < text.length; index++) {
    const char = text[index]!;
    if (quote) {
      if (char === quote && text[index - 1] !== "\\") quote = null;
      continue;
    }
    if (char === '"' || char === "'") { quote = char; continue; }
    if (text.startsWith(close, index)) return index;
  }
  return -1;
}

function splitStatements(source: string): string[] {
  const combined: string[] = [];
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("%%")) continue;
    if (/^(?:flowchart|graph)\b/i.test(line)) { combined.push(line); continue; }
    const previous = combined.at(-1);
    if (previous && countBrackets(previous) > 0 && !/^(?:flowchart|graph)\b/i.test(previous)) {
      combined[combined.length - 1] = `${previous} ${line}`;
    } else combined.push(line);
  }
  return combined;
}

function countBrackets(text: string): number {
  let quote: string | null = null;
  let balance = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quote) { if (char === quote && text[index - 1] !== "\\") quote = null; continue; }
    if (char === '"' || char === "'") { quote = char; continue; }
    if ("[({".includes(char)) balance++;
    else if ("])}".includes(char)) balance--;
  }
  return balance;
}

function splitLineStatements(line: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: string | null = null;
  let balance = 0;
  for (let index = 0; index < line.length; index++) {
    const char = line[index]!;
    if (quote) { current += char; if (char === quote && line[index - 1] !== "\\") quote = null; continue; }
    if (char === '"' || char === "'") { quote = char; current += char; continue; }
    if ("[({".includes(char)) balance++;
    else if ("])}".includes(char)) balance--;
    if (char === ";" && balance === 0) { if (current.trim()) parts.push(current.trim()); current = ""; continue; }
    current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

type RawNode = { id: string; rawId: string; label: string; kind: DiagramNodeKind; explicit: boolean; color?: DiagramColor };
type RawEdge = { source: string; target: string; label?: string; type: DiagramEdgeType; style: DiagramEdgeStyle; arrow: DiagramArrow };

function parseNodeRef(text: string, start: number): { rawId: string; label?: string; kind?: DiagramNodeKind; next: number } | null {
  let pos = start;
  while (pos < text.length && /\s/.test(text[pos]!)) pos++;
  const idMatch = /^[A-Za-z0-9_][A-Za-z0-9_.-]*/.exec(text.slice(pos));
  if (!idMatch) return null;
  const rawId = idMatch[0];
  pos += rawId.length;
  const shape = SHAPE_DELIMITERS.find(entry => text.startsWith(entry.open, pos));
  if (!shape) return { rawId, next: pos };
  const contentStart = pos + shape.open.length;
  const close = findClosing(text, contentStart, shape.close);
  if (close < 0) return null;
  return { rawId, label: decodeMermaidLabel(text.slice(contentStart, close)), kind: shape.kind, next: close + shape.close.length };
}

function parseLink(text: string, start: number): {
  label?: string; type: DiagramEdgeType; style: DiagramEdgeStyle; arrow: DiagramArrow; next: number;
} | null {
  let pos = start;
  while (pos < text.length && /\s/.test(text[pos]!)) pos++;
  const rest = text.slice(pos);
  if (!rest) return null;
  let startArrow = false, base = "", endToken = "", labelText: string | undefined, length = 0;
  const inline = /^(<?)(--|==|-\.)\s+(.+?)\s+(--|==|-\.|\.)-*([>xo]?)\s*/.exec(rest);
  if (inline) {
    startArrow = inline[1] === "<"; base = inline[2]!; labelText = inline[3]; endToken = inline[5] ?? ""; length = inline[0].length;
  } else {
    const standard = /^(<?)(--|==|-\.)-*([>xo]?)(?:\|([^|]*)\|)?\s*/.exec(rest);
    if (!standard) return null;
    startArrow = standard[1] === "<"; base = standard[2]!; endToken = standard[3] ?? ""; labelText = standard[4]; length = standard[0].length;
  }
  if (!startArrow && !endToken && labelText === undefined && !/^(?:--|==|-\.)/.test(base)) return null;
  const style: DiagramEdgeStyle = base === "-." ? "dashed" : "solid";
  const arrow: DiagramArrow = startArrow && endToken ? "both" : startArrow ? "start" : endToken ? "end" : "none";
  return {
    label: labelText !== undefined ? decodeMermaidLabel(labelText) : undefined,
    type: "smoothstep", style, arrow, next: pos + length,
  };
}

function safeNodeId(rawId: string, idMap: Map<string, string>, used: Set<string>): string {
  const existing = idMap.get(rawId);
  if (existing) return existing;
  const base = rawId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80) || "node";
  let candidate = base;
  let index = 2;
  while (used.has(candidate)) candidate = `${base}_${index++}`;
  used.add(candidate);
  idMap.set(rawId, candidate);
  return candidate;
}

export function parseMermaidFlow(source: string): { nodes: MermaidFlowNode[]; edges: MermaidFlowEdge[]; direction: string } | { error: string } {
  const statements = splitStatements(source);
  if (!statements.length) return { nodes: [], edges: [], direction: "TB" };
  const headerIndex = statements.findIndex(line => /^(flowchart|graph)\b/i.test(line));
  if (headerIndex < 0) return { error: "Expected a Mermaid flowchart header (flowchart TD or graph LR)." };
  const header = /^(?:flowchart|graph)\s*(?:(TB|TD|BT|RL|LR))?\b/i.exec(statements[headerIndex]!);
  let direction = (header?.[1] ?? "TB").toUpperCase();
  if (direction === "TD") direction = "TB";
  const idMap = new Map<string, string>();
  const usedIds = new Set<string>();
  const nodeMap = new Map<string, RawNode>();
  const edgeList: RawEdge[] = [];
  const statementsAfter = statements.flatMap((line, index) => index === headerIndex ? [] : splitLineStatements(line));

  function ensureNode(ref: { rawId: string; label?: string; kind?: DiagramNodeKind }): RawNode {
    const id = safeNodeId(ref.rawId, idMap, usedIds);
    let node = nodeMap.get(id);
    const explicit = ref.label !== undefined || ref.kind !== undefined;
    if (!node) {
      node = { id, rawId: ref.rawId, label: ref.label ?? ref.rawId, kind: ref.kind ?? "process", explicit };
      nodeMap.set(id, node);
    } else if (explicit) {
      if (ref.label !== undefined) node.label = ref.label;
      if (ref.kind !== undefined) node.kind = ref.kind;
      node.explicit = node.explicit || explicit;
    }
    return node;
  }

  for (const statement of statementsAfter) {
    const line = statement.trim();
    if (!line) continue;
    if (/^(?:subgraph|end|direction|classDef|class|linkStyle|click|accTitle|accDescr)\b/i.test(line)) continue;
    const styleMatch = /^style\s+([A-Za-z0-9_.-]+)\s+(.+)$/i.exec(line);
    if (styleMatch) {
      const node = [...nodeMap.values()].find(entry => entry.rawId === styleMatch[1]);
      const fill = /fill\s*:\s*([^,\s]+)/i.exec(styleMatch[2] ?? "");
      const color = fill ? FILL_TO_COLOR[fill[1]!.toLowerCase()] : undefined;
      if (node && color) node.color = color;
      continue;
    }
    let pos = 0;
    const first = parseNodeRef(line, pos);
    if (!first) return { error: `Unsupported Mermaid syntax: ${line}` };
    ensureNode(first);
    pos = first.next;
    let sources: string[] = [safeNodeId(first.rawId, idMap, usedIds)];
    let guard = 0;
    while (pos < line.length && guard++ < MAX_DIAGRAM_NODES * 2) {
      while (pos < line.length && /\s/.test(line[pos]!)) pos++;
      if (pos >= line.length) break;
      if (line[pos] === "&") {
        pos++;
        const extra = parseNodeRef(line, pos);
        if (!extra) return { error: `Unsupported Mermaid node list in: ${line}` };
        ensureNode(extra); pos = extra.next;
        sources.push(safeNodeId(extra.rawId, idMap, usedIds));
        continue;
      }
      const link = parseLink(line, pos);
      if (!link) return { error: `Unsupported Mermaid syntax: ${line}` };
      pos = link.next;
      const target = parseNodeRef(line, pos);
      if (!target) return { error: `Unsupported Mermaid edge in: ${line}` };
      ensureNode(target); pos = target.next;
      const targets = [safeNodeId(target.rawId, idMap, usedIds)];
      for (;;) {
        let next = pos;
        while (next < line.length && /\s/.test(line[next]!)) next++;
        if (line[next] !== "&") break;
        const extra = parseNodeRef(line, next + 1);
        if (!extra) return { error: `Unsupported Mermaid node list in: ${line}` };
        ensureNode(extra); pos = extra.next;
        targets.push(safeNodeId(extra.rawId, idMap, usedIds));
      }
      for (const sourceId of sources) for (const targetId of targets) {
        edgeList.push({ source: sourceId, target: targetId, label: link.label, type: link.type, style: link.style, arrow: link.arrow });
      }
      sources = targets;
    }
  }

  if (nodeMap.size > MAX_DIAGRAM_NODES) return { error: `Mermaid diagram supports up to ${MAX_DIAGRAM_NODES} nodes.` };
  if (edgeList.length > MAX_DIAGRAM_EDGES) return { error: `Mermaid diagram supports up to ${MAX_DIAGRAM_EDGES} connections.` };

  const rawNodes = [...nodeMap.values()];
  const diagramNodes: Diagram["nodes"] = rawNodes.map(node => ({
    id: node.id, position: { x: 0, y: 0 },
    data: { label: node.label, kind: node.kind, ...(node.color ? { color: node.color } : {}) },
  }));
  const diagramEdges: Diagram["edges"] = edgeList.map((edge, index) => ({
    id: `e${index + 1}`, source: edge.source, target: edge.target,
    ...(edge.label ? { label: edge.label } : {}), type: edge.type, style: edge.style, arrow: edge.arrow,
  }));
  const laidOut = layoutDiagram({ version: 1, nodes: diagramNodes, edges: diagramEdges }, direction === "LR" || direction === "RL" ? "horizontal" : "vertical");
  const positions = new Map(laidOut.nodes.map(node => [node.id, node.position]));
  const positionedNodes: MermaidFlowNode[] = rawNodes.map(node => {
    const position = positions.get(node.id) ?? { x: 0, y: 0 };
    const adjusted = {
      x: direction === "RL" ? -position.x : position.x,
      y: direction === "BT" ? -position.y : position.y,
    };
    return {
      id: node.id, position: adjusted,
      data: { label: node.label, kind: node.kind, ...(node.color ? { color: node.color } : {}) },
    };
  });
  const edges: MermaidFlowEdge[] = diagramEdges.map((edge, index) => ({
    id: edge.id, source: edge.source, target: edge.target,
    ...(edge.label ? { label: edge.label } : {}), type: edge.type, style: edge.style, arrow: edge.arrow,
    ...(edgeList[index]?.label === undefined ? {} : {}),
  }));
  return { nodes: positionedNodes, edges, direction };
}

export function sourceToMermaidFlow(source: string, previous?: MermaidFlow): { state: MermaidFlow; error?: never } | { state?: never; error: string } {
  const parsed = parseMermaidFlow(source);
  if ("error" in parsed) return { error: parsed.error };
  const previousNodes = new Map(previous?.nodes.map(node => [node.id, node]));
  const nodes: MermaidFlowNode[] = parsed.nodes.map(node => {
    const prior = previousNodes.get(node.id);
    return {
      ...node,
      position: prior?.position ?? node.position,
      data: {
        ...node.data,
        ...(node.data.color ? {} : prior?.data.color ? { color: prior.data.color } : {}),
        ...(prior?.data.locked ? { locked: true } : {}),
      },
    };
  });
  return { state: { version: 1, source, nodes, edges: parsed.edges } };
}

export function mermaidFlowError(code: string): string | null {
  const parsed = parseMermaidFlowDocument(code);
  return parsed.error ?? null;
}

export function alignMermaidNodes(nodes: MermaidFlowNode[], selectedIds: Iterable<string>, mode: "left" | "center" | "right" | "top" | "middle" | "bottom"): MermaidFlowNode[] {
  const ids = new Set(selectedIds);
  const selected = nodes.filter(node => ids.has(node.id));
  if (selected.length < 2) return nodes;
  const xs = selected.map(node => node.position.x), ys = selected.map(node => node.position.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const targetX = mode === "left" ? minX : mode === "right" ? maxX : Math.round((minX + maxX) / 2);
  const targetY = mode === "top" ? minY : mode === "bottom" ? maxY : Math.round((minY + maxY) / 2);
  return nodes.map(node => !ids.has(node.id) ? node : ({
    ...node,
    position: {
      x: mode === "left" || mode === "center" || mode === "right" ? targetX : node.position.x,
      y: mode === "top" || mode === "middle" || mode === "bottom" ? targetY : node.position.y,
    },
  }));
}

export function distributeMermaidNodes(nodes: MermaidFlowNode[], selectedIds: Iterable<string>, axis: "horizontal" | "vertical"): MermaidFlowNode[] {
  const ids = new Set(selectedIds);
  const selected = nodes.filter(node => ids.has(node.id));
  if (selected.length < 3) return nodes;
  const sorted = [...selected].sort((a, b) => axis === "horizontal" ? a.position.x - b.position.x : a.position.y - b.position.y);
  const start = axis === "horizontal" ? sorted[0]!.position.x : sorted[0]!.position.y;
  const end = axis === "horizontal" ? sorted.at(-1)!.position.x : sorted.at(-1)!.position.y;
  const step = (end - start) / (sorted.length - 1);
  const nextPositions = new Map(sorted.map((node, index) => [node.id, Math.round(start + step * index)]));
  return nodes.map(node => !nextPositions.has(node.id) ? node : ({
    ...node,
    position: axis === "horizontal" ? { ...node.position, x: nextPositions.get(node.id)! } : { ...node.position, y: nextPositions.get(node.id)! },
  }));
}
