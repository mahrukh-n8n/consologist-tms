"use client";

import { useMemo, useState } from 'react';
import { EdgeLabelRenderer, useViewport } from '@xyflow/react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';

type Point = { x: number; y: number };
type End = 'source' | 'target';

// Only measure the selected curve, never every link in a large diagram.
function anchors(path: string, transform: string, reverse: boolean) {
  const curve = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  curve.setAttribute('d', path);
  const matrix = new DOMMatrix(transform);
  const length = curve.getTotalLength();
  const point = (t: number) => matrix.transformPoint(curve.getPointAtLength(length * t));
  return { source: point(reverse ? 1 : 0), target: point(reverse ? 0 : 1), middle: point(0.5) };
}

export function ConnectionTools({ path, transform, reverse, insert, move }: {
  path: string; transform: string; reverse: boolean;
  insert: () => void; move: (end: End, id: string) => void;
}) {
  const { zoom } = useViewport();
  const points = useMemo(() => anchors(path, transform, reverse), [path, transform, reverse]);
  const [drag, setDrag] = useState<{ end: End; dx: number; dy: number }>();
  const position = (point: Point, dx = 0, dy = 0) => ({
    left: point.x + dx / zoom, top: point.y + dy / zoom,
    transform: `translate(-50%, -50%) scale(${1 / zoom})`,
  });
  const fixed = drag && points[drag.end === 'source' ? 'target' : 'source'];
  return <EdgeLabelRenderer>
    {drag && fixed && <svg className="pointer-events-none absolute overflow-visible" width="1" height="1" style={{ left: 0, top: 0 }}>
      <line x1={fixed.x} y1={fixed.y} x2={points[drag.end].x + drag.dx / zoom} y2={points[drag.end].y + drag.dy / zoom}
        stroke="currentColor" strokeWidth={2 / zoom} strokeDasharray={`${5 / zoom} ${4 / zoom}`} />
    </svg>}
    {!drag && <Button type="button" size="icon-sm" className="nodrag nopan pointer-events-auto absolute z-20 rounded-full shadow"
      style={position(points.middle, 0, -20)} aria-label="Insert node on connection" title="Insert node on connection"
      onClick={event => { event.stopPropagation(); insert(); }}><Plus /></Button>}
    {(['source', 'target'] as const).map(end => {
      const delta = drag?.end === end ? drag : undefined;
      const label = `Drag connection ${end} to another node`;
      return <span key={end} title={label} aria-label={label} role="img"
        className="nodrag nopan pointer-events-auto absolute z-30 size-5 touch-none cursor-grab rounded-full border-[3px] border-primary bg-background shadow active:cursor-grabbing"
        style={position(points[end], delta?.dx, delta?.dy)}
        onPointerDown={event => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.stopPropagation(); event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          setDrag({ end, dx: 0, dy: 0 });
        }}
        onPointerMove={event => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const rect = event.currentTarget.getBoundingClientRect();
          setDrag({ end, dx: (delta?.dx ?? 0) + event.clientX - rect.left - rect.width / 2,
            dy: (delta?.dy ?? 0) + event.clientY - rect.top - rect.height / 2 });
        }}
        onPointerUp={event => {
          const handle = event.currentTarget;
          if (!handle.hasPointerCapture(event.pointerId)) return;
          const canvas = handle.closest('.react-flow');
          const node = document.elementsFromPoint(event.clientX, event.clientY)
            .map(el => el.closest<HTMLElement>('.react-flow__node'))
            .find(el => el && el.closest('.react-flow') === canvas && !el.classList.contains('diagram-group-node'));
          setDrag(undefined);
          if (node?.dataset.id) move(end, node.dataset.id);
        }}
        onLostPointerCapture={() => setDrag(undefined)} />;
    })}
  </EdgeLabelRenderer>;
}
