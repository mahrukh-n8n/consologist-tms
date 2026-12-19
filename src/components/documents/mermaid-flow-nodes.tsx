"use client";

import { Fragment } from "react";
import { Handle, Position, MarkerType, type Node, type Edge, type NodeProps } from "@xyflow/react";
import { Lock } from "lucide-react";
import { decodeMermaidLabel, mermaidDirection, wrapMermaidLabel, type MermaidDirection, type MermaidFlow } from "@/lib/documents/mermaid-flow";

export type MermaidNoteData = {
  noteCount?: number;
  noteActive?: boolean;
  noteSelected?: boolean;
};
export type MermaidFlowNode = Node<MermaidFlow["nodes"][number]["data"] & MermaidNoteData>;
export type MermaidGroupData = {
  label: string;
  direction?: MermaidDirection;
  fill?: string;
  stroke?: string;
  textColor?: string;
} & MermaidNoteData;
export type MermaidGroupNode = Node<MermaidGroupData, "diagramGroup">;
export type MermaidCanvasNode = MermaidFlowNode | MermaidGroupNode;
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
  const label = wrapMermaidLabel(data.label || "Untitled");
  return (
    <div className="diagram-node" data-kind={kind} data-color={color} data-themed={themed ? "true" : undefined}
      data-align={data.align ?? "center"} data-size={data.fontSize ?? "md"} data-note-active={data.noteActive ? "true" : undefined}
      data-note-selected={data.noteSelected ? "true" : undefined}
      data-locked={data.locked ? "true" : undefined} style={style}>
      <Handle id="top" type="target" position={Position.Top} className="diagram-handle" />
      <Handle id="left" type="target" position={Position.Left} className="diagram-handle" />
      <div className="diagram-node-shape">
        <span className="diagram-node-label">
          {label.map((line, index) => <Fragment key={index}>{index > 0 ? <br /> : null}{line}</Fragment>)}
        </span>
      </div>
      {data.locked ? <span className="diagram-node-lock" aria-label="Locked"><Lock /></span> : null}
      {data.noteCount ? <span className="diagram-node-note-badge" aria-label={`${data.noteCount} ${data.noteCount === 1 ? "note" : "notes"}`}>{data.noteCount}</span> : null}
      <Handle id="bottom" type="source" position={Position.Bottom} className="diagram-handle" />
      <Handle id="right" type="source" position={Position.Right} className="diagram-handle" />
    </div>
  );
}

export function MermaidGroupNode({ data }: NodeProps<MermaidGroupNode>) {
  const style = {
    background: data.fill ?? "#f8fafc",
    borderColor: data.stroke ?? "#94a3b8",
    color: data.textColor ?? "#0f172a",
  };
  return (
    <div className="diagram-group" style={style} data-note-active={data.noteActive ? "true" : undefined} data-note-selected={data.noteSelected ? "true" : undefined}>
      <Handle id="top" type="target" position={Position.Top} className="diagram-group-handle" isConnectable={false} />
      <Handle id="bottom" type="source" position={Position.Bottom} className="diagram-group-handle" isConnectable={false} />
      <Handle id="left" type="target" position={Position.Left} className="diagram-group-handle" isConnectable={false} />
      <Handle id="right" type="source" position={Position.Right} className="diagram-group-handle" isConnectable={false} />
      <div className="diagram-group-label">
        {data.label.split("\n").map((line, index) => <Fragment key={index}>{index > 0 ? <br /> : null}{line}</Fragment>)}
      </div>
      {data.noteCount ? <span className="diagram-group-note-badge" aria-label={`${data.noteCount} ${data.noteCount === 1 ? "note" : "notes"}`}>{data.noteCount}</span> : null}
    </div>
  );
}

export const mermaidNodeTypes = { diagram: MermaidNode, diagramGroup: MermaidGroupNode };

function sourceHandle(direction: MermaidDirection) {
  if (direction === "LR") return "right";
  if (direction === "RL") return "left";
  if (direction === "BT") return "top";
  return "bottom";
}
function targetHandle(direction: MermaidDirection) {
  if (direction === "LR") return "left";
  if (direction === "RL") return "right";
  if (direction === "BT") return "bottom";
  return "top";
}

export function mermaidFlowToReactFlow(state: MermaidFlow, previous?: { nodes: MermaidCanvasNode[]; edges: Edge[] }) {
  const oldNodes = new Map(previous?.nodes.map(node => [node.id, node]));
  const oldEdges = new Map(previous?.edges.map(edge => [edge.id, edge]));
  const direction = mermaidDirection(state.source);
  const groups = state.groups ?? [];
  const groupById = new Map(groups.map(group => [group.id, group]));
  const nodeGroup = new Map<string, string>();
  for (const group of groups) for (const id of group.nodeIds) if (!nodeGroup.has(id)) nodeGroup.set(id, group.id);
  const scopeOf = (id: string) => groupById.has(id) ? (groupById.get(id)!.parentId ?? null) : (nodeGroup.get(id) ?? null);
  const groupNodes: MermaidGroupNode[] = groups.map(group => ({
    id: group.id,
    type: "diagramGroup",
    position: group.position,
    data: {
      label: decodeMermaidLabel(group.label),
      direction: group.direction,
      fill: group.fill,
      stroke: group.stroke,
      textColor: group.textColor,
    },
    style: { width: group.width, height: group.height },
    className: "diagram-group-node",
    draggable: false,
    selectable: false,
    connectable: false,
    focusable: false,
    deletable: false,
    zIndex: -1,
  }));
  const nodes: MermaidCanvasNode[] = [
    ...groupNodes,
    ...state.nodes.map<MermaidFlowNode>(node => ({
      ...oldNodes.get(node.id), ...node, type: "diagram",
      data: { ...node.data, label: decodeMermaidLabel(node.data.label) },
      draggable: !node.data.locked, connectable: !node.data.locked,
    })),
  ];
  return {
    state,
    nodes,
    edges: state.edges.map<MermaidFlowEdge>(edge => {
      const arrow = edge.arrow ?? "end";
      const color = edge.stroke ?? EDGE_COLORS[edge.color ?? "slate"] ?? EDGE_COLORS.slate!;
      const marker = { type: MarkerType.ArrowClosed, color, width: 10, height: 10 };
      const dash = edge.style === "dashed" ? "8 5" : edge.style === "dotted" ? "2 4" : undefined;
      const dark = state.theme === "dark";
      const sourceScope = scopeOf(edge.source);
      const edgeDirection = (sourceScope === scopeOf(edge.target) && sourceScope ? groupById.get(sourceScope)?.direction : undefined) ?? direction;
      return {
        ...edge,
        selected: oldEdges.get(edge.id)?.selected,
        type: edge.type ?? "step",
        className: `diagram-edge diagram-edge-${edge.color ?? "slate"}`,
        // Inline stroke/fill keep exported PNG edges visible: html-to-image does not
        // reliably resolve SVG path paint supplied through CSS custom properties.
        style: { stroke: color, strokeWidth: 1.5, fill: "none", ...(dash ? { strokeDasharray: dash } : {}) },
        labelStyle: { fill: dark ? "#f1f5f9" : "#475569", fontSize: "16px", fontWeight: 500 },
        labelBgStyle: { fill: dark ? "#1e293b" : "#e2e8f0", fillOpacity: 0.95 },
        labelBgPadding: [5, 2] as [number, number],
        labelBgBorderRadius: 4,
        sourceHandle: sourceHandle(edgeDirection),
        targetHandle: targetHandle(edgeDirection),
        markerStart: arrow === "start" || arrow === "both" ? marker : undefined,
        markerEnd: arrow === "end" || arrow === "both" ? marker : undefined,
      };
    }),
  };
}
