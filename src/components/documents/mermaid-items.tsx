"use client";

import {useRef,useState,useMemo} from "react";
import {useReactFlow} from "@xyflow/react";
import {MAX_OFFSET,type LayoutNode,type Offset} from "@/lib/documents/mermaid-layout";
import type {DiagramNoteEntry} from "./diagram-notes-context";
import {MermaidNoteBadges} from "./mermaid-flow-nodes";


export type ItemControls={
 diagramKey:string;
 nodes:LayoutNode[];
 onMove?:(id:string,offset:Offset)=>void;
 onSelect?:(node:LayoutNode)=>void;
 notes:DiagramNoteEntry[];
 activeNoteIds:number[];
 selectedId?:string;
};

type Target={id:string;left:number;top:number;width:number;height:number;index:number;matrix:number[]};
const normalize=(text:string)=>text.replace(/\s+/g,'').toLowerCase();
// Associate actual SVG shapes with the same source entities used by the API.
// Move a node as a group; quantitative diagrams keep axes and values intact.
function measure(root:SVGSVGElement,nodes:LayoutNode[]){
 const elements=Array.from(root.querySelectorAll<SVGGraphicsElement>('*'));
 const labels=elements.filter(el=>el.matches('text,foreignObject') && !el.closest('defs,marker,.grid'));
 const used=new Set<Element>();
 const targets:Target[]=[];
 for(const node of nodes){
   const label=normalize(node.label);
   const available=(el:Element)=>!used.has(el);
   let text=labels.find(el=>available(el)&&normalize(el.textContent??'')===label);
   if(node.kind==='commit') text=labels.find(el=>available(el)&&el.matches('.commit-label'));
   if(node.kind==='version')text=labels.find(el=>el.matches('.version'));
   if(node.kind==='bar')text=elements.find(el=>available(el)&&el.matches('[class*="bar-plot"] rect'));
   if(!text)text=labels.find(el=>available(el)&&normalize((el.textContent??'').split('\n')[0]!.replace(/^\d+:\s*|\s*=\s*$/g,''))===label);
   if(!text)continue;
   const group=text.closest<SVGGraphicsElement>('g.node,g.architecture-service,g.em-box,g.wardley-node,g.data-point,g.timeline-node,g.venn-area,g.legend,g.railroad-terminal,g.treemapLeafGroup,g.ishikawa-label-group,g.ishikawa-head-group,g.branchLabel,g.cluster-label');
   const parent=text.parentElement;
   const entity=group??(text.matches('.actor,.cynefinItemText,.commit-label')||parent?.localName==='switch'?text.parentNode as SVGGraphicsElement:text);
   if(used.has(entity))continue;
   const rect=entity.getBoundingClientRect();
   const matrix=(entity.parentNode as SVGGraphicsElement).getScreenCTM()?.inverse();
   if(!matrix || !rect.width || !rect.height || !Number.isFinite(matrix.a))continue;
   used.add(entity);used.add(text);
   targets.push({id:node.id,index:elements.indexOf(entity),left:rect.x,top:rect.y,width:rect.width,height:rect.height,matrix:[matrix.a,matrix.b,matrix.c,matrix.d]});
 }
 return targets;
}

export const inertFrame=`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><body style="margin:0;overflow:hidden"></body>`;
const bound=(n:number)=>Math.max(-MAX_OFFSET,Math.min(MAX_OFFSET,Math.round(n)));

export function MermaidItems({url,width,height,controls}:{url:string;width:number;height:number;controls:ItemControls}){
 const {nodes,onMove,onSelect,notes,activeNoteIds,selectedId}=controls;
 const {getZoom}=useReactFlow();
 const [targets,setTargets]=useState<Target[]|null>(null);
 const drag=useRef<{id:string;startX:number;startY:number;zoom:number}|null>(null);
 const [moving,setMoving]=useState<{id:string;offset:Offset}|null>(null);
 const svg=useMemo(()=>new DOMParser().parseFromString(decodeURIComponent(url.slice(url.indexOf(',')+1)),"image/svg+xml").documentElement as unknown as SVGSVGElement,[url]);
 const positions=useMemo(()=>new Map(nodes.map(n=>[n.id,moving?.id===n.id?moving.offset:n.offset])),[nodes,moving]);
 const picture=useMemo(()=>{
  if(!targets||!targets.some(t=>positions.get(t.id)?.x||positions.get(t.id)?.y))return {url,left:0,top:0,width,height};
  const copy=svg.cloneNode(true) as SVGSVGElement;
  const elements=copy.querySelectorAll('*');
  let left=0,top=0,right=width,bottom=height;
  for(const t of targets){
   const pos=positions.get(t.id);if(!pos||(!pos.x&&!pos.y))continue;
   const {x,y}=pos;const [a,b,c,d]=t.matrix;
   const el=elements[t.index]!;
   el.setAttribute('transform',`translate(${a!*x+c!*y} ${b!*x+d!*y}) ${el.getAttribute('transform')??''}`);
   left=Math.min(left,t.left+x-6);top=Math.min(top,t.top+y-6);
   right=Math.max(right,t.left+t.width+x+6);bottom=Math.max(bottom,t.top+t.height+y+6);
  }
  const box=svg.viewBox.baseVal;
  copy.setAttribute('viewBox',`${box.x+left} ${box.y+top} ${right-left} ${bottom-top}`);
  copy.style.maxWidth='none';copy.setAttribute('width',String(right-left));copy.setAttribute('height',String(bottom-top));
  return {left,top,width:right-left,height:bottom-top,url:`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`};
 },[targets,positions,svg,width,height,url]);
 return <div className="relative" style={{width,height}}>

  {/* Measure once in a scriptless isolated document. Never inject SVG into the reader. */}
  {!targets && <iframe title="Measure diagram" aria-hidden tabIndex={-1} sandbox="allow-same-origin" srcDoc={inertFrame} style={{position:'absolute',visibility:'hidden',pointerEvents:'none',width,height,border:0}} onLoad={event=>{
    const doc=event.currentTarget.contentDocument;if(!doc?.body)return;
    const root=doc.importNode(svg,true);root.style.maxWidth='none';root.setAttribute('width',String(width));root.setAttribute('height',String(height));
    doc.body.replaceChildren(root);setTargets(measure(root,nodes));
  }}/>}
  {/* eslint-disable-next-line @next/next/no-img-element */}
  <img draggable={false} className="pointer-events-none absolute" alt="Mermaid diagram" src={picture.url} style={{left:picture.left,top:picture.top,width:picture.width,height:picture.height,maxWidth:'none'}}/>
  {targets && nodes.map((node,i)=>{
    const target=targets.find(t=>t.id===node.id);
    const pos=positions.get(node.id)!;
    const linked=notes.filter(n=>n.anchor.entityType==='node'&&n.anchor.entityId===node.id);
    const active=selectedId===node.id||linked.some(n=>activeNoteIds.includes(n.id));
    if(!onMove&&!onSelect&&!linked.length&&target)return null;
    const offset=(e:React.PointerEvent)=>{
     const start=drag.current!;
     return {x:bound(node.offset.x+(e.clientX-start.startX)/start.zoom),y:bound(node.offset.y+(e.clientY-start.startY)/start.zoom)};
    };
    return <button key={node.id} type="button" data-item={node.id} data-mapped={!!target} aria-pressed={selectedId===node.id} aria-label={`${onMove?'Move':'Select'} ${node.label}`} title={node.label}
     className={`nodrag nopan pointer-events-auto absolute touch-none rounded-sm hover:ring-2 focus-visible:ring-2 ${active?'ring-2 ring-pink-500 bg-pink-400/15':'ring-primary'} ${onMove?'cursor-grab active:cursor-grabbing':'cursor-pointer'} ${target?'':'border bg-card px-2 text-xs text-foreground'}`}
     style={{left:(target?.left??0)+pos.x,top:(target?.top??height+8+i*26)+pos.y,width:target?.width,height:target?.height,minWidth:8,minHeight:8,zIndex:moving?.id===node.id?101:undefined}}
     onClick={()=>onSelect?.(node)}
     onPointerDown={e=>{if(!onMove||e.button!==0)return;e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);drag.current={id:node.id,startX:e.clientX,startY:e.clientY,zoom:getZoom()};}}
     onPointerMove={e=>{if(drag.current?.id===node.id)setMoving({id:node.id,offset:offset(e)});}}
     onPointerUp={e=>{if(drag.current?.id!==node.id)return;const end=offset(e);drag.current=null;setMoving(null);if(end.x!==node.offset.x||end.y!==node.offset.y)onMove?.(node.id,end);}}
     onLostPointerCapture={()=>{drag.current=null;setMoving(null);}}
     onKeyDown={e=>{if(!onMove||!['ArrowRight','ArrowLeft','ArrowDown','ArrowUp'].includes(e.key))return;e.stopPropagation();e.preventDefault();const step=e.shiftKey?10:1;onMove(node.id,{x:bound(pos.x+(e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0)),y:bound(pos.y+(e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0))});}}>
      {!target&&node.label}
      <MermaidNoteBadges noteCount={linked.length} unreadCount={linked.reduce((sum,n)=>sum+(n.unreadCount??0),0)} />
     </button>;
  })}
 </div>;
}
