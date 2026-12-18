"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import {
  ReactFlow, Background, Controls, MiniMap, Handle, Position, MarkerType,
  type Node, type Edge, type NodeProps, type ReactFlowInstance, type NodeChangeset, type EdgeChangeset, type Connection,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Activity, AlignCenter, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd, AlignHorizontalJustifyStart, AlignLeft, AlignRight,
  AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, ArrowDown, ArrowLeft, ArrowLeftRight, ArrowRight,
  Circle, CircleStop, Copy, Database, Diamond, Hexagon, LayoutGrid, Magnet, Map as MapIcon, Maximize2, Minimize2, Minus, Play,
  RectangleEllipsis, RectangleHorizontal, Square, StickyNote, Trash2, Type,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  MAX_DIAGRAM_COORDINATE, MAX_DIAGRAM_EDGES, MAX_DIAGRAM_LABEL, MAX_DIAGRAM_NODES,
  layoutDiagram, type Diagram, type DiagramArrow, type DiagramBackground, type DiagramColor, type DiagramEdgeStyle,
  type DiagramEdgeType, type DiagramFontSize, type DiagramNodeKind, type DiagramTextAlign,
} from "@/lib/documents/diagrams";

type FlowNode = Node<Diagram["nodes"][number]["data"]>;

const NODE_KIND_OPTIONS: { value: DiagramNodeKind; label: string; defaultColor: DiagramColor; icon: typeof Play }[] = [
  { value: "start", label: "Start", defaultColor: "green", icon: Play },
  { value: "process", label: "Step", defaultColor: "slate", icon: Square },
  { value: "decision", label: "Decision", defaultColor: "blue", icon: Diamond },
  { value: "data", label: "Data", defaultColor: "teal", icon: RectangleHorizontal },
  { value: "database", label: "Database", defaultColor: "purple", icon: Database },
  { value: "circle", label: "Circle", defaultColor: "orange", icon: Circle },
  { value: "hexagon", label: "Hexagon", defaultColor: "pink", icon: Hexagon },
  { value: "subroutine", label: "Subroutine", defaultColor: "gray", icon: RectangleEllipsis },
  { value: "end", label: "End", defaultColor: "red", icon: CircleStop },
  { value: "note", label: "Note", defaultColor: "amber", icon: StickyNote },
  { value: "text", label: "Text", defaultColor: "slate", icon: Type },
];
const COLOR_OPTIONS: { value: DiagramColor; label: string; swatch: string; edge: string; canvas: string }[] = [
  { value: "slate", label: "Slate", swatch: "#94a3b8", edge: "#64748b", canvas: "#f8fafc" },
  { value: "blue", label: "Blue", swatch: "#60a5fa", edge: "#2563eb", canvas: "#eff6ff" },
  { value: "green", label: "Green", swatch: "#4ade80", edge: "#16a34a", canvas: "#f0fdf4" },
  { value: "amber", label: "Amber", swatch: "#fbbf24", edge: "#d97706", canvas: "#fffbeb" },
  { value: "red", label: "Red", swatch: "#f87171", edge: "#dc2626", canvas: "#fef2f2" },
  { value: "purple", label: "Purple", swatch: "#a78bfa", edge: "#7c3aed", canvas: "#f5f3ff" },
  { value: "pink", label: "Pink", swatch: "#f472b6", edge: "#db2777", canvas: "#fdf2f8" },
  { value: "teal", label: "Teal", swatch: "#2dd4bf", edge: "#0d9488", canvas: "#f0fdfa" },
  { value: "orange", label: "Orange", swatch: "#fb923c", edge: "#ea580c", canvas: "#fff7ed" },
  { value: "gray", label: "Gray", swatch: "#9ca3af", edge: "#4b5563", canvas: "#f3f4f6" },
];
const BACKGROUND_OPTIONS: { value: DiagramBackground; label: string; swatch: string }[] = [
  { value: "default", label: "Default", swatch: "var(--card)" },
  ...COLOR_OPTIONS.map(option => ({ value: option.value, label: option.label, swatch: option.canvas })),
];
const EDGE_TYPE_OPTIONS: { value: DiagramEdgeType; label: string }[] = [
  { value: "default", label: "Curved" },
  { value: "straight", label: "Straight" },
  { value: "step", label: "Step" },
  { value: "smoothstep", label: "Smooth" },
];
const EDGE_STYLE_OPTIONS: { value: DiagramEdgeStyle; label: string }[] = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
  { value: "dotted", label: "Dotted" },
];
const ARROW_OPTIONS: { value: DiagramArrow; label: string; icon: typeof ArrowRight }[] = [
  { value: "end", label: "Arrow at end", icon: ArrowRight },
  { value: "start", label: "Arrow at start", icon: ArrowLeft },
  { value: "both", label: "Arrows on both ends", icon: ArrowLeftRight },
  { value: "none", label: "No arrows", icon: Minus },
];
const TEXT_ALIGN_OPTIONS: { value: DiagramTextAlign; label: string; icon: typeof AlignLeft }[] = [
  { value: "left", label: "Align text left", icon: AlignLeft },
  { value: "center", label: "Align text center", icon: AlignCenter },
  { value: "right", label: "Align text right", icon: AlignRight },
];
const FONT_SIZE_OPTIONS: { value: DiagramFontSize; label: string; short: string }[] = [
  { value: "sm", label: "Small text", short: "S" },
  { value: "md", label: "Medium text", short: "M" },
  { value: "lg", label: "Large text", short: "L" },
];
const ALIGN_ACTIONS: { value: "left" | "center" | "right" | "top" | "middle" | "bottom"; label: string; icon: typeof AlignLeft }[] = [
  { value: "left", label: "Align nodes left", icon: AlignHorizontalJustifyStart },
  { value: "center", label: "Align nodes center", icon: AlignHorizontalJustifyCenter },
  { value: "right", label: "Align nodes right", icon: AlignHorizontalJustifyEnd },
  { value: "top", label: "Align nodes top", icon: AlignVerticalJustifyStart },
  { value: "middle", label: "Align nodes middle", icon: AlignVerticalJustifyCenter },
  { value: "bottom", label: "Align nodes bottom", icon: AlignVerticalJustifyEnd },
];

function defaultColor(kind: DiagramNodeKind): DiagramColor {
  return NODE_KIND_OPTIONS.find(option => option.value === kind)?.defaultColor ?? "slate";
}

function edgeColor(color: DiagramColor | undefined) {
  return COLOR_OPTIONS.find(option => option.value === color)?.edge ?? "#64748b";
}

function DiagramNode({ data }: NodeProps<FlowNode>) {
  const kind = data.kind ?? "process";
  const color = data.color ?? defaultColor(kind);
  return (
    <div className="diagram-node" data-kind={kind} data-color={color} data-align={data.align ?? "center"} data-size={data.fontSize ?? "md"}>
      <Handle type="target" position={Position.Top} className="diagram-handle" />
      <div className="diagram-node-shape">
        <span className="diagram-node-label">{data.label || "Untitled"}</span>
      </div>
      <Handle type="source" position={Position.Bottom} className="diagram-handle" />
    </div>
  );
}

const nodeTypes = { diagram: DiagramNode };

function nextId(prefix: string, items: { id: string }[]) {
  const ids = new Set(items.map(item => item.id));
  let index = 1;
  while (ids.has(`${prefix}-${index}`)) index++;
  return `${prefix}-${index}`;
}

function clampCoordinate(value: number) {
  return Math.min(MAX_DIAGRAM_COORDINATE, Math.max(-MAX_DIAGRAM_COORDINATE, Math.round(value)));
}

function flowState(diagram: Diagram, previous?: { nodes: FlowNode[]; edges: Edge[] }) {
  const oldNodes = new Map(previous?.nodes.map(node => [node.id, node]));
  const oldEdges = new Map(previous?.edges.map(edge => [edge.id, edge]));
  return {
    diagram,
    nodes: diagram.nodes.map<FlowNode>(node => ({ ...oldNodes.get(node.id), ...node, type: "diagram" })),
    edges: diagram.edges.map<Edge>(edge => {
      const arrow = edge.arrow ?? "end";
      const marker = { type: MarkerType.ArrowClosed, color: edgeColor(edge.color), width: 16, height: 16 };
      const dash = edge.style === "dashed" ? "8 5" : edge.style === "dotted" ? "2 4" : undefined;
      return {
        ...edge,
        selected: oldEdges.get(edge.id)?.selected,
        type: edge.type ?? "default",
        className: `diagram-edge diagram-edge-${edge.color ?? "slate"}`,
        style: dash ? { strokeDasharray: dash } : undefined,
        markerStart: arrow === "start" || arrow === "both" ? marker : undefined,
        markerEnd: arrow === "end" || arrow === "both" ? marker : undefined,
      };
    }),
  };
}

const TEMPLATES: { key: string; label: string; build: () => Diagram }[] = [
  {
    key: "flowchart",
    label: "Flowchart",
    build: () => ({
      version: 1, title: "Workflow", background: "blue",
      nodes: [
        { id: "start", position: { x: 0, y: 0 }, data: { label: "Start", kind: "start", color: "green" } },
        { id: "collect", position: { x: 0, y: 150 }, data: { label: "Collect requirements", kind: "process" } },
        { id: "review", position: { x: 0, y: 300 }, data: { label: "Approved?", kind: "decision", color: "blue" } },
        { id: "end", position: { x: 0, y: 470 }, data: { label: "Done", kind: "end", color: "red" } },
      ],
      edges: [
        { id: "ab", source: "start", target: "collect", type: "smoothstep" },
        { id: "bc", source: "collect", target: "review", type: "smoothstep" },
        { id: "cd", source: "review", target: "end", label: "Yes", type: "smoothstep", color: "green" },
      ],
    }),
  },
  {
    key: "mindmap",
    label: "Mind map",
    build: () => ({
      version: 1, title: "Mind map", background: "purple",
      nodes: [
        { id: "center", position: { x: 0, y: 0 }, data: { label: "Central idea", kind: "circle", color: "purple" } },
        { id: "left", position: { x: -260, y: -140 }, data: { label: "Branch one", kind: "process", color: "blue" } },
        { id: "right", position: { x: 260, y: -140 }, data: { label: "Branch two", kind: "process", color: "green" } },
        { id: "low-left", position: { x: -260, y: 140 }, data: { label: "Branch three", kind: "process", color: "amber" } },
        { id: "low-right", position: { x: 260, y: 140 }, data: { label: "Branch four", kind: "process", color: "pink" } },
      ],
      edges: [
        { id: "e1", source: "center", target: "left", color: "blue" },
        { id: "e2", source: "center", target: "right", color: "green" },
        { id: "e3", source: "center", target: "low-left", color: "amber" },
        { id: "e4", source: "center", target: "low-right", color: "pink" },
      ],
    }),
  },
  {
    key: "org",
    label: "Org chart",
    build: () => ({
      version: 1, title: "Org chart", background: "slate",
      nodes: [
        { id: "lead", position: { x: 0, y: 0 }, data: { label: "Team lead", kind: "process", color: "purple" } },
        { id: "ops", position: { x: -240, y: 160 }, data: { label: "Operations", kind: "process", color: "blue" } },
        { id: "growth", position: { x: 0, y: 160 }, data: { label: "Growth", kind: "process", color: "green" } },
        { id: "support", position: { x: 240, y: 160 }, data: { label: "Support", kind: "process", color: "amber" } },
      ],
      edges: [
        { id: "e1", source: "lead", target: "ops", type: "smoothstep" },
        { id: "e2", source: "lead", target: "growth", type: "smoothstep" },
        { id: "e3", source: "lead", target: "support", type: "smoothstep" },
      ],
    }),
  },
];

export default function DiagramCanvas({ diagram, onChange }: { diagram: Diagram; onChange?: (diagram: Diagram) => void }) {
  const flowId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [flow, setFlow] = useState(() => flowState(diagram));
  const [expanded, setExpanded] = useState(false);
  const [showMinimap, setShowMinimap] = useState(false);
  const [snapToGrid, setSnapToGrid] = useState(false);
  const instance = useRef<ReactFlowInstance<FlowNode, Edge> | null>(null);
  // Restore source edits and editor undo/redo while retaining canvas selection and measurements.
  if (flow.diagram !== diagram) setFlow(flowState(diagram, flow));

  useEffect(() => {
    // Newly added nodes and full-screen changes should keep the whole diagram visible.
    const frame = requestAnimationFrame(() => {
      void instance.current?.fitView({ padding: 0.15, maxZoom: 1 });
    });
    return () => cancelAnimationFrame(frame);
  }, [diagram.nodes.length, expanded]);

  useEffect(() => {
    if (!expanded) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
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

  const editable = onChange !== undefined;
  const selectedNodes = flow.nodes.filter(node => node.selected);
  const selectedEdges = flow.edges.filter(edge => edge.selected);
  const singleNode = selectedNodes.length === 1 && selectedEdges.length === 0 ? selectedNodes[0] : undefined;
  const singleEdge = selectedEdges.length === 1 && selectedNodes.length === 0 ? selectedEdges[0] : undefined;
  const singleEdgeData = singleEdge ? diagram.edges.find(edge => edge.id === singleEdge.id) : undefined;
  const effectiveNodeColor = singleNode ? singleNode.data.color ?? defaultColor(singleNode.data.kind ?? "process") : undefined;
  const effectiveEdgeType = singleEdgeData?.type ?? "default";
  const selectedKind = selectedNodes.length && selectedNodes.every(node => (node.data.kind ?? "process") === (selectedNodes[0]!.data.kind ?? "process"))
    ? selectedNodes[0]!.data.kind ?? "process" : undefined;
  const selectedAlign = selectedNodes.length && selectedNodes.every(node => (node.data.align ?? "center") === (selectedNodes[0]!.data.align ?? "center"))
    ? selectedNodes[0]!.data.align ?? "center" : undefined;
  const selectedFontSize = selectedNodes.length && selectedNodes.every(node => (node.data.fontSize ?? "md") === (selectedNodes[0]!.data.fontSize ?? "md"))
    ? selectedNodes[0]!.data.fontSize ?? "md" : undefined;

  function changeNodes(changes: NodeChangeset<FlowNode>) {
    setFlow(current => ({ ...current, nodes: changes.applyTo(current.nodes) }));
    if (!onChange) return;
    // Dragging updates the canvas locally. Persist final positions and keyboard moves.
    const positions = new Map(changes.getByType("position").flatMap(change => change.position && !change.dragging
      ? [[change.id, change.position] as const] : []));
    if (!positions.size) return;
    const nodes = diagram.nodes.map(node => positions.has(node.id) ? { ...node, position: positions.get(node.id)! } : node);
    if (nodes.some((node, index) => node.position.x !== diagram.nodes[index]!.position.x || node.position.y !== diagram.nodes[index]!.position.y)) {
      onChange({ ...diagram, nodes });
    }
  }

  function changeEdges(changes: EdgeChangeset<Edge>) {
    setFlow(current => ({ ...current, edges: changes.applyTo(current.edges) }));
  }

  function addNode(kind: DiagramNodeKind) {
    if (!onChange || diagram.nodes.length >= MAX_DIAGRAM_NODES) return;
    const selected = selectedNodes.length === 1 ? flow.nodes.find(node => node.id === selectedNodes[0]!.id) : undefined;
    const last = diagram.nodes.at(-1);
    const reference = selected ?? flow.nodes.find(node => node.id === last?.id);
    const position = reference ? {
      x: clampCoordinate(reference.position.x),
      y: clampCoordinate(reference.position.y + (reference.measured?.height ?? 64) + 70),
    } : { x: 0, y: 0 };
    const id = nextId("node", diagram.nodes);
    const node: Diagram["nodes"][number] = {
      id,
      position,
      data: { label: NODE_KIND_OPTIONS.find(option => option.value === kind)?.label ?? "New step", kind },
    };
    let edges = diagram.edges;
    if (selected && kind !== "note" && kind !== "text" && kind !== "start" && edges.length < MAX_DIAGRAM_EDGES) {
      edges = [...edges, { id: nextId("edge", edges), source: selected.id, target: id, type: "smoothstep" }];
    }
    onChange({ ...diagram, nodes: [...diagram.nodes, node], edges });
  }

  function addTemplate(template: (typeof TEMPLATES)[number]) {
    if (!onChange || diagram.nodes.length) return;
    onChange(template.build());
  }

  function connect(connection: Connection) {
    if (!onChange || diagram.edges.length >= MAX_DIAGRAM_EDGES) return;
    if (!diagram.nodes.some(node => node.id === connection.source) || !diagram.nodes.some(node => node.id === connection.target)) return;
    onChange({ ...diagram, edges: [...diagram.edges, { id: nextId("edge", diagram.edges), source: connection.source, target: connection.target }] });
  }

  function setTitle(title: string) {
    if (!onChange) return;
    onChange({ ...diagram, title: title || undefined });
  }

  function setBackground(background: DiagramBackground) {
    if (!onChange) return;
    onChange({ ...diagram, background: background === "default" ? undefined : background });
  }

  function rename(label: string) {
    if (singleNode) onChange?.({ ...diagram, nodes: diagram.nodes.map(node => node.id === singleNode.id ? { ...node, data: { ...node.data, label } } : node) });
    else if (singleEdge) onChange?.({ ...diagram, edges: diagram.edges.map(edge => edge.id === singleEdge.id ? { ...edge, label: label || undefined } : edge) });
  }

  function updateSelectedNodes(patch: Partial<Diagram["nodes"][number]["data"]>) {
    if (!onChange || !selectedNodes.length) return;
    const ids = new Set(selectedNodes.map(node => node.id));
    onChange({ ...diagram, nodes: diagram.nodes.map(node => ids.has(node.id) ? { ...node, data: { ...node.data, ...patch } } : node) });
  }

  function updateSelectedEdge(patch: Partial<Pick<Diagram["edges"][number], "type" | "animated" | "style" | "arrow" | "color">>) {
    if (!onChange || !singleEdge) return;
    onChange({ ...diagram, edges: diagram.edges.map(edge => edge.id === singleEdge.id ? { ...edge, ...patch } : edge) });
  }

  function duplicateSelectedNode() {
    if (!onChange || !singleNode || diagram.nodes.length >= MAX_DIAGRAM_NODES) return;
    const id = nextId("node", diagram.nodes);
    const source = diagram.nodes.find(node => node.id === singleNode.id);
    if (!source) return;
    const width = singleNode.measured?.width ?? 160;
    const copy: Diagram["nodes"][number] = {
      ...source,
      id,
      position: {
        x: clampCoordinate(source.position.x + width + 40),
        y: clampCoordinate(source.position.y),
      },
      data: { ...source.data, label: `${source.data.label} copy`.slice(0, MAX_DIAGRAM_LABEL) },
    };
    onChange({ ...diagram, nodes: [...diagram.nodes, copy] });
  }

  function alignSelected(edge: "left" | "center" | "right" | "top" | "middle" | "bottom") {
    if (!onChange || selectedNodes.length < 2) return;
    const ids = new Set(selectedNodes.map(node => node.id));
    const xs = diagram.nodes.filter(node => ids.has(node.id)).map(node => node.position.x);
    const ys = diagram.nodes.filter(node => ids.has(node.id)).map(node => node.position.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const targetX = edge === "left" ? minX : edge === "right" ? maxX : Math.round((minX + maxX) / 2);
    const targetY = edge === "top" ? minY : edge === "bottom" ? maxY : Math.round((minY + maxY) / 2);
    onChange({ ...diagram, nodes: diagram.nodes.map(node => !ids.has(node.id) ? node : {
      ...node,
      position: {
        x: edge === "left" || edge === "center" || edge === "right" ? clampCoordinate(targetX) : node.position.x,
        y: edge === "top" || edge === "middle" || edge === "bottom" ? clampCoordinate(targetY) : node.position.y,
      },
    }) });
  }

  function connectSelected() {
    if (!onChange || selectedNodes.length !== 2 || diagram.edges.length >= MAX_DIAGRAM_EDGES) return;
    const ids = new Set(selectedNodes.map(node => node.id));
    const ordered = diagram.nodes.filter(node => ids.has(node.id));
    const [source, target] = ordered;
    if (!source || !target || diagram.edges.some(edge => edge.source === source.id && edge.target === target.id)) return;
    onChange({ ...diagram, edges: [...diagram.edges, { id: nextId("edge", diagram.edges), source: source.id, target: target.id, type: "smoothstep" }] });
  }

  function arrange(direction: "vertical" | "horizontal") {
    if (!onChange || !diagram.nodes.length) return;
    onChange(layoutDiagram(diagram, direction));
  }

  function removeSelection() {
    const nodeIds = new Set(selectedNodes.map(node => node.id));
    const edgeIds = new Set(selectedEdges.map(edge => edge.id));
    onChange?.({ ...diagram, nodes: diagram.nodes.filter(node => !nodeIds.has(node.id)),
      edges: diagram.edges.filter(edge => !edgeIds.has(edge.id) && !nodeIds.has(edge.source) && !nodeIds.has(edge.target)) });
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (!editable || (event.key !== "Delete" && event.key !== "Backspace")) return;
    if ((event.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) return;
    if (!selectedNodes.length && !selectedEdges.length) return;
    event.preventDefault();
    removeSelection();
  }

  const fullScreenButton = (
    <Button type="button" size="sm" variant="outline" onClick={() => setExpanded(value => !value)} aria-pressed={expanded}
      aria-label={expanded ? "Exit full screen" : "Full screen diagram"} title={expanded ? "Exit full screen" : "Full screen"}>
      {expanded ? <Minimize2 /> : <Maximize2 />}<span>{expanded ? "Exit full screen" : "Full screen"}</span>
    </Button>
  );

  const hasSelection = singleNode || singleEdge || selectedNodes.length > 0 || selectedEdges.length > 0;

  const content = (
    <div contentEditable={false}
      className={cn("document-diagram overflow-hidden rounded-lg border border-border bg-card text-foreground",
        expanded ? "fixed inset-0 z-[100] flex h-[100dvh] w-screen flex-col rounded-none border-0 shadow-2xl" : "my-3")}
      data-document-diagram="true"
      onKeyDown={handleKeyDown}>
      {editable && <div className="flex flex-col gap-1.5 border-b border-border bg-muted p-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Input compact className="nodrag nowheel min-w-40 flex-1 basis-44 max-w-72" aria-label="Diagram title" placeholder="Diagram title (optional)"
            value={diagram.title ?? ""} maxLength={MAX_DIAGRAM_LABEL}
            onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} onChange={event => setTitle(event.target.value)} />
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Canvas background">
            <span className="px-1 text-[11px] font-bold uppercase text-muted-foreground">Background</span>
            {BACKGROUND_OPTIONS.map(option => {
              const selected = (diagram.background ?? "default") === option.value;
              return <button key={option.value} type="button" aria-label={`Set canvas background ${option.label}`} title={option.label} aria-pressed={selected}
                onClick={() => setBackground(option.value)}
                className={cn("size-5 rounded-md border-2 transition-transform hover:scale-110", selected ? "border-foreground ring-2 ring-primary ring-offset-1" : "border-border")}
                style={{ background: option.swatch }} />;
            })}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-1">
            <Button type="button" size="sm" variant="outline" onClick={() => arrange("vertical")} disabled={!diagram.nodes.length} title="Arrange nodes top to bottom" aria-label="Tidy layout down">
              <LayoutGrid /><ArrowDown /><span>Tidy</span>
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => arrange("horizontal")} disabled={!diagram.nodes.length} title="Arrange nodes left to right" aria-label="Tidy layout right">
              <ArrowRight />
            </Button>
            <Button type="button" size="sm" variant={snapToGrid ? "default" : "outline"} aria-pressed={snapToGrid} onClick={() => setSnapToGrid(value => !value)} title="Snap nodes to grid">
              <Magnet /><span>Snap</span>
            </Button>
            <Button type="button" size="sm" variant={showMinimap ? "default" : "outline"} aria-pressed={showMinimap} onClick={() => setShowMinimap(value => !value)} title="Toggle minimap">
              <MapIcon /><span>Minimap</span>
            </Button>
            {fullScreenButton}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Add node">
          <span className="px-1 text-[11px] font-bold uppercase text-muted-foreground">Add</span>
          {NODE_KIND_OPTIONS.map(option => {
            const Icon = option.icon;
            return <Button key={option.value} type="button" size="sm" variant="outline" onClick={() => addNode(option.value)}
              disabled={diagram.nodes.length >= MAX_DIAGRAM_NODES} title={`Add ${option.label.toLowerCase()} node`} aria-label={`Add ${option.label} node`}>
              <Icon />{option.label}
            </Button>;
          })}
        </div>
        {hasSelection && <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-1.5">
          {singleNode && <Textarea className="nodrag nowheel min-h-16 min-w-48 flex-1 py-1.5 text-sm" rows={2} aria-label="Node label"
            value={singleNode.data.label} maxLength={MAX_DIAGRAM_LABEL} onChange={event => rename(event.target.value)} />}
          {singleEdge && <Input compact className="nodrag nowheel min-w-32 flex-1" aria-label="Connection label"
            value={String(singleEdge.label ?? "")} maxLength={MAX_DIAGRAM_LABEL}
            onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} onChange={event => rename(event.target.value)} />}
          {selectedNodes.length > 1 && <span className="px-1 text-xs font-semibold text-muted-foreground">{selectedNodes.length} nodes selected</span>}
          {selectedNodes.length > 0 && <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Node type">
            <span className="px-1 text-[11px] font-bold uppercase text-muted-foreground">Type</span>
            {NODE_KIND_OPTIONS.map(option => {
              const Icon = option.icon;
              const selected = selectedKind === option.value;
              return <Button key={option.value} type="button" size="icon-sm" variant={selected ? "default" : "outline"} aria-pressed={selected}
                aria-label={`Set node type ${option.label}`} title={option.label} onClick={() => updateSelectedNodes({ kind: option.value })}><Icon /></Button>;
            })}
          </div>}
          {selectedNodes.length > 0 && <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Node background color">
            <span className="px-1 text-[11px] font-bold uppercase text-muted-foreground">Fill</span>
            {COLOR_OPTIONS.map(option => {
              const selectedColor = singleNode ? effectiveNodeColor === option.value : selectedNodes.every(node => (node.data.color ?? defaultColor(node.data.kind ?? "process")) === option.value);
              return <button key={option.value} type="button" aria-label={`Set node background color ${option.label}`} title={option.label} aria-pressed={selectedColor}
                onClick={() => updateSelectedNodes({ color: option.value })}
                className={cn("size-6 rounded-full border-2 transition-transform hover:scale-110", selectedColor ? "border-foreground ring-2 ring-primary ring-offset-1" : "border-border")}
                style={{ background: option.swatch }} />;
            })}
          </div>}
          {selectedNodes.length > 0 && <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Text alignment">
            {TEXT_ALIGN_OPTIONS.map(option => {
              const Icon = option.icon;
              const selected = selectedAlign === option.value;
              return <Button key={option.value} type="button" size="icon-sm" variant={selected ? "default" : "outline"} aria-pressed={selected}
                aria-label={option.label} title={option.label} onClick={() => updateSelectedNodes({ align: option.value })}><Icon /></Button>;
            })}
          </div>}
          {selectedNodes.length > 0 && <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Text size">
            {FONT_SIZE_OPTIONS.map(option => {
              const selected = selectedFontSize === option.value;
              return <Button key={option.value} type="button" size="icon-sm" variant={selected ? "default" : "outline"} aria-pressed={selected}
                aria-label={option.label} title={option.label} onClick={() => updateSelectedNodes({ fontSize: option.value })}>{option.short}</Button>;
            })}
          </div>}
          {selectedNodes.length > 1 && <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Align nodes">
            {ALIGN_ACTIONS.map(action => {
              const Icon = action.icon;
              return <Button key={action.value} type="button" size="icon-sm" variant="outline" aria-label={action.label} title={action.label}
                onClick={() => alignSelected(action.value)}><Icon /></Button>;
            })}
          </div>}
          {selectedNodes.length === 2 && <Button type="button" size="sm" variant="outline" onClick={connectSelected}><ArrowRight />Connect</Button>}
          {singleEdge && <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Connection style">
            <span className="px-1 text-[11px] font-bold uppercase text-muted-foreground">Line</span>
            {EDGE_TYPE_OPTIONS.map(option => {
              const selected = effectiveEdgeType === option.value;
              return <Button key={option.value} type="button" size="sm" variant={selected ? "default" : "outline"} aria-pressed={selected}
                onClick={() => updateSelectedEdge({ type: option.value })}>{option.label}</Button>;
            })}
          </div>}
          {singleEdge && <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Connection line style">
            {EDGE_STYLE_OPTIONS.map(option => {
              const selected = (singleEdgeData?.style ?? "solid") === option.value;
              return <Button key={option.value} type="button" size="sm" variant={selected ? "default" : "outline"} aria-pressed={selected}
                onClick={() => updateSelectedEdge({ style: option.value })}>{option.label}</Button>;
            })}
          </div>}
          {singleEdge && <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Connection arrows">
            <span className="px-1 text-[11px] font-bold uppercase text-muted-foreground">Arrows</span>
            {ARROW_OPTIONS.map(option => {
              const Icon = option.icon;
              const selected = (singleEdgeData?.arrow ?? "end") === option.value;
              return <Button key={option.value} type="button" size="icon-sm" variant={selected ? "default" : "outline"} aria-pressed={selected}
                aria-label={option.label} title={option.label} onClick={() => updateSelectedEdge({ arrow: option.value })}><Icon /></Button>;
            })}
          </div>}
          {singleEdge && <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Connection color">
            <span className="px-1 text-[11px] font-bold uppercase text-muted-foreground">Color</span>
            {COLOR_OPTIONS.map(option => {
              const selected = (singleEdgeData?.color ?? "slate") === option.value;
              return <button key={option.value} type="button" aria-label={`Set connection color ${option.label}`} title={option.label} aria-pressed={selected}
                onClick={() => updateSelectedEdge({ color: option.value })}
                className={cn("size-5 rounded-full border-2 transition-transform hover:scale-110", selected ? "border-foreground ring-2 ring-primary ring-offset-1" : "border-border")}
                style={{ background: option.edge }} />;
            })}
          </div>}
          {singleEdge && <Button type="button" size="sm" variant={singleEdge.animated ? "default" : "outline"} aria-pressed={Boolean(singleEdge.animated)}
            onClick={() => updateSelectedEdge({ animated: !singleEdge.animated })}><Activity />Animate</Button>}
          {singleNode && <Button type="button" size="sm" variant="outline" onClick={duplicateSelectedNode} disabled={diagram.nodes.length >= MAX_DIAGRAM_NODES}><Copy />Duplicate</Button>}
          <Button type="button" size="sm" variant="ghost" onClick={removeSelection}><Trash2 />Remove selected</Button>
        </div>}
      </div>}
      {diagram.title ? <div className="diagram-title border-b border-border bg-card px-4 py-2 text-center font-heading text-base font-extrabold text-foreground">{diagram.title}</div> : null}
      <div className={cn("diagram-surface relative w-full", expanded ? "min-h-0 flex-1" : "h-[360px]")} data-background={diagram.background ?? "default"} aria-label={editable ? "Diagram editor" : "Document diagram"}>
        {!editable && <div className="absolute right-2 top-2 z-10">{fullScreenButton}</div>}
        <ReactFlow<FlowNode, Edge>
          id={flowId} nodes={flow.nodes} edges={flow.edges} onInit={value => { instance.current = value; }}
          nodeTypes={nodeTypes}
          onNodesChange={changeNodes} onEdgesChange={changeEdges} onConnect={connect}
          nodesDraggable={editable} nodesConnectable={editable && diagram.edges.length < MAX_DIAGRAM_EDGES}
          nodesFocusable={editable} edgesFocusable={editable} elementsSelectable={editable} edgesReconnectable={false}
          snapToGrid={snapToGrid} snapGrid={[20, 20]}
          nodeExtent={[[-MAX_DIAGRAM_COORDINATE, -MAX_DIAGRAM_COORDINATE], [MAX_DIAGRAM_COORDINATE, MAX_DIAGRAM_COORDINATE]]}
          deleteKeyCode={null} fitView fitViewOptions={{ padding: 0.15, maxZoom: 1 }} panOnScroll={false} zoomOnScroll={false} minZoom={0.1} maxZoom={4}
        >
          <Background />
          <Controls showInteractive={false} />
          {editable && showMinimap && <MiniMap pannable zoomable position="bottom-right" />}
        </ReactFlow>
        {editable && !diagram.nodes.length ? <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted-foreground">
          <p>Add a node to start, or start with a template:</p>
          <div className="flex flex-wrap justify-center gap-2">
            {TEMPLATES.map(template => <Button key={template.key} type="button" size="sm" variant="outline" onClick={() => addTemplate(template)}>{template.label}</Button>)}
          </div>
        </div> : null}
        {!editable && !diagram.nodes.length && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Empty diagram</div>}
      </div>
    </div>
  );

  return expanded ? createPortal(content, document.body) : content;
}
