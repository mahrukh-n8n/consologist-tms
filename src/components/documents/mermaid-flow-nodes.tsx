"use client";

import { Fragment } from "react";
import {
  BaseEdge,
  Handle,
  Position,
  MarkerType,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { Lock } from "lucide-react";
import {
  decodeMermaidLabel,
  estimateNodeSize,
  mermaidDirection,
  wrapMermaidLabel,
  type MermaidDirection,
  type MermaidFlow,
} from "@/lib/documents/mermaid-flow";

export type MermaidNoteData = {
  noteCount?: number;
  unreadCount?: number;
  noteActive?: boolean;
  noteSelected?: boolean;
};
export function MermaidNoteBadges({ noteCount, unreadCount = 0, group }: MermaidNoteData & { group?: boolean }) {
  if (!noteCount) return null;
  return (
    <span className={group ? "diagram-group-note-badge" : "diagram-node-note-badge"}>
      <span aria-label={`${noteCount} ${noteCount === 1 ? "note" : "notes"}`}>{noteCount}</span>
      {unreadCount > 0 && (
        <span className="absolute left-full ml-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-700 px-1 text-white"
          aria-label={`${unreadCount} unread ${unreadCount === 1 ? "note" : "notes"}`}>
          {unreadCount}
        </span>
      )}
    </span>
  );
}

export type MermaidFlowNode = Node<
  MermaidFlow["nodes"][number]["data"] & MermaidNoteData
>;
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
  slate: "#64748b",
  blue: "#2563eb",
  green: "#16a34a",
  amber: "#d97706",
  red: "#dc2626",
  purple: "#7c3aed",
  pink: "#db2777",
  teal: "#0d9488",
  orange: "#ea580c",
  gray: "#4b5563",
};

// Reverse directions need outgoing left/top and incoming right/bottom ports.
// Keep the original interactive ports for drawing new connections.
function ReversePorts({ group = false }: { group?: boolean }) {
  return <>{[Position.Left, Position.Top, Position.Right, Position.Bottom].map(side => (
    <Handle key={side} id={side} position={side}
      type={side === Position.Left || side === Position.Top ? "source" : "target"}
      className={group ? "diagram-group-handle" : "diagram-handle"}
      style={{opacity: 0, pointerEvents: "none"}} isConnectable={false} />
  ))}</>;
}

export function MermaidNode({ data }: NodeProps<MermaidFlowNode>) {
  const kind = data.kind ?? "process";
  const color =
    data.color ??
    (kind === "start"
      ? "green"
      : kind === "end"
        ? "red"
        : kind === "decision"
          ? "blue"
          : kind === "note"
            ? "amber"
            : "slate");
  const themed = !data.color && !data.fill;
  const style: Record<string, string> = {};
  if (data.fill) style["--diagram-bg"] = data.fill;
  if (data.stroke) style["--diagram-border"] = data.stroke;
  if (data.textColor) style["--diagram-fg"] = data.textColor;
  const label = wrapMermaidLabel(data.label || "Untitled");
  return (
    <div
      className="diagram-node"
      data-kind={kind}
      data-color={color}
      data-themed={themed ? "true" : undefined}
      data-align={data.align ?? "center"}
      data-size={data.fontSize ?? "md"}
      data-note-active={data.noteActive ? "true" : undefined}
      data-note-selected={data.noteSelected ? "true" : undefined}
      data-locked={data.locked ? "true" : undefined}
      style={style}
    >
      <ReversePorts />
      <Handle
        id="top"
        type="target"
        position={Position.Top}
        className="diagram-handle"
      />
      <Handle
        id="left"
        type="target"
        position={Position.Left}
        className="diagram-handle"
      />
      <div className="diagram-node-shape">
        <span className="diagram-node-label">
          {label.map((line, index) => (
            <Fragment key={index}>
              {index > 0 ? <br /> : null}
              {line}
            </Fragment>
          ))}
        </span>
      </div>
      {data.locked ? (
        <span className="diagram-node-lock" aria-label="Locked">
          <Lock />
        </span>
      ) : null}
      <MermaidNoteBadges noteCount={data.noteCount} unreadCount={data.unreadCount} />
      <Handle
        id="bottom"
        type="source"
        position={Position.Bottom}
        className="diagram-handle"
      />
      <Handle
        id="right"
        type="source"
        position={Position.Right}
        className="diagram-handle"
      />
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
    <div
      className="diagram-group"
      style={style}
      data-note-active={data.noteActive ? "true" : undefined}
      data-note-selected={data.noteSelected ? "true" : undefined}
    >
      <ReversePorts group />
      <Handle
        id="top"
        type="target"
        position={Position.Top}
        className="diagram-group-handle"
        isConnectable={false}
      />
      <Handle
        id="bottom"
        type="source"
        position={Position.Bottom}
        className="diagram-group-handle"
        isConnectable={false}
      />
      <Handle
        id="left"
        type="target"
        position={Position.Left}
        className="diagram-group-handle"
        isConnectable={false}
      />
      <Handle
        id="right"
        type="source"
        position={Position.Right}
        className="diagram-group-handle"
        isConnectable={false}
      />
      <div className="diagram-group-label">
        {data.label.split("\n").map((line, index) => (
          <Fragment key={index}>
            {index > 0 ? <br /> : null}
            {line}
          </Fragment>
        ))}
      </div>
      <MermaidNoteBadges group noteCount={data.noteCount} unreadCount={data.unreadCount} />
    </div>
  );
}

export const mermaidNodeTypes = {
  diagram: MermaidNode,
  diagramGroup: MermaidGroupNode,
};

export type MermaidEdgeData = {
  mermaidSourceOffset?: number;
  mermaidTargetOffset?: number;
  mermaidLane?: number;
};

/** Build a rounded, axis-aligned path through the given corner points. */
export function roundedOrthogonalPath(
  points: { x: number; y: number }[],
  radius = 8,
): string {
  if (points.length < 2) return "";
  let path = `M ${points[0]!.x},${points[0]!.y}`;
  for (let index = 1; index < points.length - 1; index++) {
    const previous = points[index - 1]!,
      current = points[index]!,
      next = points[index + 1]!;
    const inLength = Math.hypot(current.x - previous.x, current.y - previous.y);
    const outLength = Math.hypot(next.x - current.x, next.y - current.y);
    const corner = Math.max(0, Math.min(radius, inLength / 2, outLength / 2));
    const inX = inLength ? (current.x - previous.x) / inLength : 0;
    const inY = inLength ? (current.y - previous.y) / inLength : 0;
    const outX = outLength ? (next.x - current.x) / outLength : 0;
    const outY = outLength ? (next.y - current.y) / outLength : 0;
    path += ` L ${current.x - inX * corner},${current.y - inY * corner}`;
    path += ` Q ${current.x},${current.y} ${current.x + outX * corner},${current.y + outY * corner}`;
  }
  const last = points.at(-1)!;
  return `${path} L ${last.x},${last.y}`;
}

/**
 * Mermaid-style orthogonal edge. Mermaid gives every connection its own exit
 * point on the node border and its own routing lane, so a fan-out renders as
 * separate wires instead of a single shared trunk. React Flow's built-in step
 * edge anchors every connection to the same handle point, which collapses the
 * fan-out into one line.
 */
export function MermaidStepEdge({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  markerStart,
  markerEnd,
  style,
  data,
}: EdgeProps) {
  const plan = (data ?? {}) as MermaidEdgeData;
  const horizontal =
    sourcePosition === Position.Left || sourcePosition === Position.Right;
  const direction =
    sourcePosition === Position.Right || sourcePosition === Position.Bottom
      ? 1
      : -1;
  const sourceOffset = plan.mermaidSourceOffset ?? 0;
  const targetOffset = plan.mermaidTargetOffset ?? 0;
  const lane = plan.mermaidLane ?? 0;
  const sx = horizontal ? sourceX : sourceX + sourceOffset;
  const sy = horizontal ? sourceY + sourceOffset : sourceY;
  const tx = horizontal ? targetX : targetX + targetOffset;
  const ty = horizontal ? targetY + targetOffset : targetY;
  const laneX = sx + direction * lane;
  const laneY = sy + direction * lane;
  const points = horizontal
    ? [
        { x: sx, y: sy },
        { x: laneX, y: sy },
        { x: laneX, y: ty },
        { x: tx, y: ty },
      ]
    : [
        { x: sx, y: sy },
        { x: sx, y: laneY },
        { x: tx, y: laneY },
        { x: tx, y: ty },
      ];
  return (
    <BaseEdge
      path={roundedOrthogonalPath(points)}
      markerStart={markerStart}
      markerEnd={markerEnd}
      style={style}
    />
  );
}

export const mermaidEdgeTypes = { mermaidStep: MermaidStepEdge };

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

export type MermaidEdgePlan = {
  source: number;
  target: number;
  lane: number;
  custom: boolean;
};

/**
 * Assign each connection its own exit point and routing lane when several
 * connections share a source or target, mirroring Mermaid's per-edge routing.
 * An empty result (no shared endpoints) leaves edges on the built-in renderer.
 */
export function mermaidEdgePlans(
  state: MermaidFlow,
): Map<string, MermaidEdgePlan> {
  const direction = mermaidDirection(state.source);
  const groups = state.groups ?? [];
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const nodeGroup = new Map<string, string>();
  for (const group of groups)
    for (const id of group.nodeIds)
      if (!nodeGroup.has(id)) nodeGroup.set(id, group.id);
  const scopeOf = (id: string) =>
    groupById.has(id)
      ? (groupById.get(id)!.parentId ?? null)
      : (nodeGroup.get(id) ?? null);
  const nodeById = new Map(state.nodes.map((node) => [node.id, node]));
  const sizeById = new Map(
    state.nodes.map((node) => [node.id, estimateNodeSize(node.data)]),
  );
  const horizontalOf = (edge: MermaidFlow["edges"][number]) => {
    const scope = scopeOf(edge.source);
    const edgeDirection =
      (scope === scopeOf(edge.target) && scope
        ? groupById.get(scope)?.direction
        : undefined) ?? direction;
    return edgeDirection === "LR" || edgeDirection === "RL";
  };
  const centerOf = (id: string, horizontal: boolean) => {
    const node = nodeById.get(id),
      size = sizeById.get(id);
    if (!node || !size) return 0;
    return horizontal
      ? node.position.y + size.height / 2
      : node.position.x + size.width / 2;
  };
  const infos = state.edges.map((edge) => ({
    edge,
    horizontal: horizontalOf(edge),
  }));
  const sourceGroups = new Map<string, typeof infos>();
  const targetGroups = new Map<string, typeof infos>();
  const push = (
    map: typeof sourceGroups,
    key: string,
    value: (typeof infos)[number],
  ) => {
    const items = map.get(key);
    if (items) items.push(value);
    else map.set(key, [value]);
  };
  for (const info of infos) {
    if (!nodeById.has(info.edge.source) || !nodeById.has(info.edge.target))
      continue;
    push(sourceGroups, info.edge.source, info);
    push(targetGroups, info.edge.target, info);
  }
  const plans = new Map<string, MermaidEdgePlan>();
  const ensure = (id: string) => {
    let plan = plans.get(id);
    if (!plan) {
      plan = { source: 0, target: 0, lane: 0, custom: false };
      plans.set(id, plan);
    }
    return plan;
  };
  const assign = (group: typeof infos, side: "source" | "target") => {
    if (group.length < 2) return;
    const opposite = (info: (typeof infos)[number]) =>
      side === "source" ? info.edge.target : info.edge.source;
    group.sort(
      (a, b) =>
        centerOf(opposite(a), a.horizontal) -
        centerOf(opposite(b), b.horizontal),
    );
    group.forEach((info, index) => {
      const plan = ensure(info.edge.id!);
      plan.custom = true;
      const owner = side === "source" ? info.edge.source : info.edge.target;
      const size = sizeById.get(owner);
      if (!size) return;
      const span = info.horizontal ? size.height : size.width;
      const gap = Math.min(14, (span * 0.7) / (group.length - 1));
      const offset = (index - (group.length - 1) / 2) * gap;
      if (side === "source") {
        plan.source = offset;
        plan.lane = 14 + index * 7;
      } else plan.target = offset;
    });
  };
  for (const group of sourceGroups.values()) assign(group, "source");
  for (const group of targetGroups.values()) assign(group, "target");
  return plans;
}

export function mermaidFlowToReactFlow(
  state: MermaidFlow,
  previous?: { nodes: MermaidCanvasNode[]; edges: Edge[] },
) {
  const oldNodes = new Map(previous?.nodes.map((node) => [node.id, node]));
  const oldEdges = new Map(previous?.edges.map((edge) => [edge.id, edge]));
  const plans = mermaidEdgePlans(state);
  const direction = mermaidDirection(state.source);
  const groups = state.groups ?? [];
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const nodeGroup = new Map<string, string>();
  for (const group of groups)
    for (const id of group.nodeIds)
      if (!nodeGroup.has(id)) nodeGroup.set(id, group.id);
  const scopeOf = (id: string) =>
    groupById.has(id)
      ? (groupById.get(id)!.parentId ?? null)
      : (nodeGroup.get(id) ?? null);
  const groupNodes: MermaidGroupNode[] = groups.map((group) => ({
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
    ...state.nodes.map<MermaidFlowNode>((node) => ({
      ...oldNodes.get(node.id),
      ...node,
      type: "diagram",
      data: { ...node.data, label: decodeMermaidLabel(node.data.label) },
      draggable: !node.data.locked,
      connectable: !node.data.locked,
    })),
  ];
  return {
    state,
    nodes,
    edges: state.edges.map<MermaidFlowEdge>((edge) => {
      const arrow = edge.arrow ?? "end";
      const color =
        edge.stroke ?? EDGE_COLORS[edge.color ?? "slate"] ?? EDGE_COLORS.slate!;
      const marker = {
        type: MarkerType.ArrowClosed,
        color,
        width: 10,
        height: 10,
      };
      const dash =
        edge.style === "dashed"
          ? "8 5"
          : edge.style === "dotted"
            ? "2 4"
            : undefined;
      const dark = state.theme === "dark";
      const sourceScope = scopeOf(edge.source);
      const edgeDirection =
        (sourceScope === scopeOf(edge.target) && sourceScope
          ? groupById.get(sourceScope)?.direction
          : undefined) ?? direction;
      const plan = plans.get(edge.id);
      const baseType = edge.type ?? "step";
      const custom =
        Boolean(plan?.custom) &&
        (baseType === "step" || baseType === "smoothstep") &&
        !edge.label;
      return {
        ...edge,
        selected: oldEdges.get(edge.id)?.selected,
        type: custom ? "mermaidStep" : baseType,
        ...(custom
          ? {
              data: {
                mermaidSourceOffset: plan!.source,
                mermaidTargetOffset: plan!.target,
                mermaidLane: plan!.lane,
              },
            }
          : {}),
        className: `diagram-edge diagram-edge-${edge.color ?? "slate"}`,
        // Inline stroke/fill keep exported PNG edges visible: html-to-image does not
        // reliably resolve SVG path paint supplied through CSS custom properties.
        style: {
          stroke: color,
          strokeWidth: 1.5,
          fill: "none",
          ...(dash ? { strokeDasharray: dash } : {}),
        },
        labelStyle: {
          fill: dark ? "#f1f5f9" : "#475569",
          fontSize: "16px",
          fontWeight: 500,
        },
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
