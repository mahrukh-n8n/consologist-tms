"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ReactFlow, Background, Controls, MarkerType,
  type Node, type Edge, type ReactFlowInstance, type NodeChangeset, type EdgeChangeset, type Connection,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MAX_DIAGRAM_COORDINATE, MAX_DIAGRAM_EDGES, MAX_DIAGRAM_LABEL, MAX_DIAGRAM_NODES, type Diagram,
} from "@/lib/documents/diagrams";

type FlowNode = Node<Diagram["nodes"][number]["data"]>;

function nextId(prefix: string, items: { id: string }[]) {
  const ids = new Set(items.map(item => item.id));
  let index = 1;
  while (ids.has(`${prefix}-${index}`)) index++;
  return `${prefix}-${index}`;
}

function flowState(diagram: Diagram, previous?: { nodes: FlowNode[]; edges: Edge[] }) {
  const oldNodes = new Map(previous?.nodes.map(node => [node.id, node]));
  const oldEdges = new Map(previous?.edges.map(edge => [edge.id, edge]));
  return {
    diagram,
    nodes: diagram.nodes.map<FlowNode>(node => ({ ...oldNodes.get(node.id), ...node })),
    edges: diagram.edges.map<Edge>(edge => ({ ...edge, selected: oldEdges.get(edge.id)?.selected, markerEnd: { type: MarkerType.ArrowClosed } })),
  };
}

export default function DiagramCanvas({ diagram, onChange }: { diagram: Diagram; onChange?: (diagram: Diagram) => void }) {
  const flowId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [flow, setFlow] = useState(() => flowState(diagram));
  const instance = useRef<ReactFlowInstance<FlowNode, Edge> | null>(null);
  // Restore source edits and editor undo/redo while retaining canvas selection and measurements.
  if (flow.diagram !== diagram) setFlow(flowState(diagram, flow));

  useEffect(() => {
    // Newly added nodes should be visible even when the original diagram was zoomed in.
    void instance.current?.fitView({ maxZoom: 1 });
  }, [diagram.nodes.length]);

  const editable = onChange !== undefined;
  const selectedNodes = flow.nodes.filter(node => node.selected);
  const selectedEdges = flow.edges.filter(edge => edge.selected);
  const singleNode = selectedNodes.length === 1 && selectedEdges.length === 0 ? selectedNodes[0] : undefined;
  const singleEdge = selectedEdges.length === 1 && selectedNodes.length === 0 ? selectedEdges[0] : undefined;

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

  function addNode() {
    if (!onChange || diagram.nodes.length >= MAX_DIAGRAM_NODES) return;
    const last = diagram.nodes.at(-1);
    const height = flow.nodes.find(node => node.id === last?.id)?.measured?.height ?? 40;
    const position = last ? {
      x: last.position.x,
      y: Math.min(MAX_DIAGRAM_COORDINATE, last.position.y + height + 70),
    } : { x: 0, y: 0 };
    onChange({ ...diagram, nodes: [...diagram.nodes, { id: nextId("node", diagram.nodes), position, data: { label: "New step" } }] });
  }

  function connect(connection: Connection) {
    if (!onChange || diagram.edges.length >= MAX_DIAGRAM_EDGES) return;
    if (!diagram.nodes.some(node => node.id === connection.source) || !diagram.nodes.some(node => node.id === connection.target)) return;
    onChange({ ...diagram, edges: [...diagram.edges, { id: nextId("edge", diagram.edges), source: connection.source, target: connection.target }] });
  }

  function rename(label: string) {
    if (singleNode) onChange?.({ ...diagram, nodes: diagram.nodes.map(node => node.id === singleNode.id ? { ...node, data: { label } } : node) });
    else if (singleEdge) onChange?.({ ...diagram, edges: diagram.edges.map(edge => edge.id === singleEdge.id ? { ...edge, label } : edge) });
  }

  function removeSelection() {
    const nodeIds = new Set(selectedNodes.map(node => node.id));
    const edgeIds = new Set(selectedEdges.map(edge => edge.id));
    onChange?.({ ...diagram, nodes: diagram.nodes.filter(node => !nodeIds.has(node.id)),
      edges: diagram.edges.filter(edge => !edgeIds.has(edge.id) && !nodeIds.has(edge.source) && !nodeIds.has(edge.target)) });
  }

  return (
    <div contentEditable={false} className="document-diagram my-3 overflow-hidden rounded-lg border border-border bg-card text-foreground" data-document-diagram="true"
      onKeyDown={event => event.stopPropagation()}>
      {editable && <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted p-2">
        <Button type="button" size="sm" variant="outline" onClick={addNode} disabled={diagram.nodes.length >= MAX_DIAGRAM_NODES}><Plus /> Add node</Button>
        {(singleNode || singleEdge) && <Input compact className="nodrag nowheel min-w-28 flex-1" aria-label={singleNode ? "Node label" : "Connection label"}
          value={singleNode?.data.label ?? String(singleEdge?.label ?? "")} maxLength={MAX_DIAGRAM_LABEL} onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} onChange={event => rename(event.target.value)} />}
        {(selectedNodes.length > 0 || selectedEdges.length > 0) && <Button type="button" size="sm" variant="ghost" onClick={removeSelection}><Trash2 /> Remove selected</Button>}
      </div>}
      <div className="relative h-[360px] w-full" aria-label={editable ? "Diagram editor" : "Document diagram"}>
        <ReactFlow<FlowNode, Edge>
          id={flowId} nodes={flow.nodes} edges={flow.edges} onInit={value => { instance.current = value; }}
          onNodesChange={changeNodes} onEdgesChange={changeEdges} onConnect={connect}
          nodesDraggable={editable} nodesConnectable={editable && diagram.edges.length < MAX_DIAGRAM_EDGES}
          nodesFocusable={editable} edgesFocusable={editable} elementsSelectable={editable} edgesReconnectable={false}
          nodeExtent={[[-MAX_DIAGRAM_COORDINATE, -MAX_DIAGRAM_COORDINATE], [MAX_DIAGRAM_COORDINATE, MAX_DIAGRAM_COORDINATE]]}
          deleteKeyCode={null} fitView fitViewOptions={{ maxZoom: 1 }} panOnScroll={false} zoomOnScroll={false} minZoom={0.1} maxZoom={4}
        >
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
        {!diagram.nodes.length && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">{editable ? "Add a node to start the diagram." : "Empty diagram"}</div>}
      </div>
    </div>
  );
}
