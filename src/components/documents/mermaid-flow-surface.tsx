"use client";

import { useMemo, useState } from "react";
import { BaseEdge, ViewportPortal, type Edge, type EdgeProps } from "@xyflow/react";
import { prefersMermaidSource, type MermaidFlow } from "@/lib/documents/mermaid-flow";
import { inertFrame } from "./mermaid-items";
import { useMermaidImage } from "./mermaid-preview";
import { mermaidEdgeTypes, type MermaidCanvasNode } from "./mermaid-flow-nodes";

type Box = { x: number; y: number; width: number; height: number };
type Route = { path: string; transform: string };
type Geometry = { url: string; boxes: Map<string, Box>; paths: Map<string, Route> };

// Measure the exact SVG used for display. Subgraphs can establish their own
// coordinate systems, so use the frame's viewport, not local SVG coordinates.
function measure(doc: Document, url: string, width: number, height: number) {
  const parsed = new DOMParser().parseFromString(decodeURIComponent(url.slice(url.indexOf(',') + 1)), 'image/svg+xml');
  const svg = doc.importNode(parsed.documentElement, true) as unknown as SVGSVGElement;
  svg.style.maxWidth = 'none';
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  doc.body.replaceChildren(svg);
  const boxes = new Map<string, Box>();
  const paths = new Map<string, Route>();
  for (const el of svg.querySelectorAll('g.node, g.cluster')) {
    const id = el.id.slice(svg.id.length + 1);
    const key = el.classList.contains('cluster') ? id : id.replace(/^flowchart-/, '').replace(/-\d+$/, '');
    const {x,y,width,height} = el.getBoundingClientRect();
    if (width && height) boxes.set(key, {x,y,width,height});
  }
  for (const el of svg.querySelectorAll<SVGPathElement>('path.flowchart-link')) {
    const matrix = el.getScreenCTM();
    const path = el.getAttribute('d');
    if (matrix && path && el.dataset.id) paths.set(el.dataset.id, {path,transform:matrix.toString()});
  }
  return {url, boxes, paths};
}

// The image already contains the arrowheads and labels. Only paint the
// matching interactive path when selected, instead of redrawing a second line.
function RouteHit({data,selected}: EdgeProps) {
  const {path,transform} = data as Route;
  const active = selected || data?.active === true;
  return <g transform={transform} opacity={active ? 1 : 0}>
    <BaseEdge path={path} interactionWidth={16} style={{fill:'none',stroke:'#db2777',strokeWidth:3}} />
  </g>;
}
export const surfaceEdges = {...mermaidEdgeTypes, nativeRoute: RouteHit};

export function useFlowSurface(state: MermaidFlow | undefined, nodes: MermaidCanvasNode[], edges: Edge[], preview: boolean, interactive: boolean) {
  // Explicit preview always renders the source, even for a saved manual layout.
  // Only Canvas may choose the stored editable drawing instead.
  const native = useMemo(() => state && (preview || prefersMermaidSource(state)), [preview,state]);
  const image = useMermaidImage(native ? state : undefined);
  const [geometry,setGeometry] = useState<Geometry>();
  const picture = native && typeof image === 'object' ? image : undefined;
  const current = picture && geometry?.url === picture.url ? geometry : undefined;
  const frame = picture && !current && interactive ? (
    <iframe key={picture.url} title="Measure Mermaid flow" sandbox="allow-same-origin" aria-hidden tabIndex={-1}
      srcDoc={inertFrame} style={{position:'absolute',visibility:'hidden',pointerEvents:'none',border:0,width:picture.width,height:picture.height}}
      onLoad={event=>{
        const doc = event.currentTarget.contentDocument;
        if (doc?.body) setGeometry(measure(doc,picture.url,picture.width,picture.height));
      }} />
  ) : null;
  const mapped = useMemo(() => {
    if (!current || !state || !interactive) return null;
    // Hit targets are optional. Never redraw the diagram because one ID
    // differs between the source parser and Mermaid's SVG (e.g. a cluster).
    const matched = nodes.filter(node=>current.boxes.has(node.id));
    if (!matched.length) return null;
    const counts = new Map<string,number>();
    const routes = edges.map(edge=>{
      const key = `L_${edge.source}_${edge.target}`;
      const index = counts.get(key) ?? 0;
      counts.set(key,index+1);
      const route = current.paths.get(`${key}_${index}`) ?? current.paths.get(edge.id);
      return {...edge,type:'nativeRoute',data:route && {...route,active:edge.className?.includes('diagram-edge-note-')}};
    });
    const positioned = matched.map(node=>{
      const {x,y,width,height} = current.boxes.get(node.id)!;
      return {...node,position:node.dragging ? node.position : {x,y},width,height,style:{...node.style,width,height}};
    });
    return {nodes:positioned,edges:routes.filter(edge=>edge.data && current.boxes.has(edge.source) && current.boxes.has(edge.target)),boxes:current.boxes};
  },[current,state,nodes,edges,interactive]);
  const background = mapped && picture ? <ViewportPortal>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img alt="Mermaid diagram" draggable={false} src={picture.url} style={{position:'absolute',pointerEvents:'none',maxWidth:'none',width:picture.width,height:picture.height,zIndex:-5}} />
  </ViewportPortal> : null;
  return {frame, background, boxes:mapped?.boxes, nodes:mapped?.nodes ?? nodes, edges:mapped?.edges ?? edges,
    image, imageOnly: !!native && !mapped};
}
