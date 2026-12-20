"use client";

import { useMemo, useState } from "react";
import { BaseEdge, ViewportPortal, type Edge, type EdgeProps } from "@xyflow/react";
import { nativeFlowSource, type MermaidFlow } from "@/lib/documents/mermaid-flow";
import { applyOffsets, routeIds, svgNodeId } from "./mermaid-svg-offsets";
import { inertFrame } from "./mermaid-items";
import { useMermaidImage } from "./mermaid-preview";
import { MermaidNoteBadges, type MermaidCanvasNode, type MermaidNoteData } from "./mermaid-flow-nodes";

type Box = { x: number; y: number; width: number; height: number };
type Route = { path: string; transform: string; midpoint: { x: number; y: number } };


// Measure the exact SVG used for display. Subgraphs can establish their own
// coordinate systems, so use the frame's viewport, not local SVG coordinates.
function measure(doc: Document, picture: {url:string; width:number; height:number}, state: MermaidFlow, offsets: string) {
  let {url, width, height} = picture;
  const parsed = new DOMParser().parseFromString(decodeURIComponent(url.slice(url.indexOf(',') + 1)), 'image/svg+xml');
  const svg = doc.importNode(parsed.documentElement, true) as unknown as SVGSVGElement;
  svg.style.maxWidth = 'none';
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  doc.body.replaceChildren(svg);
  let left = 0, top = 0;
  if (offsets) {
    applyOffsets(svg, state);
    // Enlarge the image without moving the canvas origin or stationary hits.
    const {x,y} = svg.viewBox.baseVal;
    const bounds = svg.getBBox();
    left = Math.min(0, bounds.x - x - 8);
    top = Math.min(0, bounds.y - y - 8);
    width = Math.max(width, bounds.x + bounds.width - x + 8) - left;
    height = Math.max(height, bounds.y + bounds.height - y + 8) - top;
    svg.setAttribute('viewBox', `${x+left} ${y+top} ${width} ${height}`);
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
  }
  const boxes = new Map<string, Box>();
  const paths = new Map<string, Route>();
  for (const el of svg.querySelectorAll('g.node, g.cluster')) {
    const key = svgNodeId(svg, el);
    const {x,y,width,height} = el.getBoundingClientRect();
    if (width && height) boxes.set(key, {x:x+left,y:y+top,width,height});
  }
  for (const el of svg.querySelectorAll<SVGPathElement>('path.flowchart-link')) {
    const matrix = el.getScreenCTM();
    const path = el.getAttribute('d');
    if (matrix && path && el.dataset.id) {
      matrix.e += left;
      matrix.f += top;
      // Chromium returns SVGMatrix here; its toString() is not an SVG transform.
      const midpoint = el.getPointAtLength(el.getTotalLength() / 2);
      paths.set(el.dataset.id, {path,midpoint,transform:DOMMatrix.fromMatrix(matrix).toString()});
    }
  }
  return {picture, offsets, url, left, top, width, height, boxes, paths};
}

// The image already contains the arrowheads and labels. Only paint the
// matching interactive path when selected, instead of redrawing a second line.
function RouteHit({data,selected}: EdgeProps) {
  const {path,transform,midpoint,noteCount,unreadCount} = data as Route & MermaidNoteData;
  const active = selected || data?.active === true;
  return <g transform={transform}>
    <g opacity={active ? 1 : 0}>
      <BaseEdge path={path} interactionWidth={16} style={{fill:'none',stroke:'#db2777',strokeWidth:3}} />
    </g>
    {noteCount ? <foreignObject x={midpoint.x} y={midpoint.y - 26} width={100} height={24} className="pointer-events-none overflow-visible">
      <MermaidNoteBadges noteCount={noteCount} unreadCount={unreadCount} />
    </foreignObject> : null}
  </g>;
}
export const surfaceEdges = {nativeRoute: RouteHit};

export function useFlowSurface(state: MermaidFlow | undefined, nodes: MermaidCanvasNode[], edges: Edge[]) {
  const source = useMemo(() => state && nativeFlowSource(state), [state]);
  const image = useMermaidImage(source ? {source, theme:state?.theme} : undefined);
  const [geometry,setGeometry] = useState<ReturnType<typeof measure>>();
  const picture = typeof image === 'object' ? image : undefined;
  const offsets = state?.nodes.some(n => n.offset?.x || n.offset?.y)
    ? JSON.stringify([state.nodes.map(n => [n.id,n.offset]), state.edges.map(e => [e.id,e.source,e.target])]) : '';
  // Swap image and hit targets together, without unmounting React Flow.
  const current = geometry?.picture === picture && geometry?.offsets === offsets ? geometry : undefined;
  const frame = picture && state && !current ? (
    <iframe key={picture.url + offsets} title="Measure Mermaid flow" sandbox="allow-same-origin" aria-hidden tabIndex={-1}
      srcDoc={inertFrame} style={{position:'absolute',visibility:'hidden',pointerEvents:'none',border:0,width:picture.width,height:picture.height}}
      onLoad={event=>{
        const doc = event.currentTarget.contentDocument;
        if (doc?.body) setGeometry(measure(doc,picture,state,offsets));
      }} />
  ) : geometry && !current ? <div className="absolute p-4 text-sm" role={typeof image === 'string' ? 'alert' : 'status'}>
    {typeof image === 'string' ? image : 'Rendering Mermaid…'}
  </div> : null;
  const mapped = useMemo(() => {
    if (!current || !state) return null;
    // Hit targets are optional. Never redraw the diagram because one ID
    // differs between the source parser and Mermaid's SVG (e.g. a cluster).
    const matched = nodes.filter(node=>current.boxes.has(node.id));
    const ids = routeIds(edges);
    const routes = edges.map((edge,i)=>{
      const route = current.paths.get(ids[i]!) ?? current.paths.get(edge.id);
      return {...edge,type:'nativeRoute',data:route && {...edge.data,...route,active:edge.className?.includes('diagram-edge-note-')}};
    });
    const positioned = matched.map(node=>{
      const {x,y,width,height} = current.boxes.get(node.id)!;
      return {...node,position:node.dragging ? node.position : {x,y},width,height,style:{...node.style,width,height}};
    });
    return {nodes:positioned,edges:routes.filter(edge=>edge.data && current.boxes.has(edge.source) && current.boxes.has(edge.target)),boxes:current.boxes};
  },[current,state,nodes,edges]);
  const background = mapped && current ? <ViewportPortal>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img alt="Mermaid diagram" draggable={false} src={current.url} style={{position:'absolute',left:current.left,top:current.top,pointerEvents:'none',maxWidth:'none',width:current.width,height:current.height,zIndex:-5}} />
  </ViewportPortal> : null;
  return {frame, background, boxes:mapped?.boxes ?? new Map<string,Box>(), nodes:mapped?.nodes ?? [], edges:mapped?.edges ?? [],
    image: typeof image === 'string' ? image : undefined, imageOnly: !geometry};
}
