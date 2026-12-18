"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ReactFlow, Background, Controls, MiniMap, Handle, Position, MarkerType,
  type Node, type Edge, type NodeProps, type ReactFlowInstance, type NodeChangeset, type EdgeChangeset, type Connection,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Activity, CircleStop, Copy, Diamond, LayoutGrid, Map as MapIcon, Maximize2, Minimize2, Play, Square, StickyNote, Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  MAX_DIAGRAM_COORDINATE, MAX_DIAGRAM_EDGES, MAX_DIAGRAM_LABEL, MAX_DIAGRAM_NODES,
  layoutDiagram, type Diagram, type DiagramColor, type DiagramEdgeType, type DiagramNodeKind,
} from "@/lib/documents/diagrams";

type FlowNode = Node<Diagram["nodes"][number]["data"]>;

const NODE_KIND_OPTIONS: { value: DiagramNodeKind; label: string; addLabel: string; defaultColor: DiagramColor; icon: typeof Play }[] = [
  { value: "start", label: "Start", addLabel: "Start", defaultColor: "green", icon: Play },
  { value: "process", label: "Step", addLabel: "Step", defaultColor: "slate", icon: Square },
  { value: "decision", label: "Decision", addLabel: "Decision", defaultColor: "blue", icon: Diamond },
  { value: "end", label: "End", addLabel: "End", defaultColor: "red", icon: CircleStop },
  { value: "note", label: "Note", addLabel: "Note", defaultColor: "amber", icon: StickyNote },
];
const NODE_COLOR_OPTIONS: { value: DiagramColor; label: string; swatch: string }[] = [
  { value: "slate", label: "Slate", swatch: "#94a3b8" },
  { value: "blue", label: "Blue", swatch: "#60a5fa" },
  { value: "green", label: "Green", swatch: "#4ade80" },
  { value: "amber", label: "Amber", swatch: "#fbbf24" },
  { value: "red", label: "Red", swatch: "#f87171" },
  { value: "purple", label: "Purple", swatch: "#a78bfa" },
];
const EDGE_TYPE_OPTIONS: { value: DiagramEdgeType; label: string }[] = [
  { value: "default", label: "Curved" },
  { value: "straight", label: "Straight" },
  { value: "step", label: "Step" },
  { value: "smoothstep", label: "Smooth" },
];

function defaultColor(kind: DiagramNodeKind): DiagramColor {
  return NODE_KIND_OPTIONS.find(option => option.value === kind)?.defaultColor ?? "slate";
}

function DiagramNode({ data }: NodeProps<FlowNode>) {
  const kind = data.kind ?? "process";
  const color = data.color ?? defaultColor(kind);
  return (
    <div className="diagram-node" data-kind={kind} data-color={color}>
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
    edges: diagram.edges.map<Edge>(edge => ({
      ...edge,
      selected: oldEdges.get(edge.id)?.selected,
      markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
    })),
  };
}

export default function DiagramCanvas({ diagram, onChange }: { diagram: Diagram; onChange?: (diagram: Diagram) => void }) {
  const flowId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [flow, setFlow] = useState(() => flowState(diagram));
  const [expanded, setExpanded] = useState(false);
  const [showMinimap, setShowMinimap] = useState(false);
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
  const effectiveNodeColor = singleNode ? singleNode.data.color ?? defaultColor(singleNode.data.kind ?? "process") : undefined;
  const effectiveEdgeType = singleEdge?.type ?? "default";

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
      data: { label: NODE_KIND_OPTIONS.find(option => option.value === kind)?.addLabel ?? "New step", kind },
    };
    let edges = diagram.edges;
    if (selected && kind !== "note" && kind !== "start" && edges.length < MAX_DIAGRAM_EDGES) {
      edges = [...edges, { id: nextId("edge", edges), source: selected.id, target: id }];
    }
    onChange({ ...diagram, nodes: [...diagram.nodes, node], edges });
  }

  function connect(connection: Connection) {
    if (!onChange || diagram.edges.length >= MAX_DIAGRAM_EDGES) return;
    if (!diagram.nodes.some(node => node.id === connection.source) || !diagram.nodes.some(node => node.id === connection.target)) return;
    onChange({ ...diagram, edges: [...diagram.edges, { id: nextId("edge", diagram.edges), source: connection.source, target: connection.target }] });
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

  function updateSelectedEdge(patch: Partial<Pick<Diagram["edges"][number], "type" | "animated">>) {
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

  function arrange() {
    if (!onChange || !diagram.nodes.length) return;
    onChange(layoutDiagram(diagram));
  }

  function removeSelection() {
    const nodeIds = new Set(selectedNodes.map(node => node.id));
    const edgeIds = new Set(selectedEdges.map(edge => edge.id));
    onChange?.({ ...diagram, nodes: diagram.nodes.filter(node => !nodeIds.has(node.id)),
      edges: diagram.edges.filter(edge => !edgeIds.has(edge.id) && !nodeIds.has(edge.source) && !nodeIds.has(edge.target)) });
  }

  const fullScreenButton = (
    <Button type="button" size="sm" variant="outline" onClick={() => setExpanded(value => !value)} aria-pressed={expanded}
      aria-label={expanded ? "Exit full screen" : "Full screen diagram"} title={expanded ? "Exit full screen" : "Full screen"}>
      {expanded ? <Minimize2 /> : <Maximize2 />}<span>{expanded ? "Exit full screen" : "Full screen"}</span>
    </Button>
  );

  const content = (
    <div contentEditable={false}
      className={cn("document-diagram overflow-hidden rounded-lg border border-border bg-card text-foreground",
        expanded ? "fixed inset-0 z-[100] flex h-[100dvh] w-screen flex-col rounded-none border-0 shadow-2xl" : "my-3")}
      data-document-diagram="true"
      onKeyDown={event => event.stopPropagation()}>
      {editable && <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted p-2">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Add node">
          <span className="px-1 text-[11px] font-bold uppercase text-muted-foreground">Add</span>
          {NODE_KIND_OPTIONS.map(option => {
            const Icon = option.icon;
            return <Button key={option.value} type="button" size="sm" variant="outline" onClick={() => addNode(option.value)}
              disabled={diagram.nodes.length >= MAX_DIAGRAM_NODES} title={`Add ${option.addLabel.toLowerCase()} node`} aria-label={`Add ${option.addLabel} node`}>
              <Icon />{option.addLabel}
            </Button>;
          })}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          <Button type="button" size="sm" variant="outline" onClick={arrange} disabled={!diagram.nodes.length} title="Arrange nodes in layers">
            <LayoutGrid /><span>Tidy</span>
          </Button>
          <Button type="button" size="sm" variant={showMinimap ? "default" : "outline"} aria-pressed={showMinimap} onClick={() => setShowMinimap(value => !value)} title="Toggle minimap">
            <MapIcon /><span>Minimap</span>
          </Button>
          {fullScreenButton}
        </div>
        {(singleNode || singleEdge || selectedNodes.length > 1) && <div className="flex w-full flex-wrap items-center gap-1.5 border-t border-border pt-1.5">
          {(singleNode || singleEdge) && <Input compact className="nodrag nowheel min-w-32 flex-1" aria-label={singleEdge ? "Connection label" : "Node label"}
            value={singleEdge ? String(singleEdge.label ?? "") : (singleNode?.data.label ?? "")} maxLength={MAX_DIAGRAM_LABEL}
            onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} onChange={event => rename(event.target.value)} />}
          {selectedNodes.length > 1 && <span className="px-1 text-xs font-semibold text-muted-foreground">{selectedNodes.length} nodes selected</span>}
          {singleNode && <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Node type">
            <span className="px-1 text-[11px] font-bold uppercase text-muted-foreground">Type</span>
            {NODE_KIND_OPTIONS.map(option => {
              const selectedKind = (singleNode.data.kind ?? "process") === option.value;
              return <Button key={option.value} type="button" size="sm" variant={selectedKind ? "default" : "outline"} aria-pressed={selectedKind}
                onClick={() => updateSelectedNodes({ kind: option.value })}>{option.label}</Button>;
            })}
          </div>}
          {selectedNodes.length > 0 && <div className="flex items-center gap-1" role="group" aria-label="Node color">
            <span className="px-1 text-[11px] font-bold uppercase text-muted-foreground">Color</span>
            {NODE_COLOR_OPTIONS.map(option => {
              const selectedColor = singleNode ? effectiveNodeColor === option.value : selectedNodes.every(node => (node.data.color ?? defaultColor(node.data.kind ?? "process")) === option.value);
              return <button key={option.value} type="button" aria-label={`Set node color ${option.label}`} title={option.label} aria-pressed={selectedColor}
                onClick={() => updateSelectedNodes({ color: option.value })}
                className={cn("size-6 rounded-full border-2 transition-transform hover:scale-110", selectedColor ? "border-foreground ring-2 ring-primary ring-offset-1" : "border-border")}
                style={{ background: option.swatch }} />;
            })}
          </div>}
          {singleEdge && <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Connection style">
            <span className="px-1 text-[11px] font-bold uppercase text-muted-foreground">Line</span>
            {EDGE_TYPE_OPTIONS.map(option => {
              const selected = effectiveEdgeType === option.value;
              return <Button key={option.value} type="button" size="sm" variant={selected ? "default" : "outline"} aria-pressed={selected}
                onClick={() => updateSelectedEdge({ type: option.value })}>{option.label}</Button>;
            })}
            <Button type="button" size="sm" variant={singleEdge.animated ? "default" : "outline"} aria-pressed={Boolean(singleEdge.animated)}
              onClick={() => updateSelectedEdge({ animated: !singleEdge.animated })}><Activity />Animate</Button>
          </div>}
          {singleNode && <Button type="button" size="sm" variant="outline" onClick={duplicateSelectedNode} disabled={diagram.nodes.length >= MAX_DIAGRAM_NODES}><Copy />Duplicate</Button>}
          <Button type="button" size="sm" variant="ghost" onClick={removeSelection}><Trash2 />Remove selected</Button>
        </div>}
      </div>}
      <div className={cn("relative w-full", expanded ? "min-h-0 flex-1" : "h-[360px]")} aria-label={editable ? "Diagram editor" : "Document diagram"}>
        {!editable && <div className="absolute right-2 top-2 z-10">{fullScreenButton}</div>}
        <ReactFlow<FlowNode, Edge>
          id={flowId} nodes={flow.nodes} edges={flow.edges} onInit={value => { instance.current = value; }}
          nodeTypes={nodeTypes}
          onNodesChange={changeNodes} onEdgesChange={changeEdges} onConnect={connect}
          nodesDraggable={editable} nodesConnectable={editable && diagram.edges.length < MAX_DIAGRAM_EDGES}
          nodesFocusable={editable} edgesFocusable={editable} elementsSelectable={editable} edgesReconnectable={false}
          nodeExtent={[[-MAX_DIAGRAM_COORDINATE, -MAX_DIAGRAM_COORDINATE], [MAX_DIAGRAM_COORDINATE, MAX_DIAGRAM_COORDINATE]]}
          deleteKeyCode={null} fitView fitViewOptions={{ padding: 0.15, maxZoom: 1 }} panOnScroll={false} zoomOnScroll={false} minZoom={0.1} maxZoom={4}
        >
          <Background />
          <Controls showInteractive={false} />
          {editable && showMinimap && <MiniMap pannable zoomable position="bottom-right" />}
        </ReactFlow>
        {!diagram.nodes.length && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">{editable ? "Add a node to start the diagram." : "Empty diagram"}</div>}
      </div>
    </div>
  );

  return expanded ? createPortal(content, document.body) : content;
}
