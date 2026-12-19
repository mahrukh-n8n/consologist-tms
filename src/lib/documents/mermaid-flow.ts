import type { Element } from "hast";
import { z } from "zod";
import {
  DIAGRAM_ARROWS, DIAGRAM_COLORS, DIAGRAM_EDGE_STYLES, DIAGRAM_EDGE_TYPES, DIAGRAM_FONT_SIZES, DIAGRAM_NODE_KINDS,
  DIAGRAM_TEXT_ALIGNS, MAX_DIAGRAM_COORDINATE, MAX_DIAGRAM_EDGES, MAX_DIAGRAM_LABEL, MAX_DIAGRAM_NODES,
  layoutDiagram, type Diagram, type DiagramArrow, type DiagramColor, type DiagramEdgeStyle, type DiagramEdgeType,
  type DiagramNodeKind,
} from "./diagrams";

export const MERMAID_FLOW_LANGUAGE = "tms-mermaid";
export const RAW_MERMAID_LANGUAGE = "mermaid";
export const MAX_MERMAID_SOURCE = 50_000;
export const MERMAID_THEMES = ["default", "neutral", "forest", "dark", "redux"] as const;
export const MERMAID_DIRECTIONS = ["TB", "LR", "BT", "RL"] as const;
export type MermaidTheme = (typeof MERMAID_THEMES)[number];
export type MermaidDirection = (typeof MERMAID_DIRECTIONS)[number];

const idSchema = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/);
const coordinate = z.number().min(-MAX_DIAGRAM_COORDINATE).max(MAX_DIAGRAM_COORDINATE);
const label = z.string().max(MAX_DIAGRAM_LABEL);
const customColor = z.string().min(2).max(32).regex(/^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20})$/);

const groupSchema = z.strictObject({
  id: idSchema,
  label,
  direction: z.enum(MERMAID_DIRECTIONS).optional(),
  fill: customColor.optional(),
  stroke: customColor.optional(),
  textColor: customColor.optional(),
  parentId: idSchema.optional(),
  nodeIds: z.array(idSchema).max(MAX_DIAGRAM_NODES),
  position: z.strictObject({ x: coordinate, y: coordinate }),
  width: z.number().min(0).max(MAX_DIAGRAM_COORDINATE),
  height: z.number().min(0).max(MAX_DIAGRAM_COORDINATE),
});

export const mermaidFlowSchema = z.strictObject({
  version: z.literal(1),
  source: z.string().max(MAX_MERMAID_SOURCE),
  theme: z.enum(MERMAID_THEMES).optional(),
  groups: z.array(groupSchema).max(MAX_DIAGRAM_NODES).optional(),
  nodes: z.array(z.strictObject({
    id: idSchema,
    position: z.strictObject({ x: coordinate, y: coordinate }),
    data: z.strictObject({
      label,
      kind: z.enum(DIAGRAM_NODE_KINDS),
      color: z.enum(DIAGRAM_COLORS).optional(),
      fill: customColor.optional(),
      stroke: customColor.optional(),
      textColor: customColor.optional(),
      align: z.enum(DIAGRAM_TEXT_ALIGNS).optional(),
      fontSize: z.enum(DIAGRAM_FONT_SIZES).optional(),
      locked: z.boolean().optional(),
    }),
  })).max(MAX_DIAGRAM_NODES),
  edges: z.array(z.strictObject({
    id: idSchema, source: idSchema, target: idSchema, label: label.optional(),
    type: z.enum(DIAGRAM_EDGE_TYPES).optional(), style: z.enum(DIAGRAM_EDGE_STYLES).optional(),
    arrow: z.enum(DIAGRAM_ARROWS).optional(), color: z.enum(DIAGRAM_COLORS).optional(),
    stroke: customColor.optional(), animated: z.boolean().optional(),
  })).max(MAX_DIAGRAM_EDGES),
}).superRefine((state, ctx) => {
  const nodeIds = new Set(state.nodes.map(node => node.id));
  if (nodeIds.size !== state.nodes.length) ctx.addIssue({ code: "custom", path: ["nodes"], message: "Node IDs must be unique." });
  const groupIds = new Set((state.groups ?? []).map(group => group.id));
  if (groupIds.size !== (state.groups ?? []).length) ctx.addIssue({ code: "custom", path: ["groups"], message: "Group IDs must be unique." });
  const groupsById = new Map((state.groups ?? []).map(group => [group.id, group]));
  for (const [index, group] of (state.groups ?? []).entries()) {
    if (nodeIds.has(group.id)) ctx.addIssue({ code: "custom", path: ["groups", index, "id"], message: "Group IDs must not collide with node IDs." });
    if (group.parentId && !groupIds.has(group.parentId)) ctx.addIssue({ code: "custom", path: ["groups", index, "parentId"], message: "Parent group must exist." });
    const ancestors = new Set([group.id]);
    for (let parentId = group.parentId; parentId; parentId = groupsById.get(parentId)?.parentId) {
      if (ancestors.has(parentId)) { ctx.addIssue({ code: "custom", path: ["groups", index, "parentId"], message: "Group hierarchy must not contain cycles." }); break; }
      ancestors.add(parentId);
    }
    for (const nodeId of group.nodeIds) {
      if (!nodeIds.has(nodeId)) ctx.addIssue({ code: "custom", path: ["groups", index, "nodeIds"], message: "Group members must reference existing nodes." });
    }
  }
  const edgeIds = new Set<string>();
  for (const [index, edge] of state.edges.entries()) {
    if (edgeIds.has(edge.id)) ctx.addIssue({ code: "custom", path: ["edges", index, "id"], message: "Edge IDs must be unique." });
    edgeIds.add(edge.id);
    if ((!nodeIds.has(edge.source) && !groupIds.has(edge.source)) || (!nodeIds.has(edge.target) && !groupIds.has(edge.target))) {
      ctx.addIssue({ code: "custom", path: ["edges", index], message: "Both edge endpoints must reference existing nodes or groups." });
    }
  }
});

export type MermaidFlow = z.infer<typeof mermaidFlowSchema>;
export type MermaidFlowNode = MermaidFlow["nodes"][number];
export type MermaidFlowEdge = MermaidFlow["edges"][number];
export type MermaidFlowGroup = NonNullable<MermaidFlow["groups"]>[number];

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

const SHAPE_NAME_TO_KIND: Record<string, DiagramNodeKind> = {
  rect: "process", rectangle: "process", rounded: "process", round: "process", square: "process", "process": "process",
  stadium: "start", pill: "start", terminal: "start", "start": "start", "end": "end",
  diamond: "decision", question: "decision", decision: "decision",
  circle: "circle", circ: "circle", doublecircle: "circle",
  hex: "hexagon", hexagon: "hexagon",
  lean_r: "data", "lean-r": "data", lean_l: "data", "lean-l": "data", parallelogram: "data", trapezoid: "data", data: "data",
  subroutine: "subroutine", framed: "subroutine", subproc: "subroutine", subroutine_shape: "subroutine",
  cylinder: "database", database: "database", db: "database",
  note: "note", sticky: "note",
  text: "text", plain: "text", "text-block": "text",
};

const FILL_TO_COLOR: Record<string, DiagramColor> = {
  "#dbeafe": "blue", "#eff6ff": "blue", "#60a5fa": "blue", "blue": "blue", "lightblue": "blue",
  "#dcfce7": "green", "#f0fdf4": "green", "#4ade80": "green", "green": "green", "lightgreen": "green",
  "#fef3c7": "amber", "#fffbeb": "amber", "#fbbf24": "amber", "yellow": "amber", "amber": "amber",
  "#fee2e2": "red", "#fef2f2": "red", "#f87171": "red", "red": "red", "pink": "pink", "#fce7f3": "pink",
  "#ede9fe": "purple", "#f5f3ff": "purple", "#a78bfa": "purple", "purple": "purple", "violet": "purple",
  "#ccfbf1": "teal", "#2dd4bf": "teal", "teal": "teal", "cyan": "teal",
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
  `The source is Mermaid flowchart/graph text (${RAW_MERMAID_LANGUAGE} code blocks are also rendered read-only). Optional theme selects default/neutral/forest/dark/redux styling. The editor converts source into React Flow nodes/edges; node data includes label, kind (${DIAGRAM_NODE_KINDS.join(", ")}), optional color/fill/stroke/textColor, align, fontSize and locked. ` +
  `Edges include id, source, target and optional label, type (${DIAGRAM_EDGE_TYPES.join(", ")}), style (${DIAGRAM_EDGE_STYLES.join(", ")}), arrow (${DIAGRAM_ARROWS.join(", ")}) and color. ` +
  `Limits: ${MAX_DIAGRAM_NODES} nodes, ${MAX_DIAGRAM_EDGES} edges, ${MAX_MERMAID_SOURCE} source characters and ${MAX_DIAGRAM_LABEL}-character labels.`;

function normalizeLegacyEdgeTypes(state: MermaidFlow): MermaidFlow {
  if (!state.edges.length || !state.edges.every(edge => edge.type === "smoothstep" || edge.type === "default")) return state;
  return { ...state, edges: state.edges.map(edge => ({ ...edge, type: "step" })) };
}

export function parseMermaidFlowDocument(code: string): { state: MermaidFlow; error?: never } | { state?: never; error: string } {
  let value: unknown;
  try { value = JSON.parse(code); }
  catch { return { error: "Expected valid Mermaid editor JSON." }; }
  const parsed = mermaidFlowSchema.safeParse(value);
  if (parsed.success) {
    const state = parsed.data;
    if (!state.groups?.length && /^\s*subgraph\b/mi.test(state.source)) {
      const upgraded = sourceToMermaidFlow(state.source, state);
      if (upgraded.state) return { state: normalizeLegacyEdgeTypes(upgraded.state) };
    }
    return { state: normalizeLegacyEdgeTypes(state) };
  }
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

function stripFrontmatter(source: string): string {
  const lines = source.split(/\r?\n/);
  let index = 0;
  while (index < lines.length && (!lines[index]!.trim() || lines[index]!.trim().startsWith("%%"))) index++;
  if (index < lines.length && lines[index]!.trim() === "---") {
    const end = lines.findIndex((line, position) => position > index && line.trim() === "---");
    if (end >= 0) return lines.slice(end + 1).join("\n");
  }
  return lines.join("\n");
}

function splitStatements(source: string): string[] {
  const combined: string[] = [];
  for (const raw of stripFrontmatter(source).split(/\r?\n/)) {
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

type StyleData = { fill?: string; stroke?: string; textColor?: string };
type RawNode = { id: string; rawId: string; label: string; kind: DiagramNodeKind; explicit: boolean; color?: DiagramColor; classes: Set<string> } & StyleData;
type RawGroup = { id: string; rawId: string; label: string; direction?: MermaidDirection; parentId?: string; nodeIds: Set<string>; classes: Set<string> } & StyleData;
type RawEdge = { source: string; target: string; label?: string; type: DiagramEdgeType; style: DiagramEdgeStyle; arrow: DiagramArrow; stroke?: string };

function validCustomColor(value: string): string | undefined {
  const trimmed = value.trim();
  return /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20})$/.test(trimmed) ? trimmed : undefined;
}

function parseStyleDeclarations(text: string): StyleData {
  const style: StyleData = {};
  for (const part of text.split(/,(?![^(]*\))/)) {
    const match = /^\s*([a-zA-Z-]+)\s*:\s*(.+?)\s*$/.exec(part);
    if (!match) continue;
    const key = match[1]!.toLowerCase();
    const value = validCustomColor(match[2]!);
    if (!value) continue;
    if (key === "fill") style.fill = value;
    else if (key === "stroke") style.stroke = value;
    else if (key === "color") style.textColor = value;
  }
  return style;
}

function parseBraceMeta(content: string): { label?: string; kind?: DiagramNodeKind } {
  const meta: { label?: string; kind?: DiagramNodeKind } = {};
  const pattern = /([a-zA-Z_-]+)\s*:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^,}]+)/g;
  for (const match of content.matchAll(pattern)) {
    const key = match[1]!.toLowerCase();
    const raw = match[2]!.trim();
    if (key === "shape") {
      const kind = SHAPE_NAME_TO_KIND[raw.toLowerCase()];
      if (kind) meta.kind = kind;
    } else if (key === "label") {
      meta.label = decodeMermaidLabel(raw);
    }
  }
  return meta;
}

function parseNodeRef(text: string, start: number): { rawId: string; label?: string; kind?: DiagramNodeKind; className?: string; next: number } | null {
  let pos = start;
  while (pos < text.length && /\s/.test(text[pos]!)) pos++;
  const idMatch = /^[A-Za-z0-9_][A-Za-z0-9_.-]*/.exec(text.slice(pos));
  if (!idMatch) return null;
  const rawId = idMatch[0];
  pos += rawId.length;
  let labelText: string | undefined, kind: DiagramNodeKind | undefined, className: string | undefined;
  if (text.startsWith("@{", pos)) {
    const close = findClosing(text, pos + 2, "}");
    if (close < 0) return null;
    const meta = parseBraceMeta(text.slice(pos + 2, close));
    labelText = meta.label; kind = meta.kind;
    pos = close + 1;
  } else {
    const shape = SHAPE_DELIMITERS.find(entry => text.startsWith(entry.open, pos));
    if (shape) {
      const contentStart = pos + shape.open.length;
      const close = findClosing(text, contentStart, shape.close);
      if (close < 0) return null;
      labelText = decodeMermaidLabel(text.slice(contentStart, close));
      kind = shape.kind;
      pos = close + shape.close.length;
    }
  }
  const classMatch = /^:::([A-Za-z0-9_-]+)/.exec(text.slice(pos));
  if (classMatch) { className = classMatch[1]; pos += classMatch[0].length; }
  return { rawId, label: labelText, kind, className, next: pos };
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
    type: "step", style, arrow, next: pos + length,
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

type LayoutSize = { width: number; height: number };
type ScopeLayout = {
  positions: Map<string, { x: number; y: number }>;
  sizes: Map<string, LayoutSize>;
  items: string[];
  size: LayoutSize;
};

const GROUP_PAD_X = 24;
const GROUP_HEADER_PAD = 24;
const GROUP_HEADER_LINE = 18;
const GROUP_PAD_BOTTOM = 24;

function groupHeaderHeight(group: { label: string }) {
  const lines = Math.max(1, decodeMermaidLabel(group.label).split("\n").length);
  return GROUP_HEADER_PAD + lines * GROUP_HEADER_LINE;
}

const NODE_MAX_WIDTH = 180;
const NODE_TEXT_WIDTH = 140;
const NODE_CHAR_WIDTH = 8.6;
const NODE_LINE_HEIGHT = 22.4;

function wrappedLineCount(lines: string[], maxChars: number) {
  return lines.reduce((total, line) => total + Math.max(1, Math.ceil(line.length / maxChars)), 0);
}

function estimateNodeSize(data: MermaidFlowNode["data"]): LayoutSize {
  const lines = decodeMermaidLabel(data.label).split("\n");
  const naturalWidth = Math.max(...lines.map(line => line.length), 1) * NODE_CHAR_WIDTH + 40;
  const wrappedLines = wrappedLineCount(lines, Math.floor(NODE_TEXT_WIDTH / NODE_CHAR_WIDTH));
  let width = Math.max(72, Math.min(NODE_MAX_WIDTH, naturalWidth));
  let height = Math.max(54, wrappedLines * NODE_LINE_HEIGHT + 31);
  if (data.kind === "decision") { width = Math.max(width, 210); height = Math.max(height, wrappedLines * NODE_LINE_HEIGHT + 52); }
  if (data.kind === "circle") { width = Math.max(120, Math.min(160, naturalWidth)); height = Math.max(height, 120); }
  if (data.kind === "hexagon") width = Math.max(width, 180);
  if (data.kind === "text") { width = Math.min(width, 260); height = Math.max(height, 36); }
  return { width, height };
}

function assignLayers(items: string[], edges: { source: string; target: string }[], order: Map<string, number>) {
  const outgoing = new Map(items.map(id => [id, [] as string[]]));
  const incoming = new Map(items.map(id => [id, 0]));
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    outgoing.get(edge.source)?.push(edge.target);
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
  }
  const layers = new Map(items.map(id => [id, 0]));
  const queue = items.filter(id => incoming.get(id) === 0).sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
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
  for (const id of items) if (!processed.has(id)) layers.set(id, lastLayer + 1);
  return layers;
}

/** Lay out nested Mermaid subgraphs, including edges that connect subgraph containers. */
function layoutFlowWithGroups(state: Pick<MermaidFlow, "nodes" | "edges" | "groups">, direction: MermaidDirection) {
  const groups = state.groups ?? [];
  const groupMap = new Map(groups.map(group => [group.id, group]));
  const nodeGroup = new Map<string, string>();
  for (const group of groups) for (const id of group.nodeIds) if (!nodeGroup.has(id)) nodeGroup.set(id, group.id);
  const scopeOf = (id: string) => groupMap.has(id) ? (groupMap.get(id)!.parentId ?? null) : (nodeGroup.get(id) ?? null);
  const layouts = new Map<string | null, ScopeLayout>();

  const build = (scope: string | null): ScopeLayout => {
    const cached = layouts.get(scope);
    if (cached) return cached;
    const group = scope ? groupMap.get(scope) : undefined;
    const scopeDirection = group?.direction ?? direction;
    const headerHeight = group ? groupHeaderHeight(group) : 0;
    const childGroups = groups.filter(item => (item.parentId ?? null) === scope);
    const childNodes = state.nodes.filter(node => (nodeGroup.get(node.id) ?? null) === scope);
    const items = [...childGroups.map(item => item.id), ...childNodes.map(node => node.id)];
    const order = new Map(items.map((id, index) => [id, index]));
    const sizes = new Map<string, LayoutSize>();
    for (const child of childGroups) sizes.set(child.id, build(child.id).size);
    for (const node of childNodes) sizes.set(node.id, estimateNodeSize(node.data));
    const itemSet = new Set(items);
    const edges = state.edges.filter(edge => itemSet.has(edge.source) && itemSet.has(edge.target)
      && scopeOf(edge.source) === scope && scopeOf(edge.target) === scope);
    const layers = assignLayers(items, edges, order);
    const layerGroups = new Map<number, string[]>();
    for (const id of items) {
      const layer = layers.get(id) ?? 0;
      layerGroups.set(layer, [...(layerGroups.get(layer) ?? []), id]);
    }
    const sortedLayers = [...layerGroups.keys()].sort((a, b) => a - b);
    const layerGap = scope === null ? 80 : 70;
    const crossGap = scope === null ? 60 : 50;
    const vertical = scopeDirection === "TB" || scopeDirection === "BT";
    const positions = new Map<string, { x: number; y: number }>();
    let contentWidth = 0;
    let contentHeight = 0;

    if (vertical) {
      const metrics = sortedLayers.map(layer => {
        const ids = [...(layerGroups.get(layer) ?? [])].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
        const width = ids.reduce((sum, id) => sum + sizes.get(id)!.width, 0) + crossGap * Math.max(0, ids.length - 1);
        const height = Math.max(0, ...ids.map(id => sizes.get(id)!.height));
        return { ids, width, height };
      });
      contentWidth = Math.max(0, ...metrics.map(metric => metric.width));
      let y = 0;
      for (const metric of metrics) {
        let x = (contentWidth - metric.width) / 2;
        for (const id of metric.ids) {
          positions.set(id, { x, y });
          x += sizes.get(id)!.width + crossGap;
        }
        y += metric.height + layerGap;
      }
      contentHeight = Math.max(0, y - layerGap);
    } else {
      const metrics = sortedLayers.map(layer => {
        const ids = [...(layerGroups.get(layer) ?? [])].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
        const width = Math.max(0, ...ids.map(id => sizes.get(id)!.width));
        const height = ids.reduce((sum, id) => sum + sizes.get(id)!.height, 0) + crossGap * Math.max(0, ids.length - 1);
        return { ids, width, height };
      });
      contentHeight = Math.max(0, ...metrics.map(metric => metric.height));
      let x = 0;
      for (const metric of metrics) {
        let y = (contentHeight - metric.height) / 2;
        for (const id of metric.ids) {
          positions.set(id, { x, y });
          y += sizes.get(id)!.height + crossGap;
        }
        x += metric.width + layerGap;
      }
      contentWidth = Math.max(0, x - layerGap);
    }

    if (scopeDirection === "BT") {
      for (const [id, position] of positions) position.y = contentHeight - position.y - sizes.get(id)!.height;
    } else if (scopeDirection === "RL") {
      for (const [id, position] of positions) position.x = contentWidth - position.x - sizes.get(id)!.width;
    }

    const size = scope === null
      ? { width: contentWidth, height: contentHeight }
      : { width: contentWidth + GROUP_PAD_X * 2, height: contentHeight + headerHeight + GROUP_PAD_BOTTOM };
    const layout = { positions, sizes, items, size };
    layouts.set(scope, layout);
    return layout;
  };

  build(null);
  const nodePositions = new Map<string, { x: number; y: number }>();
  const groupPositions = new Map<string, { x: number; y: number; width: number; height: number }>();
  const place = (scope: string | null, offsetX: number, offsetY: number) => {
    const layout = layouts.get(scope)!;
    for (const id of layout.items) {
      const position = layout.positions.get(id)!;
      const size = layout.sizes.get(id)!;
      if (groupMap.has(id)) {
        const absolute = { x: offsetX + position.x, y: offsetY + position.y };
        groupPositions.set(id, { ...absolute, width: size.width, height: size.height });
        place(id, absolute.x + GROUP_PAD_X, absolute.y + groupHeaderHeight(groupMap.get(id)!));
      } else {
        nodePositions.set(id, { x: offsetX + position.x, y: offsetY + position.y });
      }
    }
  };
  place(null, 0, 0);
  return { nodePositions, groupPositions };
}

function parseSubgraphHeader(line: string, generatedIndex: number): { rawId: string; label: string } | null {
  const rest = line.replace(/^subgraph\b\s*/i, "").trim();
  if (!rest) return null;
  const ref = parseNodeRef(rest, 0);
  if (!ref) return { rawId: `subgraph_${generatedIndex}`, label: decodeMermaidLabel(rest) };
  const after = rest.slice(ref.next).trim();
  if (ref.label !== undefined) return { rawId: ref.rawId, label: ref.label };
  if (!after) return { rawId: ref.rawId, label: decodeMermaidLabel(rest) };
  return { rawId: ref.rawId, label: decodeMermaidLabel(after) };
}

export function parseMermaidFlow(source: string): {
  nodes: MermaidFlowNode[]; edges: MermaidFlowEdge[]; groups: MermaidFlowGroup[]; direction: MermaidDirection;
} | { error: string } {
  const statements = splitStatements(source);
  if (!statements.length) return { nodes: [], edges: [], groups: [], direction: "TB" };
  const headerIndex = statements.findIndex(line => /^(flowchart|graph)\b/i.test(line));
  if (headerIndex < 0) return { error: "Expected a Mermaid flowchart header (flowchart TD or graph LR)." };
  const header = /^(?:flowchart|graph)\s*(?:(TB|TD|BT|RL|LR))?\b/i.exec(statements[headerIndex]!);
  const rawDirection = (header?.[1] ?? "TB").toUpperCase();
  const direction: MermaidDirection = rawDirection === "TD" ? "TB" : (MERMAID_DIRECTIONS as readonly string[]).includes(rawDirection)
    ? rawDirection as MermaidDirection : "TB";
  const idMap = new Map<string, string>();
  const usedIds = new Set<string>();
  const nodeMap = new Map<string, RawNode>();
  const groupMap = new Map<string, RawGroup>();
  const groupsInOrder: RawGroup[] = [];
  const edgeList: RawEdge[] = [];
  const directStyles = new Map<string, StyleData>();
  const classDefs = new Map<string, StyleData>();
  const classAssignments = new Map<string, string[]>();
  const statementsAfter = statements.flatMap((line, index) => index === headerIndex ? [] : splitLineStatements(line));

  for (const [statementIndex, statement] of statementsAfter.entries()) {
    const line = statement.trim();
    if (!/^subgraph\b/i.test(line)) continue;
    const parsedGroup = parseSubgraphHeader(line, statementIndex + 1);
    if (!parsedGroup || groupMap.has(parsedGroup.rawId)) continue;
    const id = safeNodeId(parsedGroup.rawId, idMap, usedIds);
    const group: RawGroup = { id, rawId: parsedGroup.rawId, label: parsedGroup.label, nodeIds: new Set(), classes: new Set() };
    groupMap.set(parsedGroup.rawId, group);
    groupsInOrder.push(group);
  }

  const groupStack: RawGroup[] = [];
  function ensureNode(ref: { rawId: string; label?: string; kind?: DiagramNodeKind; className?: string }): RawNode {
    const id = safeNodeId(ref.rawId, idMap, usedIds);
    let node = nodeMap.get(id);
    const explicit = ref.label !== undefined || ref.kind !== undefined;
    if (!node) {
      node = { id, rawId: ref.rawId, label: ref.label ?? ref.rawId, kind: ref.kind ?? "process", explicit, classes: new Set() };
      nodeMap.set(id, node);
    } else if (explicit) {
      if (ref.label !== undefined) node.label = ref.label;
      if (ref.kind !== undefined) node.kind = ref.kind;
      node.explicit = node.explicit || explicit;
    }
    if (ref.className) node.classes.add(ref.className);
    const currentGroup = groupStack.at(-1);
    if (currentGroup) currentGroup.nodeIds.add(id);
    return node;
  }
  function referenceId(ref: { rawId: string; label?: string; kind?: DiagramNodeKind; className?: string }): string {
    const group = groupMap.get(ref.rawId);
    if (group) return group.id;
    return ensureNode(ref).id;
  }

  for (const [statementIndex, statement] of statementsAfter.entries()) {
    const line = statement.trim();
    if (!line) continue;
    if (/^subgraph\b/i.test(line)) {
      const parsedGroup = parseSubgraphHeader(line, statementIndex + 1);
      const group = parsedGroup ? groupMap.get(parsedGroup.rawId) : undefined;
      if (group) { group.parentId = groupStack.at(-1)?.id; groupStack.push(group); }
      continue;
    }
    if (/^end\b/i.test(line)) { groupStack.pop(); continue; }
    const directionMatch = /^direction\s+(TB|TD|BT|RL|LR)\b/i.exec(line);
    if (directionMatch) {
      const value = directionMatch[1]!.toUpperCase();
      const nextDirection: MermaidDirection = value === "TD" ? "TB" : value as MermaidDirection;
      const currentGroup = groupStack.at(-1);
      if (currentGroup) currentGroup.direction = nextDirection;
      continue;
    }
    if (/^(?:linkStyle|click|accTitle|accDescr)\b/i.test(line)) continue;
    const classDefMatch = /^classDef\s+([A-Za-z0-9_-]+)\s+(.+)$/i.exec(line);
    if (classDefMatch) {
      classDefs.set(classDefMatch[1]!, parseStyleDeclarations(classDefMatch[2] ?? ""));
      continue;
    }
    const classMatch = /^class\s+([A-Za-z0-9_.,\s-]+)\s+([A-Za-z0-9_-]+)$/i.exec(line);
    if (classMatch) {
      const ids = (classMatch[1] ?? "").split(",").map(item => item.trim()).filter(Boolean);
      for (const rawId of ids) classAssignments.set(rawId, [...(classAssignments.get(rawId) ?? []), classMatch[2]!]);
      continue;
    }
    const styleMatch = /^style\s+([A-Za-z0-9_.-]+)\s+(.+)$/i.exec(line);
    if (styleMatch) {
      const current = directStyles.get(styleMatch[1]!) ?? {};
      directStyles.set(styleMatch[1]!, { ...current, ...parseStyleDeclarations(styleMatch[2] ?? "") });
      continue;
    }
    let pos = 0;
    const first = parseNodeRef(line, pos);
    if (!first) return { error: `Unsupported Mermaid syntax: ${line}` };
    const sources: string[] = [referenceId(first)];
    pos = first.next;
    let guard = 0;
    while (pos < line.length && guard++ < MAX_DIAGRAM_NODES * 2) {
      while (pos < line.length && /\s/.test(line[pos]!)) pos++;
      if (pos >= line.length) break;
      if (line[pos] === "&") {
        pos++;
        const extra = parseNodeRef(line, pos);
        if (!extra) return { error: `Unsupported Mermaid node list in: ${line}` };
        sources.push(referenceId(extra)); pos = extra.next;
        continue;
      }
      const link = parseLink(line, pos);
      if (!link) return { error: `Unsupported Mermaid syntax: ${line}` };
      pos = link.next;
      const target = parseNodeRef(line, pos);
      if (!target) return { error: `Unsupported Mermaid edge in: ${line}` };
      const targets = [referenceId(target)]; pos = target.next;
      for (;;) {
        let next = pos;
        while (next < line.length && /\s/.test(line[next]!)) next++;
        if (line[next] !== "&") break;
        const extra = parseNodeRef(line, next + 1);
        if (!extra) return { error: `Unsupported Mermaid node list in: ${line}` };
        targets.push(referenceId(extra)); pos = extra.next;
      }
      for (const sourceId of sources) for (const targetId of targets) {
        edgeList.push({ source: sourceId, target: targetId, label: link.label, type: link.type, style: link.style, arrow: link.arrow });
      }
      sources.splice(0, sources.length, ...targets);
    }
  }

  if (nodeMap.size > MAX_DIAGRAM_NODES) return { error: `Mermaid diagram supports up to ${MAX_DIAGRAM_NODES} nodes.` };
  if (edgeList.length > MAX_DIAGRAM_EDGES) return { error: `Mermaid diagram supports up to ${MAX_DIAGRAM_EDGES} connections.` };

  const rawNodes = [...nodeMap.values()];
  for (const rawId of classAssignments.keys()) {
    const group = groupMap.get(rawId);
    if (group) {
      for (const name of classAssignments.get(rawId) ?? []) group.classes.add(name);
      continue;
    }
    if (!idMap.has(rawId)) continue;
    const node = nodeMap.get(idMap.get(rawId)!);
    if (node) for (const name of classAssignments.get(rawId) ?? []) node.classes.add(name);
  }
  for (const node of rawNodes) {
    const merged: StyleData = {};
    for (const className of node.classes) Object.assign(merged, classDefs.get(className));
    Object.assign(merged, directStyles.get(node.rawId));
    if (merged.fill) {
      const palette = FILL_TO_COLOR[merged.fill.toLowerCase()];
      if (palette) node.color = palette;
      else node.fill = merged.fill;
    }
    if (merged.stroke) node.stroke = merged.stroke;
    if (merged.textColor) node.textColor = merged.textColor;
  }
  for (const group of groupsInOrder) {
    const merged: StyleData = {};
    for (const className of group.classes) Object.assign(merged, classDefs.get(className));
    Object.assign(merged, directStyles.get(group.rawId));
    if (merged.fill) group.fill = merged.fill;
    if (merged.stroke) group.stroke = merged.stroke;
    if (merged.textColor) group.textColor = merged.textColor;
  }

  const dataFor = (node: RawNode) => ({
    label: node.label, kind: node.kind,
    ...(node.color ? { color: node.color } : {}),
    ...(node.fill ? { fill: node.fill } : {}),
    ...(node.stroke ? { stroke: node.stroke } : {}),
    ...(node.textColor ? { textColor: node.textColor } : {}),
  });
  const diagramNodes: Diagram["nodes"] = rawNodes.map(node => ({ id: node.id, position: { x: 0, y: 0 }, data: dataFor(node) }));
  const diagramEdges: Diagram["edges"] = edgeList.map((edge, index) => ({
    id: `e${index + 1}`, source: edge.source, target: edge.target,
    ...(edge.label ? { label: edge.label } : {}), type: edge.type, style: edge.style, arrow: edge.arrow,
  }));
  const edges: MermaidFlowEdge[] = diagramEdges.map(edge => ({
    id: edge.id, source: edge.source, target: edge.target,
    ...(edge.label ? { label: edge.label } : {}), type: edge.type, style: edge.style, arrow: edge.arrow,
  }));
  const baseGroups: MermaidFlowGroup[] = groupsInOrder.map(group => ({
    id: group.id, label: group.label, nodeIds: [...group.nodeIds], position: { x: 0, y: 0 }, width: 0, height: 0,
    ...(group.direction ? { direction: group.direction } : {}),
    ...(group.parentId ? { parentId: group.parentId } : {}),
    ...(group.fill ? { fill: group.fill } : {}),
    ...(group.stroke ? { stroke: group.stroke } : {}),
    ...(group.textColor ? { textColor: group.textColor } : {}),
  }));

  if (baseGroups.length) {
    const layout = layoutFlowWithGroups({ nodes: diagramNodes as MermaidFlowNode[], edges, groups: baseGroups }, direction);
    const positionedNodes: MermaidFlowNode[] = rawNodes.map(node => ({
      id: node.id, position: layout.nodePositions.get(node.id) ?? { x: 0, y: 0 }, data: dataFor(node),
    }));
    const groups: MermaidFlowGroup[] = baseGroups.map(group => {
      const box = layout.groupPositions.get(group.id);
      return { ...group, position: { x: box?.x ?? 0, y: box?.y ?? 0 }, width: box?.width ?? 0, height: box?.height ?? 0 };
    });
    return { nodes: positionedNodes, edges, groups, direction };
  }

  const laidOut = layoutDiagram({ version: 1, nodes: diagramNodes, edges: diagramEdges }, direction === "LR" || direction === "RL" ? "horizontal" : "vertical");
  const positions = new Map(laidOut.nodes.map(node => [node.id, node.position]));
  const positionedNodes: MermaidFlowNode[] = rawNodes.map(node => {
    const position = positions.get(node.id) ?? { x: 0, y: 0 };
    return {
      id: node.id,
      position: { x: direction === "RL" ? -position.x : position.x, y: direction === "BT" ? -position.y : position.y },
      data: dataFor(node),
    };
  });
  return { nodes: positionedNodes, edges, groups: [], direction };
}

export function sourceToMermaidFlow(source: string, previous?: MermaidFlow): { state: MermaidFlow; error?: never } | { state?: never; error: string } {
  const parsed = parseMermaidFlow(source);
  if ("error" in parsed) return { error: parsed.error };
  const previousNodes = new Map(previous?.nodes.map(node => [node.id, node]));
  const groupedNodeIds = new Set(parsed.groups.flatMap(group => group.nodeIds));
  const nodes: MermaidFlowNode[] = parsed.nodes.map(node => {
    const prior = previousNodes.get(node.id);
    return {
      ...node,
      position: prior && !groupedNodeIds.has(node.id) ? prior.position : node.position,
      data: {
        ...node.data,
        ...(node.data.color ? {} : prior?.data.color ? { color: prior.data.color } : {}),
        ...(node.data.fill ? {} : prior?.data.fill ? { fill: prior.data.fill } : {}),
        ...(node.data.stroke ? {} : prior?.data.stroke ? { stroke: prior.data.stroke } : {}),
        ...(node.data.textColor ? {} : prior?.data.textColor ? { textColor: prior.data.textColor } : {}),
        ...(prior?.data.align ? { align: prior.data.align } : {}),
        ...(prior?.data.fontSize ? { fontSize: prior.data.fontSize } : {}),
        ...(prior?.data.locked ? { locked: true } : {}),
      },
    };
  });
  return { state: {
    version: 1, source, nodes, edges: parsed.edges,
    ...(parsed.groups.length ? { groups: parsed.groups } : {}),
    ...(previous?.theme ? { theme: previous.theme } : {}),
  } };
}

export function mermaidFlowError(code: string): string | null {
  const parsed = parseMermaidFlowDocument(code);
  return parsed.error ?? null;
}

export function mermaidDirection(source: string): MermaidDirection {
  const match = /(?:flowchart|graph)\s+(TB|TD|BT|RL|LR)\b/i.exec(source);
  const value = (match?.[1] ?? "TB").toUpperCase();
  const normalized = value === "TD" ? "TB" : value;
  return (MERMAID_DIRECTIONS as readonly string[]).includes(normalized) ? normalized as MermaidDirection : "TB";
}

export function withMermaidDirection(source: string, direction: MermaidDirection): string {
  const pattern = /(flowchart|graph)(\s+)(TB|TD|BT|RL|LR)\b/i;
  if (pattern.test(source)) return source.replace(pattern, (_, kind: string, space: string) => `${kind}${space || " "}${direction}`);
  return source.replace(/(flowchart|graph)\b/i, `$1 ${direction}`);
}

export function relayoutMermaidFlow(state: MermaidFlow, direction: MermaidDirection = mermaidDirection(state.source)): MermaidFlow {
  if (!state.nodes.length) return state;
  const source = withMermaidDirection(state.source, direction);
  if (state.groups?.length) {
    const layout = layoutFlowWithGroups({ nodes: state.nodes, edges: state.edges, groups: state.groups }, direction);
    return {
      ...state,
      source,
      nodes: state.nodes.map(node => {
        if (node.data.locked) return node;
        return { ...node, position: layout.nodePositions.get(node.id) ?? node.position };
      }),
      groups: state.groups.map(group => {
        const box = layout.groupPositions.get(group.id);
        return box ? { ...group, position: { x: box.x, y: box.y }, width: box.width, height: box.height } : group;
      }),
    };
  }
  const diagramNodes: Diagram["nodes"] = state.nodes.map(node => ({ id: node.id, position: node.position, data: { label: node.data.label, kind: node.data.kind } }));
  const diagramEdges: Diagram["edges"] = state.edges.map(edge => ({ id: edge.id, source: edge.source, target: edge.target }));
  const laidOut = layoutDiagram({ version: 1, nodes: diagramNodes, edges: diagramEdges }, direction === "LR" || direction === "RL" ? "horizontal" : "vertical");
  const positions = new Map(laidOut.nodes.map(node => [node.id, node.position]));
  return {
    ...state,
    source,
    nodes: state.nodes.map(node => {
      if (node.data.locked) return node;
      const position = positions.get(node.id) ?? node.position;
      return { ...node, position: { x: direction === "RL" ? -position.x : position.x, y: direction === "BT" ? -position.y : position.y } };
    }),
  };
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
