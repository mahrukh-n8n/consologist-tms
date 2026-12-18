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
  const themed = !data.color && !data.fill;
  const style: Record<string, string> = {};
  if (data.fill) style["--diagram-bg"] = data.fill;
  if (data.stroke) style["--diagram-border"] = data.stroke;
  if (data.textColor) style["--diagram-fg"] = data.textColor;
  return (
    <div className="diagram-node" data-kind={kind} data-color={color} data-themed={themed ? "true" : undefined}
      data-align={data.align ?? "center"} data-size={data.fontSize ?? "md"}
      data-locked={data.locked ? "true" : undefined} style={style}>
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
      const color = edge.stroke ?? EDGE_COLORS[edge.color ?? "slate"] ?? EDGE_COLORS.slate!;
      const marker = { type: MarkerType.ArrowClosed, color, width: 16, height: 16 };
      const dash = edge.style === "dashed" ? "8 5" : edge.style === "dotted" ? "2 4" : undefined;
      const dark = state.theme === "dark";
      return {
        ...edge,
        selected: oldEdges.get(edge.id)?.selected,
        type: edge.type ?? "smoothstep",
        className: `diagram-edge diagram-edge-${edge.color ?? "slate"}`,
        // Inline stroke/fill keep exported PNG edges visible: html-to-image does not
        // reliably resolve SVG path paint supplied through CSS custom properties.
        style: { stroke: color, strokeWidth: 2, fill: "none", ...(dash ? { strokeDasharray: dash } : {}) },
        labelStyle: { fill: dark ? "#f1f5f9" : "#0f172a", fontSize: "11px", fontWeight: 700 },
        labelBgStyle: { fill: dark ? "#1e293b" : "#ffffff", fillOpacity: 0.92 },
        labelBgPadding: [4, 2] as [number, number],
        labelBgBorderRadius: 4,
        markerStart: arrow === "start" || arrow === "both" ? marker : undefined,
        markerEnd: arrow === "end" || arrow === "both" ? marker : undefined,
      };
    }),
  };
}
