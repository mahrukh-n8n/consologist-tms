"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  ReactFlow,
  Background,
  Controls,
  type Edge,
  type ReactFlowInstance,
  type NodeChangeset,
  type EdgeChangeset,
  type Connection,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Activity,
  AlignCenter,
  AlignHorizontalDistributeCenter,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignLeft,
  AlignRight,
  AlignVerticalDistributeCenter,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  BringToFront,
  ChevronDown,
  Circle,
  CircleStop,
  Code2,
  Copy,
  Database,
  Diamond,
  FileDown,
  Hexagon,
  LayoutGrid,
  Lock,
  Maximize2,
  Minimize2,
  Minus,
  Play,
  Plus,
  RectangleEllipsis,
  RectangleHorizontal,
  Search,
  SendToBack,
  Square,
  StickyNote,
  Trash2,
  Type,
  Unlock,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { insertFlowNode, reconnectFlow, type Insertion } from "@/lib/documents/mermaid-topology";
import { ConnectionTools } from "./mermaid-connection-tools";
import { useChartNotes } from "./mermaid-flow-canvas";
import { MermaidFocus } from "./mermaid-focus";
import { MermaidSearchBar } from "./mermaid-search";
import { mermaidSearchItems, type MermaidSearchItem } from "@/lib/documents/mermaid-search";
import { useFlowSurface, surfaceEdges } from "./mermaid-flow-surface";
import { PreviewImage } from "./mermaid-preview";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { notify } from "@/lib/notifications/client";
import { MAX_DIAGRAM_EDGES, MAX_DIAGRAM_NODES } from "@/lib/documents/diagrams";
import {
  MAX_MERMAID_SOURCE,
  MERMAID_THEMES,
  MERMAID_COLORS as COLORS,
  MERMAID_DIRECTIONS,
  MERMAID_LAYOUTS,
  mermaidLayout,
  withMermaidLayout,
  type MermaidLayout,
  alignMermaidNodes,
  distributeMermaidNodes,
  mermaidDirection,
  relayoutMermaidFlow,
  sourceToMermaidFlow,
  withMermaidDirection,
  type MermaidDirection,
  type MermaidFlow,
  type MermaidFlowNode,
  type MermaidTheme,
} from "@/lib/documents/mermaid-flow";
import {

  mermaidFlowToReactFlow,
  mermaidNodeTypes,
  type MermaidCanvasNode,
  type MermaidFlowNode as FlowNode,
} from "./mermaid-flow-nodes";


const THEME_LABELS: Record<MermaidTheme, string> = {
  default: "Default",
  neutral: "Neutral",
  forest: "Forest",
  dark: "Dark",
  redux: "Redux Color",
};
const DIRECTION_LABELS: Record<MermaidDirection, string> = {
  TB: "Top to bottom",
  LR: "Left to right",
  BT: "Bottom to top",
  RL: "Right to left",
};
const LAYOUT_LABELS: Record<MermaidLayout, string> = {
  dagre: "Dagre · wide",
  elk: "ELK · compact",
};
const SHAPES: {
  value: MermaidFlowNode["data"]["kind"];
  label: string;
  icon: typeof Play;
}[] = [
  { value: "start", label: "Start / stadium", icon: Play },
  { value: "process", label: "Process", icon: Square },
  { value: "decision", label: "Decision", icon: Diamond },
  { value: "data", label: "Data", icon: RectangleHorizontal },
  { value: "database", label: "Database", icon: Database },
  { value: "circle", label: "Circle", icon: Circle },
  { value: "hexagon", label: "Hexagon", icon: Hexagon },
  { value: "subroutine", label: "Subroutine", icon: RectangleEllipsis },
  { value: "end", label: "End", icon: CircleStop },
  { value: "note", label: "Note", icon: StickyNote },
  { value: "text", label: "Text", icon: Type },
];
const ALIGN_OPTIONS = [
  {
    value: "left",
    label: "Align nodes left",
    icon: AlignHorizontalJustifyStart,
  },
  {
    value: "center",
    label: "Align nodes center",
    icon: AlignHorizontalJustifyCenter,
  },
  {
    value: "right",
    label: "Align nodes right",
    icon: AlignHorizontalJustifyEnd,
  },
  { value: "top", label: "Align nodes top", icon: AlignVerticalJustifyStart },
  {
    value: "middle",
    label: "Align nodes middle",
    icon: AlignVerticalJustifyCenter,
  },
  {
    value: "bottom",
    label: "Align nodes bottom",
    icon: AlignVerticalJustifyEnd,
  },
] as const;
const EDGE_TYPE_OPTIONS = [
  { value: "default", label: "Curved" },
  { value: "straight", label: "Straight" },
  { value: "step", label: "Step" },
  { value: "smoothstep", label: "Smooth" },
] as const;
const EDGE_STYLE_OPTIONS = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
  { value: "dotted", label: "Dotted" },
] as const;
const ARROW_OPTIONS = [
  { value: "end", label: "Arrow at end", icon: ArrowRight },
  { value: "start", label: "Arrow at start", icon: ArrowLeft },
  { value: "both", label: "Arrows on both ends", icon: ArrowLeftRight },
  { value: "none", label: "No arrows", icon: Minus },
] as const;
const SNIPPETS: { label: string; source: string }[] = [
  {
    label: "Basic flowchart",
    source:
      "flowchart TD\n  A[Start] --> B[Process]\n  B --> C{Decision}\n  C -->|Yes| D[Finish]\n  C -->|No| B",
  },
  {
    label: "Styled colors",
    source:
      "flowchart LR\n  A[Input] --> B[Review] --> C[Publish]\n  style A fill:#E1BEE7,stroke:#8E24AA,color:#311B92\n  style B fill:#FFCDD2,stroke:#E53935,color:#B71C1C\n  style C fill:#C8E6C9,stroke:#43A047,color:#1B5E20",
  },
  {
    label: "Decision flow",
    source:
      "flowchart TD\n  Start([Start]) --> Check{Approved?}\n  Check -->|Yes| Done([Done])\n  Check -->|No| Revise[Revise]\n  Revise --> Check",
  },
  {
    label: "Database flow",
    source:
      "flowchart LR\n  User[User] --> API[API]\n  API --> DB[(Database)]\n  API --> Cache[Cache]",
  },
];
const PALETTE_HEX: Record<string, string> = Object.fromEntries(
  COLORS.map((color) => [color.value, color.swatch]),
);
const STROKE_HEX: Record<string, string> = Object.fromEntries(
  COLORS.map((color) => [color.value, color.stroke]),
);

function defaultKindColor(
  kind: MermaidFlowNode["data"]["kind"],
): NonNullable<MermaidFlowNode["data"]["color"]> {
  if (kind === "start") return "green";
  if (kind === "end") return "red";
  if (kind === "decision") return "blue";
  if (kind === "note") return "amber";
  if (kind === "data") return "teal";
  if (kind === "database") return "purple";
  if (kind === "hexagon") return "pink";
  if (kind === "circle") return "orange";
  if (kind === "subroutine") return "gray";
  return "slate";
}

function normalizeHex(value: string | undefined, fallback: string) {
  if (!value) return fallback;
  const trimmed = value.trim();
  const short = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
  if (short)
    return `#${short[1]!
      .split("")
      .map((char) => char + char)
      .join("")}`;
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  const named =
    PALETTE_HEX[trimmed.toLowerCase()] ?? STROKE_HEX[trimmed.toLowerCase()];
  return named ?? fallback;
}

function nodeFillHex(data: MermaidFlowNode["data"]) {
  return normalizeHex(
    data.fill,
    PALETTE_HEX[data.color ?? defaultKindColor(data.kind)] ?? "#94a3b8",
  );
}
function nodeStrokeHex(data: MermaidFlowNode["data"]) {
  return normalizeHex(
    data.stroke,
    STROKE_HEX[data.color ?? defaultKindColor(data.kind)] ?? "#64748b",
  );
}

function nextEdgeId(edges: { id: string }[]) {
  const ids = new Set(edges.map((edge) => edge.id));
  let index = 1;
  while (ids.has(`e${index}`)) index++;
  return `e${index}`;
}

function nextNodeId(nodes: { id: string }[]) {
  const ids = new Set(nodes.map((node) => node.id));
  let index = 1;
  while (ids.has(`n${index}`)) index++;
  return `n${index}`;
}

function Menu({
  label,
  children,
  ariaLabel,
}: {
  label: ReactNode;
  children: (close: () => void) => ReactNode;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {label}
        <ChevronDown />
      </Button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="diagram-menu absolute left-0 top-full z-30 mt-1 min-w-44 rounded-md border border-border bg-popover p-1 text-sm text-popover-foreground shadow-lg">
            {children(() => setOpen(false))}
          </div>
        </>
      )}
    </div>
  );
}

function LabelField({ value, rename, labelRef, locked }: {
  value: string;
  rename: (label: string) => void;
  labelRef?: React.Ref<HTMLTextAreaElement>;
  locked?: boolean;
}) {
  // Keep typing local: renaming serializes the document and redraws Mermaid.
  const [draft, setDraft] = useState<string | null>(null);
  const field = {
    value: draft ?? value,
    maxLength: 200,
    onBlur: () => {
      if (draft !== null && draft !== value && !locked) rename(draft);
      setDraft(null);
    },
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setDraft(event.currentTarget.value);
    },
  };
  return labelRef ? (
    <Textarea
      {...field}
      ref={labelRef}
      disabled={locked}
      className="nodrag nowheel min-h-16 min-w-44 flex-1 py-1.5 text-sm"
      rows={2}
      aria-label="Node label"
    />
  ) : (
    <Input
      {...field}
      compact
      className="nodrag nowheel min-w-36 flex-1"
      aria-label="Connection label"
      onKeyDown={(event) => {
        if (event.key === "Enter") event.preventDefault();
      }}
    />
  );
}

export default function MermaidFlowEditor({
  state,
  onChange: saveFlow,
}: {
  state: MermaidFlow;
  onChange: (state: MermaidFlow) => void;
}) {
  const flowId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [flow, setFlow] = useState(() => mermaidFlowToReactFlow(state));
  const [expanded, setExpanded] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [autoUpdate, setAutoUpdate] = useState(true);
  const [draftSource, setDraftSource] = useState(state.source);
  const [codeCollapsed, setCodeCollapsed] = useState(true);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const instance = useRef<ReactFlowInstance<MermaidCanvasNode, Edge> | null>(
    null,
  );
  const canvasRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  if (flow.state !== state) setFlow(mermaidFlowToReactFlow(state, flow));
  const notes = useChartNotes(state.source, expanded, () => setExpanded(false), state, flow);
  const searchItems = useMemo(() => mermaidSearchItems(state), [state]);
  function selectSearchItem(item: MermaidSearchItem | null) {
    if (!item) {
      setFlow((current) => ({
        ...current,
        nodes: current.nodes.map((node) => ({ ...node, selected: false })),
        edges: current.edges.map((edge) => ({ ...edge, selected: false })),
      }));
      return;
    }
    setFlow((current) => ({
      ...current,
      nodes: current.nodes.map((node) => ({
        ...node,
        selected: item.type !== "edge" && node.id === item.id,
      })),
      edges: current.edges.map((edge) => ({
        ...edge,
        selected: item.type === "edge" && edge.id === item.id,
      })),
    }));
    const edge =
      item.type === "edge"
        ? state.edges.find((candidate) => candidate.id === item.id)
        : undefined;
    if (edge) {
      void instance.current?.fitView({
        nodes: [{ id: edge.source }, { id: edge.target }],
        padding: 0.6,
        maxZoom: 1.5,
        duration: 250,
      });
    } else {
      void instance.current?.fitView({
        nodes: [{ id: item.id }],
        padding: 0.8,
        maxZoom: 1.5,
        duration: 250,
      });
    }
  }
  function onChange(next: MermaidFlow) {
    // Keep the original anchor even when source edits discard the previous layout.
    saveFlow({ ...next, diagramKey: notes.diagramKey });
  }
  const surface = useFlowSurface(state, notes.view?.nodes ?? flow.nodes, notes.view?.edges ?? flow.edges);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      void instance.current?.fitView({ padding: 0.15, maxZoom: 1 });
    });
    return () => cancelAnimationFrame(frame);
  }, [expanded]);

  useEffect(() => {
    if (!expanded) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector("[data-note-removal]")) return;
      event.preventDefault();
      event.stopPropagation();
      setExpanded(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [expanded]);

  const selectedNodes = flow.nodes.filter(
    (node): node is FlowNode =>
      node.type === "diagram" && node.selected === true,
  );
  const selectedEdges = flow.edges.filter((edge) => edge.selected);
  const singleNode =
    selectedNodes.length === 1 && selectedEdges.length === 0
      ? selectedNodes[0]
      : undefined;
  const singleEdge =
    selectedEdges.length === 1 && selectedNodes.length === 0
      ? selectedEdges[0]
      : undefined;
  const singleEdgeData = singleEdge
    ? state.edges.find((edge) => edge.id === singleEdge.id)
    : undefined;
  const selectableSelectedNodes = selectedNodes.filter(
    (node) => !node.data.locked,
  );
  const allSelectedLocked =
    selectedNodes.length > 0 && selectedNodes.every((node) => node.data.locked);
  const singleNodeData = singleNode
    ? state.nodes.find((node) => node.id === singleNode.id)?.data
    : undefined;
  const selectedKind =
    selectableSelectedNodes.length &&
    selectableSelectedNodes.every(
      (node) => node.data.kind === selectableSelectedNodes[0]!.data.kind,
    )
      ? selectableSelectedNodes[0]!.data.kind
      : undefined;
  const selectedAlign =
    selectableSelectedNodes.length &&
    selectableSelectedNodes.every(
      (node) =>
        (node.data.align ?? "center") ===
        (selectableSelectedNodes[0]!.data.align ?? "center"),
    )
      ? (selectableSelectedNodes[0]!.data.align ?? "center")
      : undefined;
  const selectedFontSize =
    selectableSelectedNodes.length &&
    selectableSelectedNodes.every(
      (node) =>
        (node.data.fontSize ?? "md") ===
        (selectableSelectedNodes[0]!.data.fontSize ?? "md"),
    )
      ? (selectableSelectedNodes[0]!.data.fontSize ?? "md")
      : undefined;
  const sourceValue = autoUpdate ? state.source : draftSource;
  const lineCount = sourceValue.split("\n").length;
  const theme = state.theme ?? "default";
  const direction = mermaidDirection(state.source);
  const layout = mermaidLayout(state.source);
  const route = singleEdgeData && surface.edges.find(edge => edge.id === singleEdgeData.id)?.data;
  const editableLink = singleEdgeData && [singleEdgeData.source, singleEdgeData.target].every(
    id => state.nodes.some(node => node.id === id && !node.data.locked),
  );
  const pendingNode = useRef<string | null>(null);
  useEffect(() => {
    const id = pendingNode.current;
    if (!id || !state.nodes.some(node => node.id === id)) return;
    pendingNode.current = null;
    setFlow(current => ({
      ...current,
      nodes: current.nodes.map(node => ({ ...node, selected: node.id === id })),
      edges: current.edges.map(edge => ({ ...edge, selected: false })),
    }));
    requestAnimationFrame(() => labelRef.current?.select());
  }, [state]);

  function addNode(at?: Insertion) {
    const result = insertFlowNode(state, at);
    if (!result) {
      notify.error("Cannot add node", `Check locks and diagram limits (${MAX_DIAGRAM_NODES} nodes, ${MAX_DIAGRAM_EDGES} connections).`);
      return;
    }
    notes.clearEntity();
    pendingNode.current = result.id;
    onChange(result.next);
  }

  function changeNodes(changes: NodeChangeset<MermaidCanvasNode>) {
    setFlow((current) => ({
      ...current,
      nodes: changes.applyTo(current.nodes),
    }));
    const positions = new Map(
      changes
        .getByType("position")
        .flatMap((change) =>
          change.position && !change.dragging
            ? [[change.id, change.position] as const]
            : [],
        ),
    );
    savePositions(positions);
  }

  function savePositions(positions: Map<string, MermaidFlowNode["position"]>) {
    const boxes = surface.boxes;
    if (!boxes || !positions.size) return;
    const nodes = state.nodes.map((node) => {
      const target = positions.get(node.id);
      const box = boxes.get(node.id);
      if (!target || !box || node.data.locked) return node;
      // Measured boxes already include the saved translation.
      const dx = target.x - box.x;
      const dy = target.y - box.y;
      if (!dx && !dy) return node;
      const x = (node.offset?.x ?? 0) + dx;
      const y = (node.offset?.y ?? 0) + dy;
      return { ...node, offset: x || y ? { x, y } : undefined };
    });
    if (nodes.some((node, i) => node !== state.nodes[i])) onChange({ ...state, nodes });
  }

  function changeEdges(changes: EdgeChangeset<Edge>) {
    setFlow((current) => ({
      ...current,
      edges: changes.applyTo(current.edges),
    }));
  }

  function connect(connection: Connection) {
    if (!connection.source || !connection.target || state.edges.length >= MAX_DIAGRAM_EDGES)
      return;
    if (
      !state.nodes.some((node) => node.id === connection.source) ||
      !state.nodes.some((node) => node.id === connection.target)
    )
      return;
    onChange({
      ...state,
      edges: [
        ...state.edges,
        {
          id: nextEdgeId(state.edges),
          source: connection.source,
          target: connection.target,
          type: "step",
          arrow: "end",
        },
      ],
    });
  }

  function changeSource(value: string) {
    const parsed = sourceToMermaidFlow(value, state);
    if (!parsed.state) {
      setParseError(parsed.error ?? "Invalid Mermaid syntax.");
      onChange({ ...state, source: value });
      return;
    }
    setParseError(null);
    onChange({ ...parsed.state, theme: state.theme });
  }

  function toggleAutoUpdate() {
    if (autoUpdate) {
      setAutoUpdate(false);
      setDraftSource(state.source);
    } else {
      setAutoUpdate(true);
      if (draftSource !== state.source) changeSource(draftSource);
    }
  }

  function applyDraft() {
    changeSource(draftSource);
  }

  function applySnippet(source: string) {
    setDraftSource(source);
    changeSource(source);
  }

  function rename(label: string) {
    if (singleNode) {
      onChange({
        ...state,
        nodes: state.nodes.map((node) =>
          node.id === singleNode.id
            ? { ...node, data: { ...node.data, label } }
            : node,
        ),
      });
    } else if (singleEdge) {
      onChange({
        ...state,
        edges: state.edges.map((edge) =>
          edge.id === singleEdge.id
            ? { ...edge, label: label || undefined }
            : edge,
        ),
      });
    }
  }

  function updateSelectedNodes(patch: Partial<MermaidFlowNode["data"]>) {
    const ids = new Set(selectableSelectedNodes.map((node) => node.id));
    if (!ids.size) return;
    onChange({
      ...state,
      nodes: state.nodes.map((node) =>
        ids.has(node.id) ? { ...node, data: { ...node.data, ...patch } } : node,
      ),
    });
  }

  function setPaletteColor(
    color: NonNullable<MermaidFlowNode["data"]["color"]>,
  ) {
    const ids = new Set(selectableSelectedNodes.map((node) => node.id));
    if (!ids.size) return;
    onChange({
      ...state,
      nodes: state.nodes.map((node) =>
        ids.has(node.id)
          ? { ...node, data: { ...node.data, color, fill: undefined } }
          : node,
      ),
    });
  }

  function updateSelectedEdge(
    patch: Partial<
      Pick<
        NonNullable<typeof singleEdgeData>,
        "type" | "style" | "arrow" | "color" | "stroke" | "animated"
      >
    >,
  ) {
    if (!singleEdge) return;
    onChange({
      ...state,
      edges: state.edges.map((edge) =>
        edge.id === singleEdge.id ? { ...edge, ...patch } : edge,
      ),
    });
  }

  function arrange(mode: Parameters<typeof alignMermaidNodes>[2] | "horizontal" | "vertical") {
    const ids = new Set(selectableSelectedNodes.map((node) => node.id));
    const measured = state.nodes.flatMap((node) => {
      const box = surface.boxes?.get(node.id);
      return box && ids.has(node.id) ? [{ ...node, position: { x: box.x, y: box.y } }] : [];
    });
    const arranged = mode === "horizontal" || mode === "vertical"
      ? distributeMermaidNodes(measured, ids, mode)
      : alignMermaidNodes(measured, ids, mode);
    savePositions(new Map(arranged.map((node) => [node.id, node.position])));
  }

  function duplicateSelected() {
    if (!selectableSelectedNodes.length) return;
    const ids = new Set(selectableSelectedNodes.map((node) => node.id));
    const copiedEdges = state.edges.filter(edge => ids.has(edge.source) && ids.has(edge.target));
    if (state.nodes.length + ids.size > MAX_DIAGRAM_NODES ||
        state.edges.length + copiedEdges.length > MAX_DIAGRAM_EDGES) {
      notify.error("Cannot duplicate selection", `Limit: ${MAX_DIAGRAM_NODES} nodes and ${MAX_DIAGRAM_EDGES} edges.`);
      return;
    }
    const usedNodes = [...state.nodes];
    const map = new Map<string, string>();
    for (const node of state.nodes) {
      if (!ids.has(node.id)) continue;
      const id = nextNodeId(usedNodes);
      usedNodes.push({
        ...node,
        id,
        data: { ...node.data, locked: undefined },
      });
      map.set(node.id, id);
    }
    if (!map.size) return;
    const duplicated = state.nodes
      .filter((node) => ids.has(node.id))
      .map((node) => ({
        ...node,
        id: map.get(node.id)!,
        position: { x: node.position.x + 40, y: node.position.y + 40 },
        data: { ...node.data, locked: undefined },
      }));
    const usedEdges = [...state.edges];
    const edges = [...state.edges];
    for (const edge of copiedEdges) {
      const id = nextEdgeId(usedEdges);
      usedEdges.push({ ...edge, id });
      edges.push({
        ...edge,
        id,
        source: map.get(edge.source)!,
        target: map.get(edge.target)!,
      });
    }
    onChange({ ...state, nodes: [...state.nodes, ...duplicated], edges });
  }

  function deleteSelected() {
    const removableNodeIds = new Set(
      selectableSelectedNodes.map((node) => node.id),
    );
    const edgeIds = new Set(selectedEdges.map((edge) => edge.id));
    if (!removableNodeIds.size && !edgeIds.size) return;
    onChange({
      ...state,
      nodes: state.nodes.filter((node) => !removableNodeIds.has(node.id)),
      edges: state.edges.filter(
        (edge) =>
          !edgeIds.has(edge.id) &&
          !removableNodeIds.has(edge.source) &&
          !removableNodeIds.has(edge.target),
      ),
      ...(state.groups
        ? {
            groups: state.groups.map((group) => ({
              ...group,
              nodeIds: group.nodeIds.filter((id) => !removableNodeIds.has(id)),
            })),
          }
        : {}),
    });
  }

  function toggleLock() {
    if (!selectedNodes.length) return;
    const ids = new Set(selectedNodes.map((node) => node.id));
    const lock = !allSelectedLocked;
    onChange({
      ...state,
      nodes: state.nodes.map((node) =>
        ids.has(node.id)
          ? { ...node, data: { ...node.data, locked: lock || undefined } }
          : node,
      ),
    });
  }

  function reorder(toFront: boolean) {
    if (!selectedNodes.length) return;
    const ids = new Set(selectedNodes.map((node) => node.id));
    const picked = state.nodes.filter((node) => ids.has(node.id));
    const rest = state.nodes.filter((node) => !ids.has(node.id));
    onChange({
      ...state,
      nodes: toFront ? [...rest, ...picked] : [...picked, ...rest],
    });
  }

  function setTheme(next: MermaidTheme) {
    onChange({ ...state, theme: next === "default" ? undefined : next });
  }

  function setDirection(next: MermaidDirection) {
    const nextState = relayoutMermaidFlow(
      { ...state, source: withMermaidDirection(state.source, next) },
      next,
    );
    setDraftSource(nextState.source);
    setParseError(null);
    onChange(nextState);
  }

  function setLayout(next: MermaidLayout) {
    if (next === layout) return;
    const source = withMermaidLayout(state.source, next);
    setDraftSource(source);
    setParseError(null);
    onChange({ ...state, source });
  }

  function autoLayout() {
    onChange({
      ...state,
      nodes: state.nodes.map((node) =>
        node.data.locked || !node.offset ? node : { ...node, offset: undefined },
      ),
    });
  }

  async function exportPng() {
    if (!canvasRef.current || exporting) return;
    setExporting(true);
    try {
      const { toPng } = await import("html-to-image");
      const dataUrl = await toPng(canvasRef.current, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: "#ffffff",
        filter: (node) =>
          !(node instanceof Element) ||
          !(
            node.classList.contains("react-flow__controls") ||
            node.classList.contains("react-flow__minimap") ||
            node.classList.contains("react-flow__attribution") ||
            node.classList.contains("react-flow__panel")
          ),
      });
      const link = document.createElement("a");
      link.download = "mermaid-diagram.png";
      link.href = dataUrl;
      link.click();
      notify.success(
        "Diagram exported",
        "PNG downloaded.",
        "mermaid-flow-export",
      );
    } catch (error) {
      notify.error(
        "Diagram not exported",
        error instanceof Error ? error.message : "Try again.",
        "mermaid-flow-export",
      );
    } finally {
      setExporting(false);
    }
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Control" || event.key === "Meta") return;
    event.stopPropagation();
    if (event.key !== "Delete" && event.key !== "Backspace")
      return;
    if (
      (event.target as HTMLElement).closest(
        "input, textarea, [contenteditable='true']",
      )
    )
      return;
    if (!selectedNodes.length && !selectedEdges.length) return;
    event.preventDefault();
    deleteSelected();
  }

  const fullScreenButton = (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={() => {
        if (!expanded) notes.setFullscreenOpen(window.matchMedia('(min-width: 768px)').matches);
        setToolsOpen(false);
        setExpanded(!expanded);
      }}
      aria-label={expanded ? "Exit full screen" : "Full screen Mermaid editor"}
    >
      {expanded ? <Minimize2 /> : <Maximize2 />}
      <span>{expanded ? "Exit full screen" : "Full screen"}</span>
    </Button>
  );

  const content = (
    <div
      contentEditable={false}
      data-theme={theme}
      data-diagram-key={notes.diagramKey}
      data-diagram-notes={notes.notesContext ? "true" : undefined}
      className={cn(
        "mermaid-flow-editor document-diagram overflow-hidden rounded-lg border border-border bg-card text-foreground",
        notes.railExpanded && "md:pr-80",
        expanded
          ? "fixed inset-0 z-[100] flex h-[100dvh] w-screen flex-col rounded-none border-0 shadow-2xl"
          : "my-3",
      )}
      data-document-diagram="true"
      onKeyDown={handleKeyDown}
    >
      <div className="diagram-quick flex shrink-0 flex-wrap items-center gap-1 border-b border-border bg-muted p-2 xl:hidden">
        <Button type="button" size="sm" variant="outline" aria-expanded={toolsOpen}
          onClick={() => setToolsOpen(!toolsOpen)}>Tools <ChevronDown /></Button>
        <Button type="button" size="sm" variant="outline" aria-pressed={!codeCollapsed}
          onClick={() => { setToolsOpen(false); setCodeCollapsed(!codeCollapsed); }}>Code</Button>
        {notes.toggle}
        {fullScreenButton}
      </div>
      <div className={cn("diagram-tools xl:contents", toolsOpen ? "max-h-[32dvh] overflow-auto" : "hidden")}>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted p-2">
        <Button
          className="hidden xl:inline-flex"
          type="button"
          size="sm"
          variant={codeCollapsed ? "outline" : "default"}
          aria-pressed={!codeCollapsed}
          onClick={() => setCodeCollapsed((value) => !value)}
        >
          <Code2 />
          <span>Code</span>
        </Button>
        <Menu label={`Theme: ${THEME_LABELS[theme]}`} ariaLabel="Diagram theme">
          {(close) =>
            MERMAID_THEMES.map((option) => (
              <button
                key={option}
                type="button"
                className={cn(
                  "block w-full rounded px-2 py-1.5 text-left hover:bg-muted",
                  option === theme && "bg-muted font-semibold",
                )}
                onClick={() => {
                  setTheme(option);
                  close();
                }}
              >
                {THEME_LABELS[option]}
              </button>
            ))
          }
        </Menu>
        <Menu
          label={`Direction: ${DIRECTION_LABELS[direction]}`}
          ariaLabel="Diagram direction"
        >
          {(close) =>
            MERMAID_DIRECTIONS.map((option) => (
              <button
                key={option}
                type="button"
                className={cn(
                  "block w-full rounded px-2 py-1.5 text-left hover:bg-muted",
                  option === direction && "bg-muted font-semibold",
                )}
                onClick={() => {
                  setDirection(option);
                  close();
                }}
              >
                {DIRECTION_LABELS[option]}
              </button>
            ))
          }
        </Menu>
        <Menu label={`Layout: ${LAYOUT_LABELS[layout]}`} ariaLabel="Diagram layout">
          {(close) =>
            MERMAID_LAYOUTS.map((option) => (
              <button
                key={option}
                type="button"
                className={cn(
                  "block w-full rounded px-2 py-1.5 text-left hover:bg-muted",
                  option === layout && "bg-muted font-semibold",
                )}
                onClick={() => {
                  setLayout(option);
                  close();
                }}
              >
                {LAYOUT_LABELS[option]}
              </button>
            ))
          }
        </Menu>
        <div className="hidden xl:contents">{notes.toggle}</div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={autoLayout}
              title="Lay out diagram automatically"
              aria-label="Auto layout"
            >
              <LayoutGrid />
              Auto layout
            </Button>
            <div className="ml-auto flex flex-wrap items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant={searchOpen ? "default" : "outline"}
                aria-pressed={searchOpen}
                onClick={() => {
                  if (searchOpen) {
                    setSearchOpen(false);
                    selectSearchItem(null);
                  } else setSearchOpen(true);
                }}
                title="Find text in diagram"
                aria-label="Find text in diagram"
              >
                <Search />
                Find
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  void instance.current?.zoomTo(1);
                }}
                title="Zoom 1:1"
                aria-label="Zoom 1:1"
              >
                1:1
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  void instance.current?.fitView({ padding: 0.15, maxZoom: 1 });
                }}
                title="Fit diagram"
                aria-label="Fit diagram"
              >
                <ArrowDown className="rotate-45" />
                Fit
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={exporting}
                onClick={() => void exportPng()}
              >
                <FileDown />
                {exporting ? "Exporting…" : "Export PNG"}
              </Button>
              <div className="hidden xl:contents">{fullScreenButton}</div>
            </div>
      </div>
      <div
        className="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted px-2 pb-2"
      >
        <div
          className="flex flex-wrap items-center gap-0.5"
          role="group"
          aria-label="Align nodes"
        >
          {selectableSelectedNodes.length < 3 && (
            <span className="mr-1 text-xs text-muted-foreground">
              Ctrl/⌘-click unlocked nodes: 2 to align, 3 to space evenly.
            </span>
          )}
          {ALIGN_OPTIONS.map((option) => {
            const Icon = option.icon;
            return (
              <Button
                key={option.value}
                type="button"
                size="icon-sm"
                variant="outline"
                aria-label={option.label}
                title={option.label}
                disabled={selectableSelectedNodes.length < 2}
                onClick={() => arrange(option.value)}
              >
                <Icon />
              </Button>
            );
          })}
        </div>
        <div
          className="flex flex-wrap items-center gap-0.5"
          role="group"
          aria-label="Distribute nodes"
        >
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label="Distribute horizontally"
            title="Distribute horizontally"
            disabled={selectableSelectedNodes.length < 3}
            onClick={() => arrange("horizontal")}
          >
            <AlignHorizontalDistributeCenter />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label="Distribute vertically"
            title="Distribute vertically"
            disabled={selectableSelectedNodes.length < 3}
            onClick={() => arrange("vertical")}
          >
            <AlignVerticalDistributeCenter />
          </Button>
        </div>
        <div
          className="flex flex-wrap items-center gap-1"
          role="group"
          aria-label="Selection actions"
        >
          <Button type="button" size="sm" onClick={() => addNode()}>
            <Plus /> Add Node
          </Button>
          {singleNode && !singleNode.data.locked && (
            <Button type="button" size="sm" variant="outline" onClick={() => addNode({ after: singleNode.id })}>
              <Plus /> Add connected node
            </Button>
          )}
          {editableLink && singleEdgeData && (
            <Button type="button" size="sm" variant="outline" onClick={() => addNode({ between: singleEdgeData.id })}>
              <Plus /> Insert between
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!selectableSelectedNodes.length}
            onClick={duplicateSelected}
            title="Duplicate selected"
          >
            <Copy />
            Duplicate
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!selectedNodes.length}
            onClick={toggleLock}
            aria-pressed={allSelectedLocked}
            title={allSelectedLocked ? "Unlock selected" : "Lock selected"}
          >
            {allSelectedLocked ? <Unlock /> : <Lock />}
            <span>{allSelectedLocked ? "Unlock" : "Lock"}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!selectedNodes.length}
            onClick={() => reorder(true)}
            title="Bring selected to front"
            aria-label="Bring selected to front"
          >
            <BringToFront />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!selectedNodes.length}
            onClick={() => reorder(false)}
            title="Send selected to back"
            aria-label="Send selected to back"
          >
            <SendToBack />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!selectedNodes.length && !selectedEdges.length}
            onClick={deleteSelected}
          >
            <Trash2 />
            Delete
          </Button>
        </div>
        {selectedNodes.length > 0 && (
          <Menu
            label={`Shape${selectedKind ? `: ${SHAPES.find((shape) => shape.value === selectedKind)?.label ?? selectedKind}` : ""}`}
            ariaLabel="Node shape"
          >
            {(close) => (
              <div className="grid grid-cols-2 gap-1">
                {SHAPES.map((shape) => {
                  const Icon = shape.icon;
                  return (
                    <button
                      key={shape.value}
                      type="button"
                      disabled={!selectableSelectedNodes.length}
                      className={cn(
                        "flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-muted disabled:opacity-40",
                        selectedKind === shape.value &&
                          "bg-muted font-semibold",
                      )}
                      onClick={() => {
                        updateSelectedNodes({ kind: shape.value });
                        close();
                      }}
                    >
                      <Icon className="size-4" />
                      {shape.label}
                    </button>
                  );
                })}
              </div>
            )}
          </Menu>
        )}
        {selectedNodes.length > 0 && (
          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Node background color"
          >
            {COLORS.map((option) => {
              const selected = singleNodeData
                ? (singleNodeData.fill ??
                    PALETTE_HEX[
                      singleNodeData.color ??
                        defaultKindColor(singleNodeData.kind)
                    ]) === option.swatch
                : false;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-label={`Set node background color ${option.label}`}
                  title={option.label}
                  aria-pressed={selected}
                  disabled={!selectableSelectedNodes.length}
                  onClick={() => setPaletteColor(option.value)}
                  className={cn(
                    "size-5 rounded-full border-2 transition-transform hover:scale-110 disabled:opacity-40",
                    selected
                      ? "border-foreground ring-2 ring-primary ring-offset-1"
                      : "border-border",
                  )}
                  style={{ background: option.swatch }}
                />
              );
            })}
          </div>
        )}
        {selectedNodes.length > 0 && singleNodeData && (
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Custom node colors"
          >
            <label className="flex items-center gap-1 text-[11px] font-bold uppercase text-muted-foreground">
              Fill
              <input
                type="color"
                aria-label="Custom node fill color"
                className="size-6 cursor-pointer rounded border border-border bg-transparent p-0"
                value={nodeFillHex(singleNodeData)}
                onChange={(event) =>
                  updateSelectedNodes({
                    fill: event.target.value,
                    color: undefined,
                  })
                }
              />
            </label>
            <label className="flex items-center gap-1 text-[11px] font-bold uppercase text-muted-foreground">
              Border
              <input
                type="color"
                aria-label="Custom node border color"
                className="size-6 cursor-pointer rounded border border-border bg-transparent p-0"
                value={nodeStrokeHex(singleNodeData)}
                onChange={(event) =>
                  updateSelectedNodes({ stroke: event.target.value })
                }
              />
            </label>
            <label className="flex items-center gap-1 text-[11px] font-bold uppercase text-muted-foreground">
              Text
              <input
                type="color"
                aria-label="Custom node text color"
                className="size-6 cursor-pointer rounded border border-border bg-transparent p-0"
                value={normalizeHex(singleNodeData.textColor, "#1e293b")}
                onChange={(event) =>
                  updateSelectedNodes({ textColor: event.target.value })
                }
              />
            </label>
          </div>
        )}
        {selectedNodes.length > 0 && (
          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Text style"
          >
            {[
              { value: "left", label: "Align text left", icon: AlignLeft },
              {
                value: "center",
                label: "Align text center",
                icon: AlignCenter,
              },
              { value: "right", label: "Align text right", icon: AlignRight },
            ].map((option) => {
              const Icon = option.icon;
              const selected = selectedAlign === option.value;
              return (
                <Button
                  key={option.value}
                  type="button"
                  size="icon-sm"
                  variant={selected ? "default" : "outline"}
                  aria-label={option.label}
                  title={option.label}
                  aria-pressed={selected}
                  disabled={!selectableSelectedNodes.length}
                  onClick={() =>
                    updateSelectedNodes({
                      align: option.value as "left" | "center" | "right",
                    })
                  }
                >
                  <Icon />
                </Button>
              );
            })}
            {[
              { value: "sm", label: "Small text", short: "S" },
              { value: "md", label: "Medium text", short: "M" },
              { value: "lg", label: "Large text", short: "L" },
            ].map((option) => {
              const selected = selectedFontSize === option.value;
              return (
                <Button
                  key={option.value}
                  type="button"
                  size="icon-sm"
                  variant={selected ? "default" : "outline"}
                  aria-label={option.label}
                  title={option.label}
                  aria-pressed={selected}
                  disabled={!selectableSelectedNodes.length}
                  onClick={() =>
                    updateSelectedNodes({
                      fontSize: option.value as "sm" | "md" | "lg",
                    })
                  }
                >
                  {option.short}
                </Button>
              );
            })}
          </div>
        )}
        {singleNode && (
          <LabelField
            key={`node:${singleNode.id}`}
            labelRef={labelRef}
            locked={singleNode.data.locked}
            value={singleNode.data.label}
            rename={rename}
          />
        )}
        {singleEdge && (
          <LabelField
            key={`edge:${singleEdge.id}`}
            value={String(singleEdge.label ?? "")}
            rename={rename}
          />
        )}
        {singleEdge && (
          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Connection style"
          >
            {EDGE_TYPE_OPTIONS.map((option) => {
              const selected =
                (singleEdgeData?.type ?? "step") === option.value;
              return (
                <Button
                  key={option.value}
                  type="button"
                  size="sm"
                  variant={selected ? "default" : "outline"}
                  aria-pressed={selected}
                  onClick={() => updateSelectedEdge({ type: option.value })}
                >
                  {option.label}
                </Button>
              );
            })}
          </div>
        )}
        {singleEdge && (
          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Connection line style"
          >
            {EDGE_STYLE_OPTIONS.map((option) => {
              const selected =
                (singleEdgeData?.style ?? "solid") === option.value;
              return (
                <Button
                  key={option.value}
                  type="button"
                  size="sm"
                  variant={selected ? "default" : "outline"}
                  aria-pressed={selected}
                  onClick={() => updateSelectedEdge({ style: option.value })}
                >
                  {option.label}
                </Button>
              );
            })}
          </div>
        )}
        {singleEdge && (
          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Connection arrows"
          >
            {ARROW_OPTIONS.map((option) => {
              const Icon = option.icon;
              const selected =
                (singleEdgeData?.arrow ?? "end") === option.value;
              return (
                <Button
                  key={option.value}
                  type="button"
                  size="icon-sm"
                  variant={selected ? "default" : "outline"}
                  aria-pressed={selected}
                  aria-label={option.label}
                  title={option.label}
                  onClick={() => updateSelectedEdge({ arrow: option.value })}
                >
                  <Icon />
                </Button>
              );
            })}
          </div>
        )}
        {singleEdge && (
          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Connection color"
          >
            {COLORS.map((option) => {
              const selected =
                (singleEdgeData?.color ?? "slate") === option.value &&
                !singleEdgeData?.stroke;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-label={`Set connection color ${option.label}`}
                  title={option.label}
                  aria-pressed={selected}
                  onClick={() =>
                    updateSelectedEdge({
                      color: option.value,
                      stroke: undefined,
                    })
                  }
                  className={cn(
                    "size-5 rounded-full border-2 transition-transform hover:scale-110",
                    selected
                      ? "border-foreground ring-2 ring-primary ring-offset-1"
                      : "border-border",
                  )}
                  style={{ background: option.stroke }}
                />
              );
            })}
            <input
              type="color"
              aria-label="Custom connection color"
              className="size-6 cursor-pointer rounded border border-border bg-transparent p-0"
              value={normalizeHex(
                singleEdgeData?.stroke,
                STROKE_HEX[singleEdgeData?.color ?? "slate"] ?? "#64748b",
              )}
              onChange={(event) =>
                updateSelectedEdge({ stroke: event.target.value })
              }
            />
          </div>
        )}
        {singleEdge && (
          <Button
            type="button"
            size="sm"
            variant={singleEdgeData?.animated ? "default" : "outline"}
            aria-pressed={Boolean(singleEdgeData?.animated)}
            onClick={() =>
              updateSelectedEdge({ animated: !singleEdgeData?.animated })
            }
          >
            <Activity />
            Animate
          </Button>
        )}
      </div>
      </div>
      <div
        className={cn(
          "grid min-h-0 max-xl:overflow-auto",
          expanded ? "flex-1" : "h-[560px]",
          codeCollapsed
            ? "grid-cols-1"
            : "grid-cols-1 grid-rows-[260px_minmax(200px,1fr)] lg:grid-cols-[minmax(280px,36%)_1fr] lg:grid-rows-1",
        )}
      >
        {!codeCollapsed && (
          <div className="flex min-h-0 flex-col border-b border-border lg:border-b-0 lg:border-r">
            <div className="flex flex-wrap items-center justify-between gap-1 border-b border-border bg-card px-2 py-1.5">
              <div className="contents">
                <span className="px-1 text-[11px] font-bold uppercase text-muted-foreground">
                  Code
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant={autoUpdate ? "default" : "outline"}
                  aria-pressed={autoUpdate}
                  onClick={toggleAutoUpdate}
                  aria-label="Toggle auto-update"
                >
                  {autoUpdate ? "Auto-update on" : "Auto-update off"}
                </Button>
                <a
                  href="https://mermaid.js.org/syntax/flowchart.html"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1 rounded-lg border-2 border-ink bg-card px-2 text-xs font-extrabold shadow-[3px_3px_0_var(--ink)]"
                >
                  <BookOpen className="size-3.5" />
                  Docs
                </a>
                <Menu label="Snippets" ariaLabel="Mermaid snippets">
                  {(close) =>
                    SNIPPETS.map((snippet) => (
                      <button
                        key={snippet.label}
                        type="button"
                        className="block w-full rounded px-2 py-1.5 text-left hover:bg-muted"
                        onClick={() => {
                          applySnippet(snippet.source);
                          close();
                        }}
                      >
                        {snippet.label}
                      </button>
                    ))
                  }
                </Menu>
              </div>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Close code panel"
                onClick={() => setCodeCollapsed(true)}
              >
                <X />
              </Button>
            </div>
            <div className="relative flex min-h-0 flex-1 bg-card">
              <div
                ref={gutterRef}
                className="w-9 shrink-0 overflow-hidden border-r border-border bg-muted/40 py-3 pr-2 text-right font-mono text-xs leading-5 text-muted-foreground select-none"
                aria-hidden="true"
              >
                {Array.from({ length: lineCount }, (_, index) => (
                  <div key={index}>{index + 1}</div>
                ))}
              </div>
              <textarea
                value={sourceValue}
                maxLength={MAX_MERMAID_SOURCE}
                spellCheck={false}
                aria-label="Mermaid source"
                wrap="off"
                onChange={(event) => {
                  const value = event.target.value;
                  setDraftSource(value);
                  if (autoUpdate) changeSource(value);
                }}
                onScroll={(event) => {
                  if (gutterRef.current)
                    gutterRef.current.scrollTop = event.currentTarget.scrollTop;
                }}
                className="min-h-0 min-w-0 flex-1 resize-none bg-card p-3 pl-2 font-mono text-xs leading-5 outline-none max-xl:pb-14"
              />
              {!autoUpdate && (
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  className="absolute bottom-2 right-3"
                  onClick={applyDraft}
                >
                  Update diagram
                </Button>
              )}
            </div>
            <div className="flex items-center justify-between border-t border-border px-3 py-1 text-[11px] text-muted-foreground">
              <span>
                {state.nodes.length} nodes · {state.edges.length} edges
              </span>
              {parseError && (
                <span
                  role="alert"
                  className="truncate pl-2 text-destructive"
                  title={parseError}
                >
                  {parseError}
                </span>
              )}
            </div>
          </div>
        )}
        <div
          ref={canvasRef}
          className="diagram-surface relative min-h-0 w-full"
          data-background="default"
          aria-label="Mermaid diagram canvas"
        >
          {surface.frame}
          {searchOpen && (
            <MermaidSearchBar
              items={searchItems}
              onSelect={selectSearchItem}
              onClose={() => setSearchOpen(false)}
            />
          )}
          {surface.imageOnly ? (
            <PreviewImage result={surface.image} onPaneClick={notes.clearEntity} />
          ) : (
            <ReactFlow<MermaidCanvasNode, Edge>
              proOptions={{ hideAttribution: true }}
              id={flowId}
              className={surface.boxes ? 'native-flow' : undefined}
              nodes={surface.nodes}
              edges={surface.edges}
              nodeTypes={mermaidNodeTypes}
              edgeTypes={surfaceEdges}
              onPaneClick={notes.clearEntity}
              onNodeClick={(_,node)=>notes.selectEntity(node.type === 'diagramGroup' ? 'group' : 'node',node.id,String(node.data.label ?? node.id))}
              onEdgeClick={(_,edge)=>notes.selectEntity('edge',edge.id,String(edge.label ?? `${edge.source} → ${edge.target}`))}
              onInit={(value) => {
                instance.current = value;
              }}
              onNodesChange={changeNodes}
              onEdgesChange={changeEdges}
              onConnect={connect}
              edgesReconnectable={false}
              onNodeDoubleClick={(_, node) => {
                setFlow((current) => ({
                  ...current,
                  nodes: current.nodes.map((item) => ({
                    ...item,
                    selected: item.id === node.id,
                  })),
                  edges: current.edges.map((item) => ({
                    ...item,
                    selected: false,
                  })),
                }));
                requestAnimationFrame(() => labelRef.current?.focus());
              }}
              nodeExtent={[
                [-1000000, -1000000],
                [1000000, 1000000],
              ]}
              deleteKeyCode={null}
              multiSelectionKeyCode={["Control", "Meta"]}
              fitView
              fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
              panOnScroll={false}
              zoomOnScroll={false}
              minZoom={0.001}
              maxZoom={4}
            >
              <MermaidFocus diagramKey={notes.diagramKey} onSelect={({ entityType, entityId }) => {
                setFlow(current => ({
                  ...current,
                  nodes: current.nodes.map(node => ({
                    ...node, selected: entityType !== "edge" && node.id === entityId,
                  })),
                  edges: current.edges.map(edge => ({
                    ...edge, selected: entityType === "edge" && edge.id === entityId,
                  })),
                }));
              }} />
              {surface.background ?? <Background />}
              {route && editableLink && singleEdgeData && (
                <ConnectionTools key={singleEdgeData.id} path={route.path} transform={route.transform}
                  reverse={singleEdgeData.arrow === 'start'}
                  insert={() => addNode({ between: singleEdgeData.id })}
                  move={(end, to) => {
                    const next = reconnectFlow(state, singleEdgeData.id, end, to);
                    if (next) onChange(next);
                  }} />
              )}
              <Controls showInteractive={false} />
            </ReactFlow>
          )}
          {!state.nodes.length && !state.source.trim() && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
              Paste Mermaid flowchart code to render the diagram.
            </div>
          )}
        </div>
      </div>
      {notes.rail}
    </div>
  );
  return expanded ? createPortal(content, document.body) : content;
}
