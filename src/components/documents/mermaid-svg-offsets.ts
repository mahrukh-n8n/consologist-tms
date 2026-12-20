import type { MermaidFlow } from "@/lib/documents/mermaid-flow";

type Point = { x: number; y: number };
const zero = { x: 0, y: 0 };

export function svgNodeId(svg: SVGSVGElement, el: Element) {
  const id = el.id.slice(svg.id.length + 1);
  return el.classList.contains('cluster') ? id : id.replace(/^flowchart-/, '').replace(/-\d+$/, '');
}

export function routeIds(edges: Pick<MermaidFlow['edges'][number], 'source' | 'target'>[]) {
  const counts = new Map<string, number>();
  return edges.map(edge => {
    const key = `L_${edge.source}_${edge.target}`;
    const index = counts.get(key) ?? 0;
    counts.set(key, index + 1);
    return `${key}_${index}`;
  });
}

function translate(el: Element, { x, y }: Point) {
  el.setAttribute('transform', `translate(${x},${y}) ${el.getAttribute('transform') ?? ''}`);
}

// Mermaid's D3 curves are absolute coordinate pairs. Blend the two deltas
// along the control polygon, keeping the end tangents for the arrowheads.
function reroute(path: SVGPathElement, start: Point, end: Point) {
  const d = path.getAttribute('d')!;
  const pair = /(-?[\d.]+(?:e[+-]?\d+)?),(-?[\d.]+(?:e[+-]?\d+)?)/gi;
  const last = Array.from(d.matchAll(pair)).length - 1;
  if (last >= 1 && !/[^MLCQSTZ,\s]/.test(d.replace(pair, ''))) {
    let i = 0;
    path.setAttribute('d', d.replace(pair, (_, x, y) => {
      const t = last > 2 ? Math.max(0, Math.min(1, (i - 1) / (last - 2))) : i / last;
      i++;
      return `${+x + start.x * (1-t) + end.x * t},${+y + start.y * (1-t) + end.y * t}`;
    }));
    return;
  }
  // Other renderers may use relative segments or arcs.
  const a = path.getPointAtLength(0), b = path.getPointAtLength(path.getTotalLength());
  path.setAttribute('d', `M${a.x + start.x},${a.y + start.y}L${b.x + end.x},${b.y + end.y}`);
}

export function applyOffsets(svg: SVGSVGElement, state: MermaidFlow) {
  const offsets = new Map<string, Point>();
  for (const {id, offset} of state.nodes) {
    if (offset && (offset.x || offset.y)) offsets.set(id, offset);
  }
  if (!offsets.size) return;
  for (const node of svg.querySelectorAll('g.node')) {
    const offset = offsets.get(svgNodeId(svg, node));
    if (offset) translate(node, offset);
  }
  const paths = new Map(Array.from(svg.querySelectorAll<SVGPathElement>('path.flowchart-link'), p => [p.dataset.id, p]));
  const labels = new Map(Array.from(svg.querySelectorAll<SVGGElement>('g.edgeLabel .label[data-id]'), l => [l.dataset.id, l.parentElement]));
  const ids = routeIds(state.edges);
  state.edges.forEach((edge, i) => {
    const start = offsets.get(edge.source), end = offsets.get(edge.target);
    if (!start && !end) return;
    const path = paths.get(ids[i]) ?? paths.get(edge.id);
    if (!path) return;
    const label = labels.get(path.dataset.id);
    const before = path.getPointAtLength(path.getTotalLength() / 2);
    reroute(path, start ?? zero, end ?? zero);
    if (label) {
      const after = path.getPointAtLength(path.getTotalLength() / 2);
      translate(label, { x: after.x - before.x, y: after.y - before.y });
    }
  });
}