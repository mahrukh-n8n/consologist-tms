import type { Element } from "hast";
import { z } from "zod";
import { mermaidTemplates } from "./mermaid-templates";
import {
  DIAGRAM_ARROWS,
  DIAGRAM_COLORS,
  DIAGRAM_EDGE_STYLES,
  DIAGRAM_EDGE_TYPES,
  DIAGRAM_FONT_SIZES,
  DIAGRAM_NODE_KINDS,
  DIAGRAM_TEXT_ALIGNS,
  MAX_DIAGRAM_COORDINATE,
  MAX_DIAGRAM_EDGES,
  MAX_DIAGRAM_LABEL,
  MAX_DIAGRAM_NODES,
  layoutDiagram,
  type Diagram,
  type DiagramArrow,
  type DiagramColor,
  type DiagramEdgeStyle,
  type DiagramEdgeType,
  type DiagramNodeKind,
} from "./diagrams";

export const MERMAID_FLOW_LANGUAGE = "tms-mermaid";
export const RAW_MERMAID_LANGUAGE = "mermaid";
// Leave room for the serialized canvas and surrounding document text.
export const MAX_MERMAID_SOURCE = 250_000;
export const MERMAID_COLORS = [
  { value: "slate", label: "Slate", swatch: "#94a3b8", stroke: "#64748b" },
  { value: "blue", label: "Blue", swatch: "#60a5fa", stroke: "#2563eb" },
  { value: "green", label: "Green", swatch: "#4ade80", stroke: "#16a34a" },
  { value: "amber", label: "Amber", swatch: "#fbbf24", stroke: "#d97706" },
  { value: "red", label: "Red", swatch: "#f87171", stroke: "#dc2626" },
  { value: "purple", label: "Purple", swatch: "#a78bfa", stroke: "#7c3aed" },
  { value: "pink", label: "Pink", swatch: "#f472b6", stroke: "#db2777" },
  { value: "teal", label: "Teal", swatch: "#2dd4bf", stroke: "#0d9488" },
  { value: "orange", label: "Orange", swatch: "#fb923c", stroke: "#ea580c" },
  { value: "gray", label: "Gray", swatch: "#9ca3af", stroke: "#4b5563" },
] as const;

/** Stable key for linking notes to entities in one Mermaid source block. */
export function mermaidDiagramKey(source: string): string {
  // Layout, theme and other config directives are presentation only: changing
  // them must not orphan the notes anchored to this diagram.
  const normalized = source
    .replace(/^%%\{\s*[\s\S]*?\}%%\s*$/gm, "")
    .trim();
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < normalized.length; index++) {
    const code = normalized.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
  }
  return `d${normalized.length.toString(36)}-${(first >>> 0).toString(36)}${(second >>> 0).toString(36)}`;
}

export const MERMAID_THEMES = [
  "default",
  "neutral",
  "forest",
  "dark",
  "redux",
] as const;
export const MERMAID_DIRECTIONS = ["TB", "LR", "BT", "RL"] as const;
export type MermaidTheme = (typeof MERMAID_THEMES)[number];
export type MermaidDirection = (typeof MERMAID_DIRECTIONS)[number];
export const MERMAID_LAYOUTS = ["dagre", "elk"] as const;
export type MermaidLayout = (typeof MERMAID_LAYOUTS)[number];

const idSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-zA-Z0-9_-]+$/);
const coordinate = z
  .number()
  .min(-MAX_DIAGRAM_COORDINATE)
  .max(MAX_DIAGRAM_COORDINATE);
const label = z.string().max(MAX_DIAGRAM_LABEL);
const customColor = z
  .string()
  .min(2)
  .max(32)
  .regex(/^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20})$/);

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

export const mermaidFlowSchema = z
  .strictObject({
    version: z.literal(1),
    source: z.string().max(MAX_MERMAID_SOURCE),
    diagramKey: z.string().regex(/^[a-z0-9-]{1,64}$/).optional(),
    theme: z.enum(MERMAID_THEMES).optional(),
    groups: z.array(groupSchema).max(MAX_DIAGRAM_NODES).optional(),
    nodes: z
      .array(
        z.strictObject({
          id: idSchema,
          position: z.strictObject({ x: coordinate, y: coordinate }),
          offset: z.strictObject({ x: coordinate, y: coordinate }).optional(),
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
        }),
      )
      .max(MAX_DIAGRAM_NODES),
    edges: z
      .array(
        z.strictObject({
          id: idSchema,
          source: idSchema,
          target: idSchema,
          label: label.optional(),
          type: z.enum(DIAGRAM_EDGE_TYPES).optional(),
          style: z.enum(DIAGRAM_EDGE_STYLES).optional(),
          arrow: z.enum(DIAGRAM_ARROWS).optional(),
          color: z.enum(DIAGRAM_COLORS).optional(),
          stroke: customColor.optional(),
          animated: z.boolean().optional(),
        }),
      )
      .max(MAX_DIAGRAM_EDGES),
  })
  .superRefine((state, ctx) => {
    const nodeIds = new Set(state.nodes.map((node) => node.id));
    if (nodeIds.size !== state.nodes.length)
      ctx.addIssue({
        code: "custom",
        path: ["nodes"],
        message: "Node IDs must be unique.",
      });
    const groupIds = new Set((state.groups ?? []).map((group) => group.id));
    if (groupIds.size !== (state.groups ?? []).length)
      ctx.addIssue({
        code: "custom",
        path: ["groups"],
        message: "Group IDs must be unique.",
      });
    const groupsById = new Map(
      (state.groups ?? []).map((group) => [group.id, group]),
    );
    for (const [index, group] of (state.groups ?? []).entries()) {
      if (nodeIds.has(group.id))
        ctx.addIssue({
          code: "custom",
          path: ["groups", index, "id"],
          message: "Group IDs must not collide with node IDs.",
        });
      if (group.parentId && !groupIds.has(group.parentId))
        ctx.addIssue({
          code: "custom",
          path: ["groups", index, "parentId"],
          message: "Parent group must exist.",
        });
      const ancestors = new Set([group.id]);
      for (
        let parentId = group.parentId;
        parentId;
        parentId = groupsById.get(parentId)?.parentId
      ) {
        if (ancestors.has(parentId)) {
          ctx.addIssue({
            code: "custom",
            path: ["groups", index, "parentId"],
            message: "Group hierarchy must not contain cycles.",
          });
          break;
        }
        ancestors.add(parentId);
      }
      for (const nodeId of group.nodeIds) {
        if (!nodeIds.has(nodeId))
          ctx.addIssue({
            code: "custom",
            path: ["groups", index, "nodeIds"],
            message: "Group members must reference existing nodes.",
          });
      }
    }
    const edgeIds = new Set<string>();
    for (const [index, edge] of state.edges.entries()) {
      if (edgeIds.has(edge.id))
        ctx.addIssue({
          code: "custom",
          path: ["edges", index, "id"],
          message: "Edge IDs must be unique.",
        });
      edgeIds.add(edge.id);
      if (
        (!nodeIds.has(edge.source) && !groupIds.has(edge.source)) ||
        (!nodeIds.has(edge.target) && !groupIds.has(edge.target))
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["edges", index],
          message:
            "Both edge endpoints must reference existing nodes or groups.",
        });
      }
    }
  });

export type MermaidFlow = z.infer<typeof mermaidFlowSchema>;
export type MermaidFlowNode = MermaidFlow["nodes"][number];
export type MermaidFlowEdge = MermaidFlow["edges"][number];
export type MermaidFlowGroup = NonNullable<MermaidFlow["groups"]>[number];

const SHAPE_DELIMITERS: {
  open: string;
  close: string;
  kind: DiagramNodeKind;
}[] = [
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
  rect: "process",
  rectangle: "process",
  rounded: "process",
  round: "process",
  square: "process",
  process: "process",
  stadium: "start",
  pill: "start",
  terminal: "start",
  start: "start",
  end: "end",
  diamond: "decision",
  question: "decision",
  decision: "decision",
  circle: "circle",
  circ: "circle",
  doublecircle: "circle",
  hex: "hexagon",
  hexagon: "hexagon",
  lean_r: "data",
  "lean-r": "data",
  lean_l: "data",
  "lean-l": "data",
  parallelogram: "data",
  trapezoid: "data",
  data: "data",
  subroutine: "subroutine",
  framed: "subroutine",
  subproc: "subroutine",
  subroutine_shape: "subroutine",
  cylinder: "database",
  database: "database",
  db: "database",
  note: "note",
  sticky: "note",
  text: "text",
  plain: "text",
  "text-block": "text",
};

const FILL_TO_COLOR: Record<string, DiagramColor> = {
  "#dbeafe": "blue",
  "#eff6ff": "blue",
  "#60a5fa": "blue",
  blue: "blue",
  lightblue: "blue",
  "#dcfce7": "green",
  "#f0fdf4": "green",
  "#4ade80": "green",
  green: "green",
  lightgreen: "green",
  "#fef3c7": "amber",
  "#fffbeb": "amber",
  "#fbbf24": "amber",
  yellow: "amber",
  amber: "amber",
  "#fee2e2": "red",
  "#fef2f2": "red",
  "#f87171": "red",
  red: "red",
  pink: "pink",
  "#fce7f3": "pink",
  "#ede9fe": "purple",
  "#f5f3ff": "purple",
  "#a78bfa": "purple",
  purple: "purple",
  violet: "purple",
  "#ccfbf1": "teal",
  "#2dd4bf": "teal",
  teal: "teal",
  cyan: "teal",
  "#ffedd5": "orange",
  "#fb923c": "orange",
  "#f1f5f9": "slate",
  "#f8fafc": "slate",
  white: "slate",
  lightgrey: "slate",
  "#f3f4f6": "gray",
  "#4b5563": "gray",
  gray: "gray",
  grey: "gray",
};

export function codeBlockFromPre(
  element: Element,
  language: string,
): string | undefined {
  const code = element.children[0];
  if (
    element.tagName !== "pre" ||
    code?.type !== "element" ||
    code.tagName !== "code"
  )
    return;
  const classes = code.properties.className;
  if (!Array.isArray(classes) || !classes.includes(`language-${language}`))
    return;
  return code.children
    .map((child) => (child.type === "text" ? child.value : ""))
    .join("");
}

export const MERMAID_FLOW_FORMAT_DESCRIPTION =
  `Use fenced ${RAW_MERMAID_LANGUAGE} source for all built-in Mermaid families. All families support node anchors. For diagramMoves use diagrams[].index, key as diagramKey, node id, x and y. Native offsets are relative to the original layout; zero resets. Flowchart positions are absolute. ` +
  `Editable Mermaid flowcharts use a fenced ${MERMAID_FLOW_LANGUAGE} block containing JSON {"version":1,"source":"flowchart TD\\n  A[Start] --> B[Done]","nodes":[...],"edges":[...]}. ` +
  `The source is Mermaid flowchart/graph text. Optional theme selects default/neutral/forest/dark/redux styling. The editor converts source into React Flow nodes/edges; node data includes label, kind (${DIAGRAM_NODE_KINDS.join(", ")}), optional color/fill/stroke/textColor, align, fontSize and locked. ` +
  `Edges include id, source, target and optional label, type (${DIAGRAM_EDGE_TYPES.join(", ")}), style (${DIAGRAM_EDGE_STYLES.join(", ")}), arrow (${DIAGRAM_ARROWS.join(", ")}) and color. ` +
  `Limits: ${MAX_DIAGRAM_NODES} nodes, ${MAX_DIAGRAM_EDGES} edges, ${MAX_MERMAID_SOURCE} source characters and ${MAX_DIAGRAM_LABEL}-character labels.`;

function normalizeLegacyEdgeTypes(state: MermaidFlow): MermaidFlow {
  if (
    !state.edges.length ||
    !state.edges.every(
      (edge) => edge.type === "smoothstep" || edge.type === "default",
    )
  )
    return state;
  return {
    ...state,
    edges: state.edges.map((edge) => ({ ...edge, type: "step" })),
  };
}

export function parseMermaidFlowDocument(
  code: string,
): { state: MermaidFlow; error?: never } | { state?: never; error: string } {
  let value: unknown;
  try {
    value = JSON.parse(code);
  } catch {
    return { error: "Expected valid Mermaid editor JSON." };
  }
  const parsed = mermaidFlowSchema.safeParse(value);
  if (parsed.success) {
    const state = parsed.data;
    if (!state.groups?.length && /^\s*subgraph\b/im.test(state.source)) {
      const upgraded = sourceToMermaidFlow(state.source, state);
      if (upgraded.state?.groups) {
        // Legacy group IDs were nodes. Upgrade only that representation, not
        // saved edits, deletions, positions or the IDs used by notes.
        const groups = upgraded.state.groups;
        const groupIds = new Set(groups.map(group => group.id));
        const nodes = state.nodes.filter(node => !groupIds.has(node.id));
        const ids = new Set(nodes.map(node => node.id));
        for (const group of groups) group.nodeIds = group.nodeIds.filter(id => ids.has(id));
        return { state: normalizeLegacyEdgeTypes({ ...state, nodes, groups }) };
      }
    }
    return { state: normalizeLegacyEdgeTypes(state) };
  }
  const issue = parsed.error.issues[0]!;
  return { error: `${issue.path.join(".") || "Diagram"}: ${issue.message}` };
}

export function decodeMermaidLabel(raw: string): string {
  let value = raw.trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  )
    value = value.slice(1, -1);
  value = value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(
      /#(\w+);/g,
      (match, name: string) =>
        (
          ({
            quot: '"',
            amp: "&",
            lt: "<",
            gt: ">",
            apos: "'",
            nbsp: " ",
          }) as Record<string, string>
        )[name] ?? match,
    )
    .replace(/&(#\d+|quot|amp|lt|gt|apos|nbsp);/g, (match, name: string) => {
      const named: Record<string, string> = {
        quot: '"',
        amp: "&",
        lt: "<",
        gt: ">",
        apos: "'",
        nbsp: " ",
      };
      if (name.startsWith("#")) {
        const code = Number(name.slice(1));
        return code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      return named[name] ?? match;
    })
    .replace(/\\n/g, "\n")
    .replace(/#(\d+);/g, (match, digits: string) =>
      Number(digits) <= 0x10ffff ? String.fromCodePoint(Number(digits)) : match);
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
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (text.startsWith(close, index)) return index;
  }
  return -1;
}

export function stripFrontmatter(source: string): string {
  const lines = source.split(/\r?\n/);
  let index = 0;
  while (
    index < lines.length &&
    (!lines[index]!.trim() || lines[index]!.trim().startsWith("%%"))
  )
    index++;
  if (index < lines.length && lines[index]!.trim() === "---") {
    const end = lines.findIndex(
      (line, position) => position > index && line.trim() === "---",
    );
    if (end >= 0) return lines.slice(end + 1).join("\n");
  }
  return lines.join("\n");
}

// The canvas models flowcharts only. Other families must retain their source
// verbatim, including indentation and any embedded flowchart-like text.
const nativeHeaders = new Set([
  ...Object.values(mermaidTemplates).map((source) => source.split(/\s/, 1)[0]!),
  "stateDiagram",
  "classDiagram-v2",
  "block",
  "xychart",
  "packet",
  "sankey",
  "requirement",
  "architecture",
  "treemap",
  "ishikawa",
]);
nativeHeaders.delete("flowchart");

export function isNativeMermaid(source: string): boolean {
  const body = stripFrontmatter(source).replace(/%%\{[\s\S]*?\}%%/g, "");
  const first = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith("%%"));
  const header = first?.split(/[\s:;]/, 1)[0];
  return (
    !!header &&
    (nativeHeaders.has(header) ||
      /^(?:ishikawa(?:-beta)?|wardley-beta|railroad(?:-ebnf|-abnf|-peg)?-beta)$/i.test(
        header,
      ))
  );
}

function splitStatements(source: string): string[] {
  const combined: string[] = [];
  for (const raw of stripFrontmatter(source).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("%%")) continue;
    if (/^(?:flowchart|graph)\b/i.test(line)) {
      combined.push(line);
      continue;
    }
    const previous = combined.at(-1);
    if (
      previous &&
      countBrackets(previous) > 0 &&
      !/^(?:flowchart|graph)\b/i.test(previous)
    ) {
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
    if (quote) {
      if (char === quote && text[index - 1] !== "\\") quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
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
    if (quote) {
      current += char;
      if (char === quote && line[index - 1] !== "\\") quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if ("[({".includes(char)) balance++;
    else if ("])}".includes(char)) balance--;
    if (char === ";" && balance === 0) {
      if (current.trim()) parts.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

type StyleData = { fill?: string; stroke?: string; textColor?: string };
type RawNode = {
  id: string;
  rawId: string;
  label: string;
  kind: DiagramNodeKind;
  explicit: boolean;
  color?: DiagramColor;
  classes: Set<string>;
} & StyleData;
type RawGroup = {
  id: string;
  rawId: string;
  label: string;
  direction?: MermaidDirection;
  parentId?: string;
  nodeIds: Set<string>;
  classes: Set<string>;
} & StyleData;
type RawEdge = {
  source: string;
  target: string;
  label?: string;
  type: DiagramEdgeType;
  style: DiagramEdgeStyle;
  arrow: DiagramArrow;
  stroke?: string;
};

function validCustomColor(value: string): string | undefined {
  const trimmed = value.trim();
  return /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20})$/.test(trimmed)
    ? trimmed
    : undefined;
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

function parseBraceMeta(content: string): {
  label?: string;
  kind?: DiagramNodeKind;
} {
  const meta: { label?: string; kind?: DiagramNodeKind } = {};
  const pattern =
    /([a-zA-Z_-]+)\s*:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^,}]+)/g;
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

function parseNodeRef(
  text: string,
  start: number,
): {
  rawId: string;
  label?: string;
  kind?: DiagramNodeKind;
  className?: string;
  next: number;
} | null {
  let pos = start;
  while (pos < text.length && /\s/.test(text[pos]!)) pos++;
  const idMatch = /^[A-Za-z0-9_][A-Za-z0-9_.-]*/.exec(text.slice(pos));
  if (!idMatch) return null;
  const rawId = idMatch[0];
  pos += rawId.length;
  let labelText: string | undefined,
    kind: DiagramNodeKind | undefined,
    className: string | undefined;
  if (text.startsWith("@{", pos)) {
    const close = findClosing(text, pos + 2, "}");
    if (close < 0) return null;
    const meta = parseBraceMeta(text.slice(pos + 2, close));
    labelText = meta.label;
    kind = meta.kind;
    pos = close + 1;
  } else {
    const shape = SHAPE_DELIMITERS.find((entry) =>
      text.startsWith(entry.open, pos),
    );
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
  if (classMatch) {
    className = classMatch[1];
    pos += classMatch[0].length;
  }
  return { rawId, label: labelText, kind, className, next: pos };
}

function parseLink(
  text: string,
  start: number,
): {
  label?: string;
  type: DiagramEdgeType;
  style: DiagramEdgeStyle;
  arrow: DiagramArrow;
  next: number;
} | null {
  let pos = start;
  while (pos < text.length && /\s/.test(text[pos]!)) pos++;
  const rest = text.slice(pos);
  if (!rest) return null;
  let startArrow = false,
    base = "",
    endToken = "",
    labelText: string | undefined,
    length = 0;
  const inline = /^(<?)(--|==|-\.)\s+(.+?)\s+(--|==|-\.|\.)-*([>xo]?)\s*/.exec(
    rest,
  );
  if (inline) {
    startArrow = inline[1] === "<";
    base = inline[2]!;
    labelText = inline[3];
    endToken = inline[5] ?? "";
    length = inline[0].length;
  } else {
    const standard = /^(<?)(--|==|-\.)-*([>xo]?)(?:\|([^|]*)\|)?\s*/.exec(rest);
    if (!standard) return null;
    startArrow = standard[1] === "<";
    base = standard[2]!;
    endToken = standard[3] ?? "";
    labelText = standard[4];
    length = standard[0].length;
  }
  if (
    !startArrow &&
    !endToken &&
    labelText === undefined &&
    !/^(?:--|==|-\.)/.test(base)
  )
    return null;
  const style: DiagramEdgeStyle = base === "-." ? "dashed" : "solid";
  const arrow: DiagramArrow =
    startArrow && endToken
      ? "both"
      : startArrow
        ? "start"
        : endToken
          ? "end"
          : "none";
  return {
    label: labelText !== undefined ? decodeMermaidLabel(labelText) : undefined,
    type: "step",
    style,
    arrow,
    next: pos + length,
  };
}

function safeNodeId(
  rawId: string,
  idMap: Map<string, string>,
  used: Set<string>,
): string {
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

const GROUP_PAD_X = 27;
const GROUP_HEADER_TOP = 16;
const GROUP_HEADER_LINE = 18;
const GROUP_HEADER_GAP = 20;
const GROUP_PAD_BOTTOM = 27;
const GROUP_VERTICAL_GAP = 48;

function groupHeaderHeight(group: { label: string }) {
  const lines = Math.max(1, decodeMermaidLabel(group.label).split("\n").length);
  return GROUP_HEADER_TOP + lines * GROUP_HEADER_LINE + GROUP_HEADER_GAP;
}

const NODE_MAX_WIDTH = 180;
const NODE_TEXT_WIDTH = 145;
const NODE_LINE_HEIGHT = 24;
const NODE_VERTICAL_PADDING = 30;
const NODE_ROW_GAP = 57.5;
const SIMPLE_COLUMN_GAP = 28.5;
const BRANCHED_COLUMN_GAP = 70.5;
const COMPONENT_GAP = 27;

const VERDANA_CHAR_WIDTHS: Record<string, number> = {
  "0": 10.17,
  "1": 10.17,
  "2": 10.17,
  "3": 10.17,
  "4": 10.17,
  "5": 10.17,
  "6": 10.17,
  "7": 10.17,
  "8": 10.17,
  "9": 10.17,
  A: 10.94,
  B: 10.97,
  C: 11.17,
  D: 12.33,
  E: 10.12,
  F: 9.2,
  G: 12.41,
  H: 12.02,
  I: 6.73,
  J: 7.27,
  K: 11.09,
  L: 8.91,
  M: 13.48,
  N: 11.97,
  O: 12.59,
  P: 9.65,
  Q: 12.59,
  R: 11.13,
  S: 10.94,
  T: 9.86,
  U: 11.71,
  V: 10.94,
  W: 15.82,
  X: 10.96,
  Y: 9.84,
  Z: 10.96,
  a: 9.61,
  b: 9.97,
  c: 8.34,
  d: 9.97,
  e: 9.53,
  f: 5.63,
  g: 9.97,
  h: 10.13,
  i: 4.39,
  j: 5.51,
  k: 9.47,
  l: 4.39,
  m: 15.56,
  n: 10.13,
  o: 9.71,
  p: 9.97,
  q: 9.97,
  r: 6.83,
  s: 8.34,
  t: 6.3,
  u: 10.13,
  v: 9.47,
  w: 13.09,
  x: 9.47,
  y: 9.47,
  z: 8.41,
  " ": 5.63,
  "!": 6.3,
  '"': 7.34,
  "#": 13.09,
  $: 10.17,
  "%": 17.22,
  "&": 11.63,
  "'": 4.3,
  "(": 7.27,
  ")": 7.27,
  "*": 10.17,
  "+": 13.09,
  ",": 5.82,
  "-": 7.27,
  ".": 5.82,
  "/": 7.27,
  ":": 7.27,
  ";": 7.27,
  "<": 13.09,
  "=": 13.09,
  ">": 13.09,
  "?": 8.73,
  "@": 16,
  "[": 7.27,
  "\\": 7.27,
  "]": 7.27,
  "^": 13.09,
  _: 10.17,
  "`": 10.17,
  "{": 10.16,
  "|": 7.27,
  "}": 10.16,
  "~": 13.09,
  "·": 5.82,
  "→": 16,
  "–": 10.17,
  "—": 16,
  "…": 13.09,
  "•": 8.73,
};

function labelTextWidth(text: string) {
  let width = 0;
  for (const char of text) width += VERDANA_CHAR_WIDTHS[char] ?? 16;
  return width;
}

function wrapLabelLine(line: string, maxWidth = NODE_TEXT_WIDTH): string[] {
  const trimmed = line.trim();
  if (!trimmed) return [""];
  const words = trimmed.split(/\s+/);
  const fullWidth = labelTextWidth(trimmed);
  const separator = words.indexOf("·");
  if (separator > 0 && words.includes("+")) {
    return [
      words.slice(0, separator + 1).join(" "),
      words.slice(separator + 1).join(" "),
    ];
  }
  if (
    words.length < 2 ||
    (fullWidth <= maxWidth &&
      !(
        words.length >= 3 &&
        words[0]!.length >= 4 &&
        words[1]!.length >= 5 &&
        words.at(-1)!.length >= 8 &&
        fullWidth > 135
      ))
  )
    return [trimmed];
  const limit =
    words.length >= 3 &&
    words[0]!.length >= 4 &&
    words[1]!.length >= 5 &&
    words.at(-1)!.length >= 8 &&
    fullWidth > 135
      ? 135
      : maxWidth;
  if (/\d/.test(trimmed) && fullWidth <= maxWidth + 5) return [trimmed];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && labelTextWidth(candidate) > limit) {
      lines.push(current);
      current = word;
    } else current = candidate;
  }
  if (current) lines.push(current);
  return lines;
}

/** Wrap Mermaid labels at the reference renderer's text width while preserving explicit line breaks. */
export function wrapMermaidLabel(label: string): string[] {
  return decodeMermaidLabel(label)
    .split("\n")
    .flatMap((line) => wrapLabelLine(line));
}

export function estimateNodeSize(data: MermaidFlowNode["data"]): LayoutSize {
  const wrapped = wrapMermaidLabel(data.label);
  const wrappedLines = wrapped.length;
  const naturalWidth = Math.max(...wrapped.map(labelTextWidth), 1) + 40;
  let width = NODE_MAX_WIDTH;
  let height = Math.max(
    54,
    wrappedLines * NODE_LINE_HEIGHT + NODE_VERTICAL_PADDING,
  );
  if (data.kind === "decision") {
    width = 198;
    height = Math.max(192, wrappedLines * NODE_LINE_HEIGHT + 168);
  }
  if (data.kind === "circle") {
    width = Math.max(120, Math.min(160, naturalWidth));
    height = Math.max(height, 120);
  }
  if (data.kind === "hexagon") width = Math.max(width, 180);
  if (data.kind === "text") {
    width = Math.min(width, 260);
    height = Math.max(height, 36);
  }
  return { width, height };
}

function assignLayers(
  items: string[],
  edges: { source: string; target: string }[],
  order: Map<string, number>,
) {
  const outgoing = new Map(items.map((id) => [id, [] as string[]]));
  const incoming = new Map(items.map((id) => [id, 0]));
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    outgoing.get(edge.source)?.push(edge.target);
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
  }
  const layers = new Map(items.map((id) => [id, 0]));
  const queue = items
    .filter((id) => incoming.get(id) === 0)
    .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  const processed = new Set<string>();
  while (queue.length) {
    const current = queue.shift()!;
    if (processed.has(current)) continue;
    processed.add(current);
    for (const target of outgoing.get(current) ?? []) {
      layers.set(
        target,
        Math.max(layers.get(target) ?? 0, (layers.get(current) ?? 0) + 1),
      );
      incoming.set(target, (incoming.get(target) ?? 1) - 1);
      if (incoming.get(target) === 0) queue.push(target);
    }
  }
  const lastLayer = Math.max(0, ...layers.values());
  for (const id of items) if (!processed.has(id)) layers.set(id, lastLayer + 1);
  return layers;
}

type ScoredItem = { id: string; score: number; tie: number };

function orderComponentLayers(
  items: string[],
  edges: { source: string; target: string; label?: string }[],
  sizes: Map<string, LayoutSize>,
  order: Map<string, number>,
) {
  const layers = assignLayers(items, edges, order);
  const predecessors = new Map(items.map((id) => [id, [] as string[]]));
  const successors = new Map(items.map((id) => [id, [] as string[]]));
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    predecessors.get(edge.target)?.push(edge.source);
    successors.get(edge.source)?.push(edge.target);
  }
  const layerGroups = new Map<number, string[]>();
  for (const id of items) {
    const layer = layers.get(id) ?? 0;
    layerGroups.set(layer, [...(layerGroups.get(layer) ?? []), id]);
  }
  for (const ids of layerGroups.values())
    ids.sort((a, b) => (order.get(b) ?? 0) - (order.get(a) ?? 0));
  const sortedLayers = [...layerGroups.keys()].sort((a, b) => a - b);
  const maxLayer = sortedLayers.at(-1) ?? 0;

  const sortLayer = (layer: number, side: "predecessors" | "successors") => {
    const ids = layerGroups.get(layer);
    if (!ids?.length) return;
    const reference = layerGroups.get(
      side === "predecessors" ? layer - 1 : layer + 1,
    );
    if (!reference?.length) return;
    const referencePosition = new Map(
      reference.map((id, index) => [
        id,
        reference.length === 1 ? 0 : index / (reference.length - 1),
      ]),
    );
    const currentPosition = new Map(
      ids.map((id, index) => [
        id,
        ids.length === 1 ? 0 : index / (ids.length - 1),
      ]),
    );
    const neighbors = side === "predecessors" ? predecessors : successors;
    const scored: ScoredItem[] = ids.map((id) => {
      const positions = (neighbors.get(id) ?? []).flatMap((neighbor) => {
        const position = referencePosition.get(neighbor);
        return position === undefined ? [] : [position];
      });
      const score = positions.length
        ? positions.reduce((sum, position) => sum + position, 0) /
          positions.length
        : side === "successors"
          ? -1
          : currentPosition.get(id)!;
      const tie =
        side === "predecessors" ? (order.get(id) ?? 0) : -(order.get(id) ?? 0);
      return { id, score, tie };
    });
    scored.sort((a, b) => a.score - b.score || a.tie - b.tie);
    layerGroups.set(
      layer,
      scored.map((item) => item.id),
    );
  };

  for (const layer of sortedLayers)
    if (layer > 0) sortLayer(layer, "predecessors");
  for (let layer = maxLayer - 1; layer >= 0; layer--)
    sortLayer(layer, "successors");

  for (const layer of sortedLayers) {
    const ids = layerGroups.get(layer)!;
    for (let index = 1; index < ids.length; index++) {
      const previous = ids[index - 1]!;
      const current = ids[index]!;
      const previousOutgoing = (successors.get(previous)?.length ?? 0) > 0;
      const currentOutgoing = (successors.get(current)?.length ?? 0) > 0;
      if (previousOutgoing === currentOutgoing) continue;
      const leaf = previousOutgoing ? current : previous;
      const connected = previousOutgoing ? previous : current;
      const leafFirst = sizes.get(leaf)!.height >= sizes.get(connected)!.height;
      const ordered = leafFirst ? [leaf, connected] : [connected, leaf];
      if (ordered[0] === previous) continue;
      ids[index - 1] = ordered[0]!;
      ids[index] = ordered[1]!;
    }
  }

  return { layers, layerGroups, predecessors, successors, sortedLayers };
}

function projectOrderedPositions(values: number[], offsets: number[]) {
  const desired = values.map((value, index) => value - offsets[index]!);
  const blocks: { sum: number; count: number; indexes: number[] }[] = [];
  for (const [index, value] of desired.entries()) {
    blocks.push({ sum: value, count: 1, indexes: [index] });
    while (blocks.length > 1) {
      const right = blocks.at(-1)!;
      const left = blocks.at(-2)!;
      if (left.sum / left.count <= right.sum / right.count) break;
      blocks.splice(-2, 2, {
        sum: left.sum + right.sum,
        count: left.count + right.count,
        indexes: [...left.indexes, ...right.indexes],
      });
    }
  }
  const result = new Array<number>(values.length);
  for (const block of blocks)
    for (const index of block.indexes)
      result[index] = block.sum / block.count + offsets[index]!;
  return result;
}

function componentItems(
  items: string[],
  edges: { source: string; target: string; label?: string }[],
) {
  const adjacency = new Map(items.map((id) => [id, new Set<string>()]));
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    adjacency.get(edge.source)?.add(edge.target);
    adjacency.get(edge.target)?.add(edge.source);
  }
  const seen = new Set<string>();
  const components: string[][] = [];
  for (const id of items) {
    if (seen.has(id)) continue;
    const component: string[] = [];
    const queue = [id];
    seen.add(id);
    while (queue.length) {
      const current = queue.shift()!;
      component.push(current);
      for (const neighbor of adjacency.get(current) ?? []) {
        if (!seen.has(neighbor)) {
          seen.add(neighbor);
          queue.push(neighbor);
        }
      }
    }
    components.push(component);
  }
  return components;
}

function placeHorizontalComponent(
  items: string[],
  edges: { source: string; target: string; label?: string }[],
  sizes: Map<string, LayoutSize>,
  order: Map<string, number>,
) {
  const { layers, layerGroups, predecessors, successors, sortedLayers } =
    orderComponentLayers(items, edges, sizes, order);
  const columns = sortedLayers.map((layer) => {
    const ids = layerGroups.get(layer)!;
    return {
      layer,
      ids,
      width: Math.max(...ids.map((id) => sizes.get(id)!.width)),
    };
  });
  const columnLeft = new Map<number, number>();
  let x = 0;
  for (const [index, column] of columns.entries()) {
    columnLeft.set(column.layer, x);
    if (index === columns.length - 1) continue;
    const crossingEdges = edges.filter((edge) => {
      const sourceLayer = layers.get(edge.source) ?? 0;
      const targetLayer = layers.get(edge.target) ?? 0;
      return (
        Math.min(sourceLayer, targetLayer) <= column.layer &&
        Math.max(sourceLayer, targetLayer) > column.layer
      );
    });
    const labelWidth = Math.max(
      0,
      ...crossingEdges.map((edge) =>
        edge.label ? labelTextWidth(edge.label) : 0,
      ),
    );
    const gap = Math.max(
      crossingEdges.length > 1 ? BRANCHED_COLUMN_GAP : SIMPLE_COLUMN_GAP,
      labelWidth ? labelWidth + 105 : 0,
    );
    x += column.width + gap;
  }
  const width = x + (columns.at(-1)?.width ?? 0);

  const positions = new Map<string, { x: number; y: number }>();
  for (const column of columns) {
    const ids = column.ids;
    for (const id of ids)
      positions.set(id, {
        x:
          columnLeft.get(column.layer)! +
          (column.width - sizes.get(id)!.width) / 2,
        y: 0,
      });
    const offsets = [0];
    for (let index = 1; index < ids.length; index++) {
      offsets.push(
        offsets[index - 1]! +
          (sizes.get(ids[index - 1]!)!.height +
            sizes.get(ids[index]!)!.height) /
            2 +
          NODE_ROW_GAP,
      );
    }
    const desired = ids.map((id) => {
      const values = (predecessors.get(id) ?? []).flatMap((predecessor) => {
        const position = positions.get(predecessor);
        return position ? [position.y] : [];
      });
      return values.length
        ? values.reduce((sum, value) => sum + value, 0) / values.length
        : 0;
    });
    const firstContinues =
      ids.length > 1 && (successors.get(ids[0]!)?.length ?? 0) > 0;
    const hasLeaf = ids
      .slice(1)
      .some((id) => (successors.get(id)?.length ?? 0) === 0);
    const projected =
      firstContinues && hasLeaf
        ? ids.reduce<number[]>((positionsSoFar, id, index) => {
            const lowerBound =
              index === 0
                ? desired[index]!
                : positionsSoFar[index - 1]! +
                  offsets[index]! -
                  offsets[index - 1]!;
            positionsSoFar.push(Math.max(desired[index]!, lowerBound));
            return positionsSoFar;
          }, [])
        : projectOrderedPositions(desired, offsets);
    for (const [index, id] of ids.entries())
      positions.get(id)!.y = projected[index]!;
  }

  const minTop = Math.min(
    ...items.map((id) => positions.get(id)!.y - sizes.get(id)!.height / 2),
  );
  const maxBottom = Math.max(
    ...items.map((id) => positions.get(id)!.y + sizes.get(id)!.height / 2),
  );
  for (const id of items)
    positions.get(id)!.y =
      positions.get(id)!.y - minTop - sizes.get(id)!.height / 2;
  return { positions, width, height: maxBottom - minTop };
}

function placeHorizontalComponents(
  items: string[],
  edges: { source: string; target: string; label?: string }[],
  sizes: Map<string, LayoutSize>,
  order: Map<string, number>,
) {
  const components = componentItems(items, edges)
    .map((component) => ({
      component,
      first: Math.min(...component.map((id) => order.get(id) ?? 0)),
    }))
    .sort((a, b) => b.first - a.first);
  const positions = new Map<string, { x: number; y: number }>();
  let contentWidth = 0;
  let contentHeight = 0;
  for (const { component } of components) {
    const componentEdges = edges.filter(
      (edge) =>
        component.includes(edge.source) && component.includes(edge.target),
    );
    const placed = placeHorizontalComponent(
      component,
      componentEdges,
      sizes,
      order,
    );
    for (const id of component) {
      const position = placed.positions.get(id)!;
      positions.set(id, { x: position.x, y: position.y + contentHeight });
    }
    contentWidth = Math.max(contentWidth, placed.width);
    contentHeight += placed.height + COMPONENT_GAP;
  }
  return {
    positions,
    width: contentWidth,
    height: Math.max(0, contentHeight - COMPONENT_GAP),
  };
}

/** Lay out nested Mermaid subgraphs, including edges that connect subgraph containers. */
function layoutFlowWithGroups(
  state: Pick<MermaidFlow, "nodes" | "edges" | "groups">,
  direction: MermaidDirection,
) {
  const groups = state.groups ?? [];
  const groupMap = new Map(groups.map((group) => [group.id, group]));
  const nodeGroup = new Map<string, string>();
  for (const group of groups)
    for (const id of group.nodeIds)
      if (!nodeGroup.has(id)) nodeGroup.set(id, group.id);
  const scopeOf = (id: string) =>
    groupMap.has(id)
      ? (groupMap.get(id)!.parentId ?? null)
      : (nodeGroup.get(id) ?? null);
  const layouts = new Map<string | null, ScopeLayout>();

  const build = (scope: string | null): ScopeLayout => {
    const cached = layouts.get(scope);
    if (cached) return cached;
    const group = scope ? groupMap.get(scope) : undefined;
    const scopeDirection = group?.direction ?? direction;
    const headerHeight = group ? groupHeaderHeight(group) : 0;
    const childGroups = groups.filter(
      (item) => (item.parentId ?? null) === scope,
    );
    const childNodes = state.nodes.filter(
      (node) => (nodeGroup.get(node.id) ?? null) === scope,
    );
    const items = [
      ...childGroups.map((item) => item.id),
      ...childNodes.map((node) => node.id),
    ];
    const order = new Map(items.map((id, index) => [id, index]));
    const sizes = new Map<string, LayoutSize>();
    for (const child of childGroups) sizes.set(child.id, build(child.id).size);
    for (const node of childNodes)
      sizes.set(node.id, estimateNodeSize(node.data));
    const itemSet = new Set(items);
    // Project node edges onto the items of this scope so containers connected
    // only through their member nodes still layer correctly.
    const itemFor = (id: string): string | null => {
      let current = id;
      while (true) {
        const owner = scopeOf(current);
        if (owner === scope) return current;
        if (owner === null) return null;
        current = owner;
      }
    };
    const edges: { source: string; target: string; label?: string }[] = [];
    const seenEdges = new Set<string>();
    for (const edge of state.edges) {
      const source = itemFor(edge.source);
      const target = itemFor(edge.target);
      if (
        !source ||
        !target ||
        source === target ||
        !itemSet.has(source) ||
        !itemSet.has(target)
      )
        continue;
      const key = `${source}\u0000${target}`;
      if (seenEdges.has(key)) continue;
      seenEdges.add(key);
      edges.push({
        source,
        target,
        ...(edge.label ? { label: edge.label } : {}),
      });
    }
    const layers = assignLayers(items, edges, order);
    const layerGroups = new Map<number, string[]>();
    for (const id of items) {
      const layer = layers.get(id) ?? 0;
      layerGroups.set(layer, [...(layerGroups.get(layer) ?? []), id]);
    }
    const sortedLayers = [...layerGroups.keys()].sort((a, b) => a - b);
    const layerGap = scope === null ? GROUP_VERTICAL_GAP : NODE_ROW_GAP;
    const crossGap = NODE_ROW_GAP;
    const vertical = scopeDirection === "TB" || scopeDirection === "BT";
    const positions = new Map<string, { x: number; y: number }>();
    let contentWidth = 0;
    let contentHeight = 0;

    if (vertical) {
      const metrics = sortedLayers.map((layer) => {
        const ids = [...(layerGroups.get(layer) ?? [])].sort(
          (a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0),
        );
        const width =
          ids.reduce((sum, id) => sum + sizes.get(id)!.width, 0) +
          crossGap * Math.max(0, ids.length - 1);
        const height = Math.max(0, ...ids.map((id) => sizes.get(id)!.height));
        return { ids, width, height };
      });
      contentWidth = Math.max(0, ...metrics.map((metric) => metric.width));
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
      const placed = placeHorizontalComponents(items, edges, sizes, order);
      for (const [id, position] of placed.positions)
        positions.set(id, position);
      contentWidth = placed.width;
      contentHeight = placed.height;
    }

    if (scopeDirection === "BT") {
      for (const [id, position] of positions)
        position.y = contentHeight - position.y - sizes.get(id)!.height;
    } else if (scopeDirection === "RL") {
      for (const [id, position] of positions)
        position.x = contentWidth - position.x - sizes.get(id)!.width;
    }

    const size =
      scope === null
        ? { width: contentWidth, height: contentHeight }
        : {
            width: contentWidth + GROUP_PAD_X * 2,
            height: contentHeight + headerHeight + GROUP_PAD_BOTTOM,
          };
    const layout = { positions, sizes, items, size };
    layouts.set(scope, layout);
    return layout;
  };

  build(null);
  const nodePositions = new Map<string, { x: number; y: number }>();
  const groupPositions = new Map<
    string,
    { x: number; y: number; width: number; height: number }
  >();
  const place = (scope: string | null, offsetX: number, offsetY: number) => {
    const layout = layouts.get(scope)!;
    for (const id of layout.items) {
      const position = layout.positions.get(id)!;
      const size = layout.sizes.get(id)!;
      if (groupMap.has(id)) {
        const absolute = { x: offsetX + position.x, y: offsetY + position.y };
        groupPositions.set(id, {
          ...absolute,
          width: size.width,
          height: size.height,
        });
        place(
          id,
          absolute.x + GROUP_PAD_X,
          absolute.y + groupHeaderHeight(groupMap.get(id)!),
        );
      } else {
        nodePositions.set(id, {
          x: offsetX + position.x,
          y: offsetY + position.y,
        });
      }
    }
  };
  place(null, 0, 0);
  return { nodePositions, groupPositions };
}

function parseSubgraphHeader(
  line: string,
  generatedIndex: number,
): { rawId: string; label: string } | null {
  const rest = line.replace(/^subgraph\b\s*/i, "").trim();
  if (!rest) return null;
  const ref = parseNodeRef(rest, 0);
  if (!ref)
    return {
      rawId: `subgraph_${generatedIndex}`,
      label: decodeMermaidLabel(rest),
    };
  const after = rest.slice(ref.next).trim();
  if (ref.label !== undefined) return { rawId: ref.rawId, label: ref.label };
  if (!after) return { rawId: ref.rawId, label: decodeMermaidLabel(rest) };
  return { rawId: ref.rawId, label: decodeMermaidLabel(after) };
}

// Capture native syntax alongside the editable projection only when rendering.
class FlowSyntax {
  ids = new Map<string, string>();
  declarations = new Map<string, Set<string>>();
  headers = new Map<string, string>();
  links: string[] = [];
  directives: string[] = [];
}

export function parseMermaidFlow(source: string, syntax?: FlowSyntax):
  | {
      nodes: MermaidFlowNode[];
      edges: MermaidFlowEdge[];
      groups: MermaidFlowGroup[];
      direction: MermaidDirection;
    }
  | { error: string } {
  if (source.length > MAX_MERMAID_SOURCE)
    return { error: `Mermaid source exceeds ${MAX_MERMAID_SOURCE} characters.` };
  const statements = splitStatements(source);
  if (!statements.length)
    return { nodes: [], edges: [], groups: [], direction: "TB" };
  const headerIndex = statements.findIndex((line) =>
    /^(flowchart|graph)\b/i.test(line),
  );
  if (headerIndex < 0)
    return {
      error: "Expected a Mermaid flowchart header (flowchart TD or graph LR).",
    };
  const header = /^(?:flowchart|graph)\s*(?:(TB|TD|BT|RL|LR))?\b/i.exec(
    statements[headerIndex]!,
  );
  const rawDirection = (header?.[1] ?? "TB").toUpperCase();
  const direction: MermaidDirection =
    rawDirection === "TD"
      ? "TB"
      : (MERMAID_DIRECTIONS as readonly string[]).includes(rawDirection)
        ? (rawDirection as MermaidDirection)
        : "TB";
  const idMap = new Map<string, string>();
  const usedIds = new Set<string>();
  const nodeMap = new Map<string, RawNode>();
  const groupMap = new Map<string, RawGroup>();
  const groupsInOrder: RawGroup[] = [];
  const edgeList: RawEdge[] = [];
  const directStyles = new Map<string, StyleData>();
  const classDefs = new Map<string, StyleData>();
  const classAssignments = new Map<string, string[]>();
  const statementsAfter = statements.flatMap((line, index) =>
    index === headerIndex ? [] : splitLineStatements(line),
  );

  for (const [statementIndex, statement] of statementsAfter.entries()) {
    const line = statement.trim();
    if (!/^subgraph\b/i.test(line)) continue;
    const parsedGroup = parseSubgraphHeader(line, statementIndex + 1);
    if (!parsedGroup || groupMap.has(parsedGroup.rawId)) continue;
    if (groupMap.size >= MAX_DIAGRAM_NODES)
      return { error: `Mermaid diagram supports up to ${MAX_DIAGRAM_NODES} groups.` };
    const id = safeNodeId(parsedGroup.rawId, idMap, usedIds);
    syntax?.ids.set(id, parsedGroup.rawId);
    syntax?.headers.set(id, line);
    const group: RawGroup = {
      id,
      rawId: parsedGroup.rawId,
      label: parsedGroup.label,
      nodeIds: new Set(),
      classes: new Set(),
    };
    groupMap.set(parsedGroup.rawId, group);
    groupsInOrder.push(group);
  }

  const groupStack: RawGroup[] = [];
  const nodeLimit = { error: `Mermaid diagram supports up to ${MAX_DIAGRAM_NODES} nodes.` };
  const edgeLimit = { error: `Mermaid diagram supports up to ${MAX_DIAGRAM_EDGES} connections.` };
  function referenceId(ref: {
    rawId: string;
    label?: string;
    kind?: DiagramNodeKind;
    className?: string;
  }): string | undefined {
    const group = groupMap.get(ref.rawId);
    if (group) return group.id;
    if (nodeMap.size >= MAX_DIAGRAM_NODES && !idMap.has(ref.rawId)) return undefined;
    const id = safeNodeId(ref.rawId, idMap, usedIds);
    let node = nodeMap.get(id);
    const explicit = ref.label !== undefined || ref.kind !== undefined;
    if (!node) {
      node = {
        id,
        rawId: ref.rawId,
        label: ref.label ?? ref.rawId,
        kind: ref.kind ?? "process",
        explicit,
        classes: new Set(),
      };
      nodeMap.set(id, node);
    } else if (explicit) {
      if (ref.label !== undefined) node.label = ref.label;
      if (ref.kind !== undefined) node.kind = ref.kind;
      node.explicit = node.explicit || explicit;
    }
    if (ref.className) node.classes.add(ref.className);
    const currentGroup = groupStack.at(-1);
    if (currentGroup) currentGroup.nodeIds.add(id);
    return node.id;
  }

  for (const [statementIndex, statement] of statementsAfter.entries()) {
    const line = statement.trim();
    if (!line) continue;
    if (/^subgraph\b/i.test(line)) {
      const parsedGroup = parseSubgraphHeader(line, statementIndex + 1);
      const group = parsedGroup ? groupMap.get(parsedGroup.rawId) : undefined;
      if (group) {
        group.parentId = groupStack.at(-1)?.id;
        groupStack.push(group);
      }
      continue;
    }
    if (/^end\b/i.test(line)) {
      groupStack.pop();
      continue;
    }
    const directionMatch = /^direction\s+(TB|TD|BT|RL|LR)\b/i.exec(line);
    if (directionMatch) {
      const value = directionMatch[1]!.toUpperCase();
      const nextDirection: MermaidDirection =
        value === "TD" ? "TB" : (value as MermaidDirection);
      const currentGroup = groupStack.at(-1);
      if (currentGroup) currentGroup.direction = nextDirection;
      continue;
    }
    if (/^(?:linkStyle|click|accTitle|accDescr|classDef|class|style)\b/i.test(line))
      syntax?.directives.push(line);
    if (/^(?:linkStyle|click|accTitle|accDescr)\b/i.test(line)) continue;
    const classDefMatch = /^classDef\s+([A-Za-z0-9_-]+)\s+(.+)$/i.exec(line);
    if (classDefMatch) {
      classDefs.set(
        classDefMatch[1]!,
        parseStyleDeclarations(classDefMatch[2] ?? ""),
      );
      continue;
    }
    const classMatch =
      /^class\s+([A-Za-z0-9_.,\s-]+)\s+([A-Za-z0-9_-]+)$/i.exec(line);
    if (classMatch) {
      const ids = (classMatch[1] ?? "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      for (const rawId of ids)
        classAssignments.set(rawId, [
          ...(classAssignments.get(rawId) ?? []),
          classMatch[2]!,
        ]);
      continue;
    }
    const styleMatch = /^style\s+([A-Za-z0-9_.-]+)\s+(.+)$/i.exec(line);
    if (styleMatch) {
      const current = directStyles.get(styleMatch[1]!) ?? {};
      directStyles.set(styleMatch[1]!, {
        ...current,
        ...parseStyleDeclarations(styleMatch[2] ?? ""),
      });
      continue;
    }
    function readRef(start: number) {
      const ref = parseNodeRef(line, start);
      if (syntax && ref && !groupMap.has(ref.rawId)) {
        const declarations = syntax.declarations.get(ref.rawId) ?? new Set<string>();
        const text = line.slice(start, ref.next).trim();
        if (text !== ref.rawId) declarations.add(text);
        syntax.declarations.set(ref.rawId, declarations);
      }
      return ref;
    }
    let pos = 0;
    const first = readRef(pos);
    if (!first) return { error: `Unsupported Mermaid syntax: ${line}` };
    const firstId = referenceId(first);
    if (!firstId) return nodeLimit;
    let sources = [firstId];
    pos = first.next;
    while (pos < line.length) {
      while (pos < line.length && /\s/.test(line[pos]!)) pos++;
      if (pos >= line.length) break;
      if (line[pos] === "&") {
        pos++;
        const extra = readRef(pos);
        if (!extra)
          return { error: `Unsupported Mermaid node list in: ${line}` };
        const id = referenceId(extra);
        if (!id) return nodeLimit;
        sources.push(id);
        pos = extra.next;
        continue;
      }
      const link = parseLink(line, pos);
      if (!link) return { error: `Unsupported Mermaid syntax: ${line}` };
      const nativeLink = syntax && line.slice(pos, link.next).trim();
      pos = link.next;
      const target = readRef(pos);
      if (!target) return { error: `Unsupported Mermaid edge in: ${line}` };
      const targetId = referenceId(target);
      if (!targetId) return nodeLimit;
      const targets = [targetId];
      // Each target consumes one edge per source, including repeated IDs.
      const maxTargets = Math.floor((MAX_DIAGRAM_EDGES - edgeList.length) / sources.length);
      if (!maxTargets) return edgeLimit;
      pos = target.next;
      for (;;) {
        let next = pos;
        while (next < line.length && /\s/.test(line[next]!)) next++;
        if (line[next] !== "&") break;
        if (targets.length >= maxTargets) return edgeLimit;
        const extra = readRef(next + 1);
        if (!extra)
          return { error: `Unsupported Mermaid node list in: ${line}` };
        const id = referenceId(extra);
        if (!id) return nodeLimit;
        targets.push(id);
        pos = extra.next;
      }
      for (const sourceId of sources)
        for (const targetId of targets) {
          if (nativeLink) syntax?.links.push(nativeLink);
          edgeList.push({
            source: sourceId,
            target: targetId,
            label: link.label,
            type: link.type,
            style: link.style,
            arrow: link.arrow,
          });
        }
      sources = targets;
    }
  }

  const rawNodes = [...nodeMap.values()];
  if (syntax) for (const node of rawNodes) syntax.ids.set(node.id, node.rawId);
  for (const rawId of classAssignments.keys()) {
    const group = groupMap.get(rawId);
    if (group) {
      for (const name of classAssignments.get(rawId) ?? [])
        group.classes.add(name);
      continue;
    }
    if (!idMap.has(rawId)) continue;
    const node = nodeMap.get(idMap.get(rawId)!);
    if (node)
      for (const name of classAssignments.get(rawId) ?? [])
        node.classes.add(name);
  }
  for (const node of rawNodes) {
    const merged: StyleData = {};
    for (const className of node.classes)
      Object.assign(merged, classDefs.get(className));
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
    for (const className of group.classes)
      Object.assign(merged, classDefs.get(className));
    Object.assign(merged, directStyles.get(group.rawId));
    if (merged.fill) group.fill = merged.fill;
    if (merged.stroke) group.stroke = merged.stroke;
    if (merged.textColor) group.textColor = merged.textColor;
  }

  const dataFor = (node: RawNode) => ({
    label: node.label,
    kind: node.kind,
    ...(node.color ? { color: node.color } : {}),
    ...(node.fill ? { fill: node.fill } : {}),
    ...(node.stroke ? { stroke: node.stroke } : {}),
    ...(node.textColor ? { textColor: node.textColor } : {}),
  });
  const diagramNodes: Diagram["nodes"] = rawNodes.map((node) => ({
    id: node.id,
    position: { x: 0, y: 0 },
    data: dataFor(node),
  }));
  const diagramEdges: Diagram["edges"] = edgeList.map((edge, index) => ({
    id: `e${index + 1}`,
    source: edge.source,
    target: edge.target,
    ...(edge.label ? { label: edge.label } : {}),
    type: edge.type,
    style: edge.style,
    arrow: edge.arrow,
  }));
  const edges: MermaidFlowEdge[] = diagramEdges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    ...(edge.label ? { label: edge.label } : {}),
    type: edge.type,
    style: edge.style,
    arrow: edge.arrow,
  }));
  const baseGroups: MermaidFlowGroup[] = groupsInOrder.map((group) => ({
    id: group.id,
    label: group.label,
    nodeIds: [...group.nodeIds],
    position: { x: 0, y: 0 },
    width: 0,
    height: 0,
    ...(group.direction ? { direction: group.direction } : {}),
    ...(group.parentId ? { parentId: group.parentId } : {}),
    ...(group.fill ? { fill: group.fill } : {}),
    ...(group.stroke ? { stroke: group.stroke } : {}),
    ...(group.textColor ? { textColor: group.textColor } : {}),
  }));

  if (baseGroups.length) {
    const layout = layoutFlowWithGroups(
      { nodes: diagramNodes as MermaidFlowNode[], edges, groups: baseGroups },
      direction,
    );
    const positionedNodes: MermaidFlowNode[] = rawNodes.map((node) => ({
      id: node.id,
      position: layout.nodePositions.get(node.id) ?? { x: 0, y: 0 },
      data: dataFor(node),
    }));
    const groups: MermaidFlowGroup[] = baseGroups.map((group) => {
      const box = layout.groupPositions.get(group.id);
      return {
        ...group,
        position: { x: box?.x ?? 0, y: box?.y ?? 0 },
        width: box?.width ?? 0,
        height: box?.height ?? 0,
      };
    });
    return { nodes: positionedNodes, edges, groups, direction };
  }

  const laidOut = layoutDiagram(
    { version: 1, nodes: diagramNodes, edges: diagramEdges },
    direction === "LR" || direction === "RL" ? "horizontal" : "vertical",
  );
  const positions = new Map(
    laidOut.nodes.map((node) => [node.id, node.position]),
  );
  const positionedNodes: MermaidFlowNode[] = rawNodes.map((node) => {
    const position = positions.get(node.id) ?? { x: 0, y: 0 };
    return {
      id: node.id,
      position: {
        x: direction === "RL" ? -position.x : position.x,
        y: direction === "BT" ? -position.y : position.y,
      },
      data: dataFor(node),
    };
  });
  return { nodes: positionedNodes, edges, groups: [], direction };
}

function quotedLabel(value: string): string {
  const text = value.replace(/[&#"<>`\\%]/g, c => `#${c.charCodeAt(0)};`)
    .replace(/\r\n?|\n/g, "<br/>");
  return `"${text || " "}"`;
}

export function independentNodeSource(id: string, label: string): string {
  if (!/^[A-Za-z0-9_][A-Za-z0-9_-]{0,79}$/.test(id) ||
      /^(?:end|subgraph|flowchart|graph|click|linkStyle|accTitle|accDescr)\b/i.test(id))
    throw new Error("Invalid Mermaid node id.");
  return `${id}[${quotedLabel(label)}]`;
}

// Markdown addition layout detector only. Never gate rendering on this result.
export function mermaidRenderSource(flow: MermaidFlow, preview: false) {
  if (preview !== false) return undefined;
  const generated = sourceToMermaidFlow(flow.source).state;
  if (!generated) return undefined;
  const canonical = mermaidFlowSchema.safeParse(generated);
  const stored = mermaidFlowSchema.safeParse(flow);
  if (!canonical.success || !stored.success) return undefined;
  const base = normalizeLegacyEdgeTypes(canonical.data);
  const saved = normalizeLegacyEdgeTypes(stored.data);
  const originals = new Map(base.nodes.map(node => [node.id, node]));
  if (flow.nodes.length !== base.nodes.length ||
    flow.nodes.some(({id, position, offset}) => {
      const prior = originals.get(id)?.position;
      return offset?.x || offset?.y || prior?.x !== position.x || prior.y !== position.y;
    }) || JSON.stringify(saved.groups) !== JSON.stringify(base.groups) ||
    JSON.stringify(saved.edges) !== JSON.stringify(base.edges)) return undefined;

  return flow.source;
}

function nativeLabel(value: string) {
  const wrapped = value.length > 1 && value.startsWith("`") && value.endsWith("`");
  const quoted = quotedLabel(wrapped ? value.slice(1, -1) : value);
  return wrapped || value.includes("**") ? '"`' + quoted.slice(1, -1) + '`"' : quoted;
}

function nativeLink(edge: MermaidFlowEdge) {
  const dashed = edge.style === "dashed" || edge.style === "dotted";
  const head = edge.arrow === "both" ? "<" : "";
  const line = edge.arrow === "none" ? (dashed ? "-.-" : "---") : (dashed ? "-.->" : "-->");
  const label = edge.label ? `|${nativeLabel(edge.label).replaceAll("|", "#124;")}|` : "";
  return head + line + label;
}

// Keep the original source and note identity independent of render-only edits.
export function nativeFlowSource(flow: MermaidFlow): string {
  const syntax = new FlowSyntax();
  const base = parseMermaidFlow(flow.source, syntax);
  if ("error" in base) return flow.source;
  const originals = new Map(base.nodes.map(node => [node.id, node]));
  const nodes = new Set(flow.nodes.map(node => node.id));
  const raw = (id: string) => syntax.ids.get(id) ?? id;
  const priorEdges = new Map(base.edges.map((edge, index) => [edge.id, { edge, index }]));
  const changed = (edge: MermaidFlowEdge, prior: MermaidFlowEdge) =>
    edge.source !== prior.source || edge.target !== prior.target ||
    (edge.label ?? "") !== (prior.label ?? "") ||
    (edge.arrow !== undefined && edge.arrow !== prior.arrow) ||
    (edge.style !== undefined && edge.style !== prior.style);
  const rebuild = base.nodes.some(node => !nodes.has(node.id)) ||
    base.edges.some((prior, i) => {
      const edge = flow.edges[i];
      return !edge || changed(edge, prior) || edge.animated || edge.type === "straight";
    });
  const lines = [flow.source || "flowchart TB"];
  const directives: string[] = [];
  if (rebuild) {
    const header = /^\s*(?:flowchart|graph)\b[^;\n]*/im.exec(flow.source);
    if (!header) return flow.source;
    lines[0] = flow.source.slice(0, header.index + header[0].length);
    const remaining = new Set(nodes);
    function declare(id: string) {
      if (!remaining.delete(id)) return;
      const declarations = syntax.declarations.get(raw(id));
      if (declarations?.size) lines.push(...declarations);
      else lines.push(raw(id));
    }
    const children = new Map<string | undefined, MermaidFlowGroup[]>();
    for (const group of flow.groups ?? base.groups) {
      const siblings = children.get(group.parentId) ?? [];
      siblings.push(group);
      children.set(group.parentId, siblings);
    }
    function scope(parent?: string) {
      for (const group of children.get(parent) ?? []) {
        lines.push(syntax.headers.get(group.id) ?? `subgraph ${group.id}[${nativeLabel(group.label)}]`);
        if (group.direction) lines.push(`direction ${group.direction}`);
        scope(group.id);
        group.nodeIds.forEach(declare);
        lines.push("end");
      }
    }
    scope();
    remaining.forEach(declare);
    const indices = new Map(flow.edges.map((edge, i) => [edge.id, i]));
    const retained = new Set([...nodes, ...base.groups.map(g => g.id)].map(raw));
    for (const directive of syntax.directives) {
      const link = /^linkStyle\s+([\d,]+)\s+(.+)$/i.exec(directive);
      const target = /^(style|click|class)\s+([\w.,-]+)\s+(.+)$/i.exec(directive);
      if (link) {
        const next = link[1]!.split(",").map(i => indices.get(`e${Number(i) + 1}`))
          .filter(i => i !== undefined);
        if (next.length) directives.push(`linkStyle ${next.join(",")} ${link[2]}`);
      } else if (target) {
        const ids = target[2]!.split(",").filter(id => retained.has(id));
        if (ids.length) directives.push(`${target[1]} ${ids.join(",")} ${target[3]}`);
      } else directives.push(directive);
    }
  }
  for (const node of flow.nodes) {
    const id = raw(node.id);
    const data = node.data;
    const original: Partial<MermaidFlowNode["data"]> = originals.get(node.id)?.data ?? {};
    if (data.label !== original.label || data.kind !== original.kind) {
      const shape = SHAPE_DELIMITERS.find(s => s.kind === data.kind && s.open !== "(((")
        ?? (data.kind === "end" ? {open:"([", close:"])"} : {open:"[", close:"]"});
      lines.push(`${id}${shape.open}${nativeLabel(data.label)}${shape.close}`);
    }
    const styles: string[] = [];
    if (data.fill !== original.fill || data.color !== original.color) {
      const fill = data.fill ?? MERMAID_COLORS.find(c => c.value === data.color)?.swatch;
      if (fill) styles.push(`fill:${fill}`);
    }
    if (data.stroke && data.stroke !== original.stroke) styles.push(`stroke:${data.stroke}`);
    if (data.textColor && data.textColor !== original.textColor) styles.push(`color:${data.textColor}`);
    if (data.fontSize) styles.push(`font-size:${{sm:12,md:16,lg:20}[data.fontSize]}px`);
    if (data.align) styles.push(`text-align:${data.align}`);
    if (styles.length) directives.push(`style ${id} ${styles.join(",")}`);
  }
  flow.edges.forEach((edge, index) => {
    const prior = priorEdges.get(edge.id);
    if (rebuild || index >= base.edges.length) {
      const original = prior && !changed(edge, prior.edge) && syntax.links[prior.index];
      const reverse = !original && edge.arrow === "start";
      const from = raw(reverse ? edge.target : edge.source);
      const to = raw(reverse ? edge.source : edge.target);
      lines.push(`${from} ${edge.id}@${original || nativeLink(edge)} ${to}`);
    }
    const stroke = edge.stroke ?? MERMAID_COLORS.find(c => c.value === edge.color)?.stroke;
    const css = stroke ? [`stroke:${stroke}`] : [];
    if (edge.style === "dotted") css.push("stroke-dasharray:2 4");
    if (edge.style === "dashed" && prior?.edge.style !== "dashed") css.push("stroke-dasharray:6 4");
    if (css.length) directives.push(`linkStyle ${index} ${css.join(",")}`);
    if (edge.animated || edge.type === "straight") {
      const options = [edge.animated && "animate: true", edge.type === "straight" && "curve: linear"];
      directives.push(`${edge.id}@{ ${options.filter(Boolean).join(", ")} }`);
    }
  });
  return [...lines, ...directives].join("\n");
}

// Canvas edits are stored separately and may not exist in the source.
export function prefersMermaidSource(flow: MermaidFlow): boolean {
  if (!flow.source.trim()) return false;
  const generated = sourceToMermaidFlow(flow.source).state;
  if (!generated) return false;
  // Normalize property order and omitted optional values through the storage schema.
  const canonical = mermaidFlowSchema.safeParse(generated);
  const stored = mermaidFlowSchema.safeParse(flow);
  return (
    canonical.success &&
    stored.success &&
    (["nodes", "edges", "groups"] as const).every(
      (field) =>
        JSON.stringify(canonical.data[field]) ===
        JSON.stringify(stored.data[field]),
    )
  );
}

export function sourceToMermaidFlow(
  source: string,
  previous?: MermaidFlow,
): { state: MermaidFlow; error?: never } | { state?: never; error: string } {
  const parsed = parseMermaidFlow(source);
  if ("error" in parsed) return { error: parsed.error };
  const previousNodes = new Map(previous?.nodes.map((node) => [node.id, node]));
  const groupedNodeIds = new Set(
    parsed.groups.flatMap((group) => group.nodeIds),
  );
  const nodes: MermaidFlowNode[] = parsed.nodes.map((node) => {
    const prior = previousNodes.get(node.id);
    return {
      ...node,
      ...(prior?.offset ? { offset: prior.offset } : {}),
      position: prior && (prior.offset || !groupedNodeIds.has(node.id))
        ? prior.position : node.position,
      data: {
        ...node.data,
        ...(node.data.color
          ? {}
          : prior?.data.color
            ? { color: prior.data.color }
            : {}),
        ...(node.data.fill
          ? {}
          : prior?.data.fill
            ? { fill: prior.data.fill }
            : {}),
        ...(node.data.stroke
          ? {}
          : prior?.data.stroke
            ? { stroke: prior.data.stroke }
            : {}),
        ...(node.data.textColor
          ? {}
          : prior?.data.textColor
            ? { textColor: prior.data.textColor }
            : {}),
        ...(prior?.data.align ? { align: prior.data.align } : {}),
        ...(prior?.data.fontSize ? { fontSize: prior.data.fontSize } : {}),
        ...(prior?.data.locked ? { locked: true } : {}),
      },
    };
  });
  return {
    state: {
      version: 1,
      source,
      nodes,
      edges: parsed.edges,
      ...(previous
        ? { diagramKey: previous.diagramKey ?? mermaidDiagramKey(previous.source) }
        : {}),
      ...(parsed.groups.length ? { groups: parsed.groups } : {}),
      ...(previous?.theme ? { theme: previous.theme } : {}),
    },
  };
}

export function mermaidFlowError(code: string): string | null {
  const parsed = parseMermaidFlowDocument(code);
  return parsed.error ?? null;
}

export function mermaidDirection(source: string): MermaidDirection {
  const match = /(?:flowchart|graph)\s+(TB|TD|BT|RL|LR)\b/i.exec(source);
  const value = (match?.[1] ?? "TB").toUpperCase();
  const normalized = value === "TD" ? "TB" : value;
  return (MERMAID_DIRECTIONS as readonly string[]).includes(normalized)
    ? (normalized as MermaidDirection)
    : "TB";
}

export function withMermaidDirection(
  source: string,
  direction: MermaidDirection,
): string {
  const pattern = /(flowchart|graph)(\s+)(TB|TD|BT|RL|LR)\b/i;
  if (pattern.test(source))
    return source.replace(
      pattern,
      (_, kind: string, space: string) => `${kind}${space || " "}${direction}`,
    );
  return source.replace(/(flowchart|graph)\b/i, `$1 ${direction}`);
}

/** Mermaid's layout engine request, read from a `%%{init}%%` directive. */
export function mermaidLayout(source: string): MermaidLayout {
  return /"defaultRenderer"\s*:\s*"elk[\w.]*"/i.test(source) ||
    /defaultRenderer\s*:\s*['"]?elk[\w.]*/i.test(source)
    ? "elk"
    : "dagre";
}

/** Keep the layout engine in the source so standard Mermaid readers agree. */
export function withMermaidLayout(
  source: string,
  layout: MermaidLayout,
): string {
  const blocks = /^%%\{\s*init\s*:[\s\S]*?\}%%\s*$\r?\n?/gm;
  // Merge every directive into one block: Mermaid honours a single init.
  const merged: Record<string, unknown> = {};
  const body = source.replace(blocks, (block) => {
    try {
      const config = JSON.parse(
        block.replace(/^%%\{\s*init\s*:\s*/, "").replace(/\}%%\s*$/, ""),
      ) as Record<string, unknown>;
      for (const [key, value] of Object.entries(config ?? {})) {
        const prior = merged[key];
        merged[key] =
          value && typeof value === "object" && prior && typeof prior === "object"
            ? { ...(prior as object), ...(value as object) }
            : value;
      }
    } catch {
      // Leave unparsable directives out rather than corrupting the source.
    }
    return "";
  });
  const flowchart = merged.flowchart as Record<string, unknown> | undefined;
  if (flowchart) {
    delete flowchart.defaultRenderer;
    if (!Object.keys(flowchart).length) delete merged.flowchart;
  }
  if (layout === "elk")
    merged.flowchart = { ...(merged.flowchart as object), defaultRenderer: "elk" };
  const directive = Object.keys(merged).length
    ? `%%{init: ${JSON.stringify(merged)}}%%\n`
    : "";
  return `${directive}${body.trimStart()}`;
}

export function relayoutMermaidFlow(
  state: MermaidFlow,
  direction: MermaidDirection = mermaidDirection(state.source),
): MermaidFlow {
  if (!state.nodes.length) return state;
  const source = withMermaidDirection(state.source, direction);
  if (state.groups?.length) {
    const layout = layoutFlowWithGroups(
      { nodes: state.nodes, edges: state.edges, groups: state.groups },
      direction,
    );
    return {
      ...state,
      source,
      nodes: state.nodes.map((node) => {
        if (node.data.locked) return node;
        return {
          ...node,
          position: layout.nodePositions.get(node.id) ?? node.position,
        };
      }),
      groups: state.groups.map((group) => {
        const box = layout.groupPositions.get(group.id);
        return box
          ? {
              ...group,
              position: { x: box.x, y: box.y },
              width: box.width,
              height: box.height,
            }
          : group;
      }),
    };
  }
  const diagramNodes: Diagram["nodes"] = state.nodes.map((node) => ({
    id: node.id,
    position: node.position,
    data: { label: node.data.label, kind: node.data.kind },
  }));
  const diagramEdges: Diagram["edges"] = state.edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
  }));
  const laidOut = layoutDiagram(
    { version: 1, nodes: diagramNodes, edges: diagramEdges },
    direction === "LR" || direction === "RL" ? "horizontal" : "vertical",
  );
  const positions = new Map(
    laidOut.nodes.map((node) => [node.id, node.position]),
  );
  return {
    ...state,
    source,
    nodes: state.nodes.map((node) => {
      if (node.data.locked) return node;
      const position = positions.get(node.id) ?? node.position;
      return {
        ...node,
        position: {
          x: direction === "RL" ? -position.x : position.x,
          y: direction === "BT" ? -position.y : position.y,
        },
      };
    }),
  };
}

export function alignMermaidNodes(
  nodes: MermaidFlowNode[],
  selectedIds: Iterable<string>,
  mode: "left" | "center" | "right" | "top" | "middle" | "bottom",
): MermaidFlowNode[] {
  const ids = new Set(selectedIds);
  const selected = nodes.filter((node) => ids.has(node.id));
  if (selected.length < 2) return nodes;
  const xs = selected.map((node) => node.position.x),
    ys = selected.map((node) => node.position.y);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys);
  const targetX =
    mode === "left"
      ? minX
      : mode === "right"
        ? maxX
        : Math.round((minX + maxX) / 2);
  const targetY =
    mode === "top"
      ? minY
      : mode === "bottom"
        ? maxY
        : Math.round((minY + maxY) / 2);
  return nodes.map((node) =>
    !ids.has(node.id)
      ? node
      : {
          ...node,
          position: {
            x:
              mode === "left" || mode === "center" || mode === "right"
                ? targetX
                : node.position.x,
            y:
              mode === "top" || mode === "middle" || mode === "bottom"
                ? targetY
                : node.position.y,
          },
        },
  );
}

export function distributeMermaidNodes(
  nodes: MermaidFlowNode[],
  selectedIds: Iterable<string>,
  axis: "horizontal" | "vertical",
): MermaidFlowNode[] {
  const ids = new Set(selectedIds);
  const selected = nodes.filter((node) => ids.has(node.id));
  if (selected.length < 3) return nodes;
  const sorted = [...selected].sort((a, b) =>
    axis === "horizontal"
      ? a.position.x - b.position.x
      : a.position.y - b.position.y,
  );
  const start =
    axis === "horizontal" ? sorted[0]!.position.x : sorted[0]!.position.y;
  const end =
    axis === "horizontal"
      ? sorted.at(-1)!.position.x
      : sorted.at(-1)!.position.y;
  const step = (end - start) / (sorted.length - 1);
  const nextPositions = new Map(
    sorted.map((node, index) => [node.id, Math.round(start + step * index)]),
  );
  return nodes.map((node) =>
    !nextPositions.has(node.id)
      ? node
      : {
          ...node,
          position:
            axis === "horizontal"
              ? { ...node.position, x: nextPositions.get(node.id)! }
              : { ...node.position, y: nextPositions.get(node.id)! },
        },
  );
}
