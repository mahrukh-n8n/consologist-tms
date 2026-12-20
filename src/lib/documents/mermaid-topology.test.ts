import { expect, it } from 'vitest';
import { mermaidFlowSchema, nativeFlowSource, sourceToMermaidFlow } from './mermaid-flow';
import { insertFlowNode, reconnectFlow } from './mermaid-topology';

const flow = sourceToMermaidFlow('flowchart LR\n subgraph n1[Group]\n A -->|Yes| B\n end\n C[Other]').state!;
const edge = flow.edges[0]!;

it('adds standalone and connected nodes without reusing group IDs', () => {
  const { next, id } = insertFlowNode(flow)!;
  expect(id).not.toBe('n1');
  expect(next.edges).toEqual(flow.edges);
  const child = insertFlowNode(next, { after: 'A' })!;
  expect(child.next.groups![0]!.nodeIds).toContain(child.id);
  expect(child.next.edges.at(-1)).toMatchObject({ source: 'A', target: child.id });
  expect(mermaidFlowSchema.safeParse(child.next).success).toBe(true);
});

it('splits a connection and redirects either end without changing identity', () => {
  const { next, id } = insertFlowNode(flow, { between: edge.id })!;
  expect(next.edges[0]).toEqual({ ...edge, target: id });
  expect(next.edges[1]).toMatchObject({ source: id, target: 'B' });
  expect(nativeFlowSource(next).match(/Yes/g)).toHaveLength(1);
  for (const end of ['source', 'target'] as const) {
    const moved = reconnectFlow(next, edge.id, end, 'C')!;
    expect(moved.edges[0]).toEqual({ ...next.edges[0], [end]: 'C' });
    expect(mermaidFlowSchema.safeParse(moved).success).toBe(true);
  }
});

it('ignores invalid drops, locked nodes and stale selections', () => {
  const locked = structuredClone(flow);
  locked.nodes[0]!.data.locked = true;
  expect(insertFlowNode(locked, { after: 'A' })).toBeUndefined();
  expect(insertFlowNode(flow, { between: 'missing' })).toBeUndefined();
  expect(reconnectFlow(locked, edge.id, 'source', 'C')).toBeUndefined();
  for (const to of ['A', 'B', 'missing']) expect(reconnectFlow(flow, edge.id, 'target', to)).toBeUndefined();
});
