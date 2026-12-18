"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import {
  ReactFlow, Background, Controls,
  type Edge, type ReactFlowInstance, type NodeChangeset, type EdgeChangeset, type Connection,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  AlignHorizontalDistributeCenter, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd, AlignHorizontalJustifyStart,
  AlignVerticalDistributeCenter, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, BringToFront,
  Copy, FileDown, Lock, Maximize2, Minimize2, SendToBack, Trash2, Unlock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { notify } from "@/lib/notifications/client";
import {
  alignMermaidNodes, distributeMermaidNodes, sourceToMermaidFlow,
  type MermaidFlow, type MermaidFlowNode,
} from "@/lib/documents/mermaid-flow";
import { mermaidFlowToReactFlow, mermaidNodeTypes, type MermaidFlowNode as FlowNode } from "./mermaid-flow-nodes";

const COLORS: { value: NonNullable<MermaidFlowNode["data"]["color"]>; label: string; swatch: string }[] = [
  { value: "slate", label: "Slate", swatch: "#94a3b8" },
  { value: "blue", label: "Blue", swatch: "#60a5fa" },
  { value: "green", label: "Green", swatch: "#4ade80" },
  { value: "amber", label: "Amber", swatch: "#fbbf24" },
  { value: "red", label: "Red", swatch: "#f87171" },
  { value: "purple", label: "Purple", swatch: "#a78bfa" },
  { value: "pink", label: "Pink", swatch: "#f472b6" },
  { value: "teal", label: "Teal", swatch: "#2dd4bf" },
  { value: "orange", label: "Orange", swatch: "#fb923c" },
  { value: "gray", label: "Gray", swatch: "#9ca3af" },
];
const ALIGN_OPTIONS = [
  { value: "left", label: "Align nodes left", icon: AlignHorizontalJustifyStart },
  { value: "center", label: "Align nodes center", icon: AlignHorizontalJustifyCenter },
  { value: "right", label: "Align nodes right", icon: AlignHorizontalJustifyEnd },
  { value: "top", label: "Align nodes top", icon: AlignVerticalJustifyStart },
  { value: "middle", label: "Align nodes middle", icon: AlignVerticalJustifyCenter },
  { value: "bottom", label: "Align nodes bottom", icon: AlignVerticalJustifyEnd },
] as const;

function nextEdgeId(edges: { id: string }[]) {
  const ids = new Set(edges.map(edge => edge.id));
  let index = 1;
  while (ids.has(`e${index}`)) index++;
  return `e${index}`;
}

function nextNodeId(nodes: { id: string }[]) {
  const ids = new Set(nodes.map(node => node.id));
  let index = 1;
  while (ids.has(`n${index}`)) index++;
  return `n${index}`;
}

export default function MermaidFlowEditor({ state, onChange }: { state: MermaidFlow; onChange: (state: MermaidFlow) => void }) {
  const flowId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [flow, setFlow] = useState(() => mermaidFlowToReactFlow(state));
  const [expanded, setExpanded] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const instance = useRef<ReactFlowInstance<FlowNode, Edge> | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLTextAreaElement>(null);
  if (flow.state !== state) setFlow(mermaidFlowToReactFlow(state, flow));

  useEffect(() => {
    const frame = requestAnimationFrame(() => { void instance.current?.fitView({ padding: 0.15, maxZoom: 1 }); });
    return () => cancelAnimationFrame(frame);
  }, [state.nodes.length, expanded]);

  useEffect(() => {
    if (!expanded) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault(); event.stopPropagation(); setExpanded(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener("keydown", onKeyDown, true); };
  }, [expanded]);

  const selectedNodes = flow.nodes.filter(node => node.selected);
  const selectedEdges = flow.edges.filter(edge => edge.selected);
  const singleNode = selectedNodes.length === 1 && selectedEdges.length === 0 ? selectedNodes[0] : undefined;
  const singleEdge = selectedEdges.length === 1 && selectedNodes.length === 0 ? selectedEdges[0] : undefined;
  const selectableSelectedNodes = selectedNodes.filter(node => !node.data.locked);
  const allSelectedLocked = selectedNodes.length > 0 && selectedNodes.every(node => node.data.locked);
  const singleNodeColor = singleNode ? (singleNode.data.color ?? (singleNode.data.kind === "start" ? "green" : singleNode.data.kind === "end" ? "red" : singleNode.data.kind === "decision" ? "blue" : singleNode.data.kind === "note" ? "amber" : "slate")) : undefined;

  function changeNodes(changes: NodeChangeset<FlowNode>) {
    setFlow(current => ({ ...current, nodes: changes.applyTo(current.nodes) }));
    const positions = new Map(changes.getByType("position").flatMap(change => change.position && !change.dragging ? [[change.id, change.position] as const] : []));
    if (!positions.size) return;
    const nodes = state.nodes.map(node => positions.has(node.id) && !node.data.locked ? { ...node, position: positions.get(node.id)! } : node);
    if (nodes.some((node, index) => node.position.x !== state.nodes[index]!.position.x || node.position.y !== state.nodes[index]!.position.y)) {
      onChange({ ...state, nodes });
    }
  }

  function changeEdges(changes: EdgeChangeset<Edge>) {
    setFlow(current => ({ ...current, edges: changes.applyTo(current.edges) }));
  }

  function connect(connection: Connection) {
    if (!connection.source || !connection.target || state.edges.length >= 300) return;
    if (!state.nodes.some(node => node.id === connection.source) || !state.nodes.some(node => node.id === connection.target)) return;
    onChange({ ...state, edges: [...state.edges, {
      id: nextEdgeId(state.edges), source: connection.source, target: connection.target, type: "smoothstep", arrow: "end",
    }] });
  }

  function changeSource(value: string) {
    const parsed = sourceToMermaidFlow(value, state);
    if (!parsed.state) { setParseError(parsed.error ?? "Invalid Mermaid syntax."); onChange({ ...state, source: value }); return; }
    setParseError(null);
    onChange(parsed.state);
  }

  function rename(label: string) {
    if (singleNode) {
      onChange({ ...state, nodes: state.nodes.map(node => node.id === singleNode.id ? { ...node, data: { ...node.data, label } } : node) });
    } else if (singleEdge) {
      onChange({ ...state, edges: state.edges.map(edge => edge.id === singleEdge.id ? { ...edge, label: label || undefined } : edge) });
    }
  }

  function setNodeColor(color: NonNullable<MermaidFlowNode["data"]["color"]>) {
    const ids = new Set(selectableSelectedNodes.map(node => node.id));
    if (!ids.size) return;
    onChange({ ...state, nodes: state.nodes.map(node => ids.has(node.id) ? { ...node, data: { ...node.data, color } } : node) });
  }

  function align(mode: Parameters<typeof alignMermaidNodes>[2]) {
    const ids = selectableSelectedNodes.map(node => node.id);
    const nodes = alignMermaidNodes(state.nodes, ids, mode);
    if (nodes !== state.nodes) onChange({ ...state, nodes });
  }

  function distribute(axis: "horizontal" | "vertical") {
    const ids = selectableSelectedNodes.map(node => node.id);
    const nodes = distributeMermaidNodes(state.nodes, ids, axis);
    if (nodes !== state.nodes) onChange({ ...state, nodes });
  }

  function duplicateSelected() {
    if (!selectableSelectedNodes.length) return;
    const ids = new Set(selectableSelectedNodes.map(node => node.id));
    const usedNodes = [...state.nodes];
    const map = new Map<string, string>();
    for (const node of state.nodes) {
      if (!ids.has(node.id)) continue;
      const id = nextNodeId(usedNodes);
      usedNodes.push({ ...node, id, data: { ...node.data, locked: undefined } });
      map.set(node.id, id);
    }
    if (!map.size) return;
    const duplicated = state.nodes.filter(node => ids.has(node.id)).map(node => ({
      ...node,
      id: map.get(node.id)!,
      position: { x: node.position.x + 40, y: node.position.y + 40 },
      data: { ...node.data, locked: undefined },
    }));
    const usedEdges = [...state.edges];
    const edges = [...state.edges];
    for (const edge of state.edges) {
      if (!map.has(edge.source) || !map.has(edge.target)) continue;
      const id = nextEdgeId(usedEdges);
      usedEdges.push({ ...edge, id });
      edges.push({ ...edge, id, source: map.get(edge.source)!, target: map.get(edge.target)! });
    }
    onChange({ ...state, nodes: [...state.nodes, ...duplicated], edges });
  }

  function deleteSelected() {
    const removableNodeIds = new Set(selectableSelectedNodes.map(node => node.id));
    const edgeIds = new Set(selectedEdges.map(edge => edge.id));
    if (!removableNodeIds.size && !edgeIds.size) return;
    onChange({
      ...state,
      nodes: state.nodes.filter(node => !removableNodeIds.has(node.id)),
      edges: state.edges.filter(edge => !edgeIds.has(edge.id) && !removableNodeIds.has(edge.source) && !removableNodeIds.has(edge.target)),
    });
  }

  function toggleLock() {
    if (!selectedNodes.length) return;
    const ids = new Set(selectedNodes.map(node => node.id));
    const lock = !allSelectedLocked;
    onChange({ ...state, nodes: state.nodes.map(node => ids.has(node.id) ? { ...node, data: { ...node.data, locked: lock || undefined } } : node) });
  }

  function reorder(toFront: boolean) {
    if (!selectedNodes.length) return;
    const ids = new Set(selectedNodes.map(node => node.id));
    const picked = state.nodes.filter(node => ids.has(node.id));
    const rest = state.nodes.filter(node => !ids.has(node.id));
    onChange({ ...state, nodes: toFront ? [...rest, ...picked] : [...picked, ...rest] });
  }

  async function exportPng() {
    if (!canvasRef.current || exporting) return;
    setExporting(true);
    try {
      const { toPng } = await import("html-to-image");
      const dataUrl = await toPng(canvasRef.current, { cacheBust: true, pixelRatio: 2, backgroundColor: "#ffffff" });
      const link = document.createElement("a");
      link.download = "mermaid-diagram.png";
      link.href = dataUrl;
      link.click();
      notify.success("Diagram exported", "PNG downloaded.", "mermaid-flow-export");
    } catch (error) {
      notify.error("Diagram not exported", error instanceof Error ? error.message : "Try again.", "mermaid-flow-export");
    } finally {
      setExporting(false);
    }
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (event.key !== "Delete" && event.key !== "Backspace") return;
    if ((event.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) return;
    if (!selectedNodes.length && !selectedEdges.length) return;
    event.preventDefault();
    deleteSelected();
  }

  const fullScreenButton = (
    <Button type="button" size="sm" variant="outline" onClick={() => setExpanded(value => !value)} aria-label={expanded ? "Exit full screen" : "Full screen Mermaid editor"}>
      {expanded ? <Minimize2 /> : <Maximize2 />}<span>{expanded ? "Exit full screen" : "Full screen"}</span>
    </Button>
  );

  const content = (
    <div contentEditable={false}
      className={cn("mermaid-flow-editor document-diagram overflow-hidden rounded-lg border border-border bg-card text-foreground",
        expanded ? "fixed inset-0 z-[100] flex h-[100dvh] w-screen flex-col rounded-none border-0 shadow-2xl" : "my-3")}
      data-document-diagram="true" onKeyDown={handleKeyDown}>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted p-2">
        <span className="px-1 text-[11px] font-bold uppercase text-muted-foreground">Mermaid</span>
        <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label="Align nodes">
          {ALIGN_OPTIONS.map(option => {
            const Icon = option.icon;
            return <Button key={option.value} type="button" size="icon-sm" variant="outline" aria-label={option.label} title={option.label}
              disabled={selectableSelectedNodes.length < 2} onClick={() => align(option.value)}><Icon /></Button>;
          })}
        </div>
        <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label="Distribute nodes">
          <Button type="button" size="icon-sm" variant="outline" aria-label="Distribute horizontally" title="Distribute horizontally"
            disabled={selectableSelectedNodes.length < 3} onClick={() => distribute("horizontal")}><AlignHorizontalDistributeCenter /></Button>
          <Button type="button" size="icon-sm" variant="outline" aria-label="Distribute vertically" title="Distribute vertically"
            disabled={selectableSelectedNodes.length < 3} onClick={() => distribute("vertical")}><AlignVerticalDistributeCenter /></Button>
        </div>
        {singleNode && <Textarea ref={labelRef} className="nodrag nowheel min-h-16 min-w-44 flex-1 py-1.5 text-sm" rows={2} aria-label="Node label"
          value={singleNode.data.label} maxLength={200} onChange={event => rename(event.target.value)} />}
        {singleEdge && <Input compact className="nodrag nowheel min-w-36 flex-1" aria-label="Connection label"
          value={String(singleEdge.label ?? "")} maxLength={200}
          onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} onChange={event => rename(event.target.value)} />}
        {selectedNodes.length > 0 && <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Node background color">
          {COLORS.map(option => {
            const selected = singleNode ? singleNodeColor === option.value : selectableSelectedNodes.length > 0 && selectableSelectedNodes.every(node => (node.data.color ?? "slate") === option.value);
            return <button key={option.value} type="button" aria-label={`Set node background color ${option.label}`} title={option.label} aria-pressed={selected}
              disabled={!selectableSelectedNodes.length}
              onClick={() => setNodeColor(option.value)}
              className={cn("size-5 rounded-full border-2 transition-transform hover:scale-110 disabled:opacity-40", selected ? "border-foreground ring-2 ring-primary ring-offset-1" : "border-border")}
              style={{ background: option.swatch }} />;
          })}
        </div>}
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Selection actions">
          <Button type="button" size="sm" variant="outline" disabled={!selectableSelectedNodes.length} onClick={duplicateSelected} title="Duplicate selected"><Copy />Duplicate</Button>
          <Button type="button" size="sm" variant="outline" disabled={!selectedNodes.length} onClick={toggleLock} aria-pressed={allSelectedLocked} title={allSelectedLocked ? "Unlock selected" : "Lock selected"}>
            {allSelectedLocked ? <Unlock /> : <Lock />}<span>{allSelectedLocked ? "Unlock" : "Lock"}</span>
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={!selectedNodes.length} onClick={() => reorder(true)} title="Bring selected to front"><BringToFront /></Button>
          <Button type="button" size="sm" variant="outline" disabled={!selectedNodes.length} onClick={() => reorder(false)} title="Send selected to back"><SendToBack /></Button>
          <Button type="button" size="sm" variant="ghost" disabled={!selectedNodes.length && !selectedEdges.length} onClick={deleteSelected}><Trash2 />Delete</Button>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          <Button type="button" size="sm" variant="outline" disabled={exporting} onClick={() => void exportPng()}><FileDown />{exporting ? "Exporting…" : "Export PNG"}</Button>
          {fullScreenButton}
        </div>
      </div>
      <div className={cn("grid min-h-0", expanded ? "flex-1" : "h-[540px]",
        "grid-cols-1 grid-rows-[200px_minmax(0,1fr)] lg:grid-cols-[minmax(240px,34%)_1fr] lg:grid-rows-1")}>
        <div className="flex min-h-0 flex-col border-b border-border lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between border-b border-border bg-card px-3 py-1.5">
            <span className="text-[11px] font-bold uppercase text-muted-foreground">Mermaid source</span>
            <span className="text-[11px] text-muted-foreground">{state.nodes.length} nodes · {state.edges.length} edges</span>
          </div>
          <textarea value={state.source} onChange={event => changeSource(event.target.value)} spellCheck={false} aria-label="Mermaid source"
            className="min-h-0 flex-1 resize-none bg-card p-3 font-mono text-xs leading-5 outline-none" wrap="off" />
          {parseError && <p role="alert" className="border-t border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{parseError}</p>}
        </div>
        <div ref={canvasRef} className="diagram-surface relative min-h-0 w-full" data-background="default" aria-label="Mermaid diagram canvas">
          <ReactFlow<FlowNode, Edge>
            id={flowId} nodes={flow.nodes} edges={flow.edges} nodeTypes={mermaidNodeTypes}
            onInit={value => { instance.current = value; }}
            onNodesChange={changeNodes} onEdgesChange={changeEdges} onConnect={connect}
            onNodeDoubleClick={(_, node) => {
              setFlow(current => ({ ...current, nodes: current.nodes.map(item => ({ ...item, selected: item.id === node.id })), edges: current.edges.map(item => ({ ...item, selected: false })) }));
              requestAnimationFrame(() => labelRef.current?.focus());
            }}
            nodesDraggable nodesConnectable elementsSelectable
            nodeExtent={[[-1000000, -1000000], [1000000, 1000000]]}
            deleteKeyCode={null} fitView fitViewOptions={{ padding: 0.15, maxZoom: 1 }} panOnScroll={false} zoomOnScroll={false} minZoom={0.1} maxZoom={4}
          >
            <Background />
            <Controls showInteractive={false} />
          </ReactFlow>
          {!state.nodes.length && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Paste Mermaid flowchart code to render the canvas.</div>}
        </div>
      </div>
    </div>
  );
  return expanded ? createPortal(content, document.body) : content;
}
