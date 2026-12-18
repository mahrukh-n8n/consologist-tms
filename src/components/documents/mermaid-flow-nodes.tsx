"use client";

import { Handle, Position, MarkerType, type Node, type Edge, type NodeProps } from "@xyflow/react";
import { Lock } from "lucide-react";
import type { MermaidFlow } from "@/lib/documents/mermaid-flow";

export type MermaidFlowNode = Node<MermaidFlow["nodes"][number]["data"]>;
export type MermaidFlowEdge = Edge;

const EDGE_COLORS: Record<string, string> = {
  slate: "#64748b", blue: "#2563eb", green: "#16a34a", amber: "#d97706", red: "#dc2626",
  purple: "#7c3aed", pink: "#db2777", teal: "#0d9488", orange: "#ea580c", gray: "#4b5563",
};

export function MermaidNode({ data }: NodeProps<MermaidFlowNode>) {
  const kind = data.kind ?? "process";
  const color = data.color ?? (kind === "start" ? "green" : kind === "end" ? "red" : kind === "decision" ? "blue" : kind === "note" ? "amber" : "slate");
  return (
    <div className="diagram-node" data-kind={kind} data-color={color} data-locked={data.locked ? "true" : undefined}>
      <Handle type="target" position={Position.Top} className="diagram-handle" />
      <div className="diagram-node-shape">
        <span className="diagram-node-label">{data.label || "Untitled"}</span>
      </div>
      {data.locked ? <span className="diagram-node-lock" aria-label="Locked"><Lock /></span> : null}
      <Handle type="source" position={Position.Bottom} className="diagram-handle" />
    </div>
  );
}

export const mermaidNodeTypes = { diagram: MermaidNode };

export function mermaidFlowToReactFlow(state: MermaidFlow, previous?: { nodes: MermaidFlowNode[]; edges: Edge[] }) {
  const oldNodes = new Map(previous?.nodes.map(node => [node.id, node]));
  const oldEdges = new Map(previous?.edges.map(edge => [edge.id, edge]));
  return {
    state,
    nodes: state.nodes.map<MermaidFlowNode>(node => ({
      ...oldNodes.get(node.id), ...node, type: "diagram",
      draggable: !node.data.locked, connectable: !node.data.locked,
    })),
    edges: state.edges.map<MermaidFlowEdge>(edge => {
      const arrow = edge.arrow ?? "end";
      const color = EDGE_COLORS[edge.color ?? "slate"] ?? EDGE_COLORS.slate!;
      const marker = { type: MarkerType.ArrowClosed, color, width: 16, height: 16 };
      const dash = edge.style === "dashed" ? "8 5" : edge.style === "dotted" ? "2 4" : undefined;
      return {
        ...edge,
        selected: oldEdges.get(edge.id)?.selected,
        type: edge.type ?? "smoothstep",
        className: `diagram-edge diagram-edge-${edge.color ?? "slate"}`,
        style: dash ? { strokeDasharray: dash } : undefined,
        markerStart: arrow === "start" || arrow === "both" ? marker : undefined,
        markerEnd: arrow === "end" || arrow === "both" ? marker : undefined,
      };
    }),
  };
}
