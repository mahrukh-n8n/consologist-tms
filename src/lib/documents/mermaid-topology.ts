import { MAX_DIAGRAM_EDGES, MAX_DIAGRAM_NODES } from './diagrams';
import type { MermaidFlow, MermaidFlowEdge, MermaidFlowNode } from './mermaid-flow';

export type Insertion = { after: string } | { between: string };

function freshId(flow: MermaidFlow, prefix: string) {
  const used = new Set([...flow.nodes, ...flow.edges, ...(flow.groups ?? [])].map(item => item.id));
  let i = 1;
  while (used.has(`${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}

export function insertFlowNode(flow: MermaidFlow, at?: Insertion) {
  if (flow.nodes.length >= MAX_DIAGRAM_NODES || (at && flow.edges.length >= MAX_DIAGRAM_EDGES)) return;
  const edge = at && 'between' in at ? flow.edges.find(e => e.id === at.between) : undefined;
  const from = at && 'after' in at ? at.after : edge?.source;
  const anchor = flow.nodes.find(n => n.id === from);
  if (at && (!anchor || anchor.data.locked || (edge && !flow.nodes.some(n => n.id === edge.target && !n.data.locked)))) return;
  const id = freshId(flow, 'n');
  const node: MermaidFlowNode = {
    id, position: { x: (anchor?.position.x ?? 0) + 200, y: anchor?.position.y ?? 0 },
    data: { kind: 'process', label: 'New node' },
  };
  const next: MermaidFlow = { ...flow, nodes: [...flow.nodes, node] };
  if (anchor) {
    if (flow.groups) next.groups = flow.groups.map(group =>
      group.nodeIds.includes(anchor.id) && (!edge || group.nodeIds.includes(edge.target))
        ? { ...group, nodeIds: [...group.nodeIds, id] } : group);
    const link: MermaidFlowEdge = {
      id: freshId(next, 'e'), source: anchor.id, target: id, type: 'step', arrow: 'end',
    };
    // The original segment keeps its ID, label and comment thread.
    next.edges = edge ? [
      ...flow.edges.map(e => e === edge ? { ...e, target: id } : e),
      { ...edge, id: link.id, source: id, label: undefined },
    ] : [...flow.edges, link];
  }
  return { next, id };
}

export function reconnectFlow(flow: MermaidFlow, id: string, end: 'source' | 'target', to: string) {
  const edge = flow.edges.find(e => e.id === id);
  if (!edge || to === edge.source || to === edge.target) return;
  const unlocked = new Set(flow.nodes.filter(n => !n.data.locked).map(n => n.id));
  if (![edge.source, edge.target, to].every(key => unlocked.has(key))) return;
  return { ...flow, edges: flow.edges.map(e => e === edge ? { ...e, [end]: to } : e) };
}
