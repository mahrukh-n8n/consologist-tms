export const MAX_DIAGRAMS = 20;
export const MAX_DIAGRAM_NODES = 1_500;
export const MAX_DIAGRAM_EDGES = 4_500;
export const MAX_DIAGRAM_LABEL = 200;
export const MAX_DIAGRAM_COORDINATE = 1_000_000;
export const DIAGRAM_NODE_KINDS = [
  "start",
  "process",
  "decision",
  "data",
  "database",
  "circle",
  "hexagon",
  "subroutine",
  "end",
  "note",
  "text",
] as const;
export const DIAGRAM_COLORS = [
  "slate",
  "blue",
  "green",
  "amber",
  "red",
  "purple",
  "pink",
  "teal",
  "orange",
  "gray",
] as const;
export const DIAGRAM_EDGE_TYPES = [
  "default",
  "straight",
  "step",
  "smoothstep",
] as const;
export const DIAGRAM_EDGE_STYLES = ["solid", "dashed", "dotted"] as const;
export const DIAGRAM_ARROWS = ["end", "start", "both", "none"] as const;
export const DIAGRAM_TEXT_ALIGNS = ["left", "center", "right"] as const;
export const DIAGRAM_FONT_SIZES = ["sm", "md", "lg"] as const;
export type DiagramNodeKind = (typeof DIAGRAM_NODE_KINDS)[number];
export type DiagramColor = (typeof DIAGRAM_COLORS)[number];
export type DiagramEdgeType = (typeof DIAGRAM_EDGE_TYPES)[number];
export type DiagramEdgeStyle = (typeof DIAGRAM_EDGE_STYLES)[number];
export type DiagramArrow = (typeof DIAGRAM_ARROWS)[number];
export type DiagramTextAlign = (typeof DIAGRAM_TEXT_ALIGNS)[number];
export type DiagramFontSize = (typeof DIAGRAM_FONT_SIZES)[number];

export type DiagramNode = {
  id: string;
  position: { x: number; y: number };
  data: {
    label: string;
    kind?: DiagramNodeKind;
    color?: DiagramColor;
    fill?: string;
    stroke?: string;
    textColor?: string;
    align?: DiagramTextAlign;
    fontSize?: DiagramFontSize;
    locked?: boolean;
  };
};
export type DiagramEdge = {
  id: string;
  source: string;
  target: string;
  label?: string;
  type?: DiagramEdgeType;
  style?: DiagramEdgeStyle;
  arrow?: DiagramArrow;
  color?: DiagramColor;
  stroke?: string;
  animated?: boolean;
};
export type Diagram = {
  version: 1;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
};

/** Arrange nodes into simple layers following edge direction. Cyclic nodes are placed last. */
export function layoutDiagram(
  diagram: Diagram,
  direction: "vertical" | "horizontal" = "vertical",
): Diagram {
  const order = new Map(diagram.nodes.map((node, index) => [node.id, index]));
  const outgoing = new Map(
    diagram.nodes.map((node) => [node.id, [] as string[]]),
  );
  const incoming = new Map(diagram.nodes.map((node) => [node.id, 0]));
  for (const edge of diagram.edges) {
    if (edge.source === edge.target) continue;
    outgoing.get(edge.source)?.push(edge.target);
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
  }
  const layers = new Map(diagram.nodes.map((node) => [node.id, 0]));
  const queue = diagram.nodes
    .filter((node) => incoming.get(node.id) === 0)
    .map((node) => node.id)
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
  for (const node of diagram.nodes)
    if (!processed.has(node.id)) layers.set(node.id, lastLayer + 1);
  const groups = new Map<number, DiagramNode[]>();
  for (const node of diagram.nodes) {
    const layer = layers.get(node.id) ?? 0;
    const group = groups.get(layer);
    if (group) group.push(node);
    else groups.set(layer, [node]);
  }
  const positions = new Map<string, { x: number; y: number }>();
  const layersSorted = [...groups.keys()].sort((a, b) => a - b);
  layersSorted.forEach((layer, layerIndex) => {
    const nodes = [...(groups.get(layer) ?? [])].sort(
      (a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
    );
    nodes.forEach((node, index) => {
      const cross = index - (nodes.length - 1) / 2;
      positions.set(
        node.id,
        direction === "vertical"
          ? { x: Math.round(cross * 220), y: Math.round(layerIndex * 160) }
          : { x: Math.round(layerIndex * 260), y: Math.round(cross * 140) },
      );
    });
  });
  return {
    ...diagram,
    nodes: diagram.nodes.map((node) => ({
      ...node,
      position: positions.get(node.id) ?? node.position,
    })),
  };
}
