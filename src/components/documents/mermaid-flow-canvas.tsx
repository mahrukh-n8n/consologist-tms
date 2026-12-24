"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import {
  ReactFlow,
  Background,
  Controls,
  type Edge,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Maximize2, MessageSquare, Minimize2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Layout, Offset } from "@/lib/documents/mermaid-layout";
import MermaidPreview, { PreviewImage } from "./mermaid-preview";
import { MermaidFocus } from "./mermaid-focus";
import { MermaidSearchBar } from "./mermaid-search";
import { mermaidSearchItems, type MermaidSearchItem } from "@/lib/documents/mermaid-search";
import { useFlowSurface, surfaceEdges } from "./mermaid-flow-surface";
import { useNoteDrafts } from "./notes-panel";
import { cn } from "@/lib/utils";
import {
  mermaidDiagramKey,
  type MermaidFlow,
} from "@/lib/documents/mermaid-flow";
import type { DiagramAnchor } from "@/lib/documents/schema";
import {
  useDiagramNotes,
} from "./diagram-notes-context";
import {

  mermaidFlowToReactFlow,
  mermaidNodeTypes,
  type MermaidCanvasNode,
} from "./mermaid-flow-nodes";

function anchorKey(anchor: DiagramAnchor) {
  return `${anchor.entityType}:${anchor.entityId}`;
}

type CanvasProps = {flow:MermaidFlow;layout?:never;onMove?:never} | {flow?:never;layout:Layout;onMove?:(id:string,offset:Offset)=>void};
export function useChartNotes(source:string, expanded:boolean, exit: () => void, flow?:MermaidFlow, editorView?:ReturnType<typeof mermaidFlowToReactFlow>) {
  // Undefined means initially hidden; false means explicitly dismissed.
  const [inlineOpen, setInlineOpen] = useState<boolean>();
  const [fullscreenOpen, setFullscreenOpen] = useState(true);
  const setNotesOpen = expanded ? setFullscreenOpen : setInlineOpen;
  const notesContext = useDiagramNotes();
  const drafts = useNoteDrafts();
  const diagramKey = useMemo(
    () => flow?.diagramKey ?? mermaidDiagramKey(source),
    [flow?.diagramKey, source],
  );
  const diagramNotes = useMemo(
    () =>
      (notesContext?.notes ?? []).filter(
        (entry) => entry.anchor.diagramKey === diagramKey,
      ),
    [diagramKey, notesContext?.notes],
  );
  const activeNoteIds = useMemo(
    () => notesContext?.activeNoteIds ?? [],
    [notesContext?.activeNoteIds],
  );
  const selectedAnchor =
    notesContext?.selectedAnchor?.diagramKey === diagramKey
      ? notesContext.selectedAnchor
      : null;
  const notesVisible = expanded ? fullscreenOpen : !!inlineOpen;
  // A restored draft can still point at the old entity. Keep the moved
  // thread visible until the next selection, without retargeting the draft.
  const railNotes = useMemo(() => selectedAnchor
    ? diagramNotes.filter(({ anchor, id }) =>
        activeNoteIds.includes(id) || (anchor.entityType === selectedAnchor.entityType &&
        anchor.entityId === selectedAnchor.entityId))
    : diagramNotes, [diagramNotes, selectedAnchor, activeNoteIds]);
  function clearEntity() {
    if (selectedAnchor) notesContext?.onSelectEntity(null);
  }

  const view = useMemo(() => {
    if(!flow)return null;
    const base = editorView ?? mermaidFlowToReactFlow(flow);
    if (!notesVisible && editorView) return base;
    if (!selectedAnchor && (!notesVisible || !diagramNotes.length)) return base;
    const counts = new Map<string, number>();
    const unread = new Map<string, number>();
    const active = new Set(activeNoteIds);
    const activeEntities = new Set<string>();
    for (const entry of notesVisible ? diagramNotes : []) {
      const key = anchorKey(entry.anchor);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      unread.set(key, (unread.get(key) ?? 0) + (entry.unreadCount ?? 0));
      if (active.has(entry.id)) activeEntities.add(key);
    }
    const isSelected = (type: DiagramAnchor["entityType"], id: string) =>
      selectedAnchor?.entityType === type && selectedAnchor.entityId === id;
    return {
      ...base,
      nodes: base.nodes.map<MermaidCanvasNode>((node) => {
        const type = node.type === "diagramGroup" ? "group" : "node";
        const key = `${type}:${node.id}`;
        const noteCount = counts.get(key) ?? 0;
        const noteActive = activeEntities.has(key);
        const noteSelected = isSelected(type, node.id);
        if (!noteCount && !noteActive && !noteSelected) return node;
        return {
          ...node,
          ...(!editorView && noteSelected && { selected: true }),
          data: { ...node.data, noteCount, unreadCount: unread.get(key), noteActive, noteSelected },
        } as MermaidCanvasNode;
      }),
      edges: base.edges.map((edge) => {
        const key = `edge:${edge.id}`;
        const noteCount = counts.get(key) ?? 0;
        const noteActive = activeEntities.has(key);
        const noteSelected = isSelected("edge", edge.id);
        if (!noteCount && !noteActive && !noteSelected) return edge;
        return {
          ...edge,
          ...(!editorView && noteSelected && { selected: true }),
          data: { ...edge.data, noteCount, unreadCount: unread.get(key) },
          className: [
            edge.className,
            noteCount ? "diagram-edge-has-notes" : "",
            noteActive ? "diagram-edge-note-active" : "",
            noteSelected ? "diagram-edge-note-selected" : "",
          ]
            .filter(Boolean)
            .join(" "),
        };
      }),
    };
  }, [activeNoteIds, diagramNotes, flow, editorView, notesVisible, selectedAnchor]);
  const railExpanded=expanded && !!notesContext && notesVisible;
  function selectEntity(entityType: DiagramAnchor["entityType"],entityId:string,label:string) {
    if (!notesContext) return;
    if (!expanded && inlineOpen === undefined) setInlineOpen(true);
    notesContext.onSelectEntity({diagramKey,entityType,entityId,label:label.trim().slice(0,8000)||entityId}, !expanded && inlineOpen !== false);
  }
  const toggle = notesContext && (
    <Button type="button" size="sm" variant="outline" onClick={()=>setNotesOpen(!notesVisible)}
      aria-expanded={notesVisible} aria-label={notesVisible ? "Hide diagram notes" : "Show diagram notes"}>
      <MessageSquare /><span>{notesVisible ? "Hide notes" : "Show notes"}</span>
    </Button>
  );
  const rail = notesContext && notesVisible && (
    <div className={expanded ? "absolute inset-y-0 right-0 z-40 w-[min(20rem,100vw)]" : undefined}>
      <section aria-label="Diagram notes" className={cn(
        "flex w-full flex-col overflow-hidden border border-border bg-background text-sm shadow-xl",
        expanded ? "h-full" : "h-[min(28rem,65dvh)] rounded-lg",
      )}>
        {notesContext.renderNotes({
          diagramKey, expanded, drafts, exit, close: () => setNotesOpen(false),
          rootIds: (notesContext.reanchorControls ? diagramNotes : railNotes).map(note => note.id),
        })}
      </section>
    </div>
  );
  return {rail,toggle,view,railExpanded,setFullscreenOpen,notesContext,diagramKey,diagramNotes,activeNoteIds,selectedAnchor,notesVisible,clearEntity,selectEntity};
}

const MermaidFlowEditor = dynamic(() => import("./mermaid-flow-editor"), { ssr: false });

export default function MermaidFlowCanvas(props: CanvasProps) {
  const notesContext = useDiagramNotes();
  const { flow } = props;
  if (flow && notesContext?.onEditFlow) {
    return <MermaidFlowEditor state={flow} onChange={(next) => notesContext.onEditFlow!(flow, next)} />;
  }
  return <DiagramReader {...props} />;
}

function DiagramReader({ flow, layout, onMove }: CanvasProps) {
  const [expanded, setExpanded] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchSelection, setSearchSelection] = useState<MermaidSearchItem | null>(null);
  const source=flow ? flow.source : layout.source;
  const {rail,toggle,view,railExpanded,setFullscreenOpen,notesContext,diagramKey,diagramNotes,activeNoteIds,selectedAnchor,notesVisible,clearEntity,selectEntity}=useChartNotes(source,expanded,()=>setExpanded(false),flow);
  const instance = useRef<ReactFlowInstance<MermaidCanvasNode, Edge> | null>(
    null,
  );
  const searchItems = useMemo(
    () => (flow ? mermaidSearchItems(flow) : []),
    [flow],
  );
  function selectSearchItem(item: MermaidSearchItem | null) {
    setSearchSelection(item);
    if (!item || !flow) return;
    const rf = instance.current;
    if (!rf) return;
    if (item.type === "edge") {
      const edge = flow.edges.find((candidate) => candidate.id === item.id);
      if (edge)
        void rf.fitView({
          nodes: [{ id: edge.source }, { id: edge.target }],
          padding: 0.6,
          maxZoom: 1.5,
          duration: 250,
        });
    } else {
      void rf.fitView({
        nodes: [{ id: item.id }],
        padding: 0.8,
        maxZoom: 1.5,
        duration: 250,
      });
    }
  }
  const surface = useFlowSurface(flow, view?.nodes ?? [], view?.edges ?? []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      void instance.current?.fitView({ padding: 0.15, maxZoom: 1 });
    });
    return () => cancelAnimationFrame(frame);
  }, [expanded]);

  useEffect(() => {
    if (!expanded) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector("[data-note-removal]")) return;
      event.preventDefault();
      event.stopPropagation();
      setExpanded(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [expanded]);



  const content = (
    <div
      data-theme={flow?.theme ?? "default"}
      data-diagram-key={diagramKey}
      data-diagram-notes={notesContext ? "true" : undefined}
      className={cn(
        "document-diagram mermaid-flow-view overflow-hidden rounded-lg border border-border bg-card text-foreground",
        railExpanded && "md:pr-80",
        expanded
          ? "fixed inset-0 z-[100] flex h-[100dvh] w-screen flex-col rounded-none border-0 shadow-2xl"
          : "my-3",
      )}
      data-document-diagram="true"
    >
      <div className="flex flex-wrap justify-end gap-2 border-b border-border p-2">
        {layout && onMove && <div className="mr-auto flex items-center gap-2 text-xs">Drag items to arrange · arrows to nudge
        <Button type="button" size="sm" variant="outline" disabled={!layout.nodes.some(n=>n.offset.x||n.offset.y)} onClick={()=>onMove("",{x:0,y:0})}>Reset layout</Button></div>}

        {flow && (
          <Button
            type="button"
            size="sm"
            variant={searchOpen ? "default" : "outline"}
            aria-pressed={searchOpen}
            onClick={() => {
              if (searchOpen) {
                setSearchOpen(false);
                selectSearchItem(null);
              } else setSearchOpen(true);
            }}
            title="Find text in diagram"
            aria-label="Find text in diagram"
          >
            <Search />
            <span>Find</span>
          </Button>
        )}
        {toggle}
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            if (!expanded) setFullscreenOpen(window.matchMedia('(min-width: 768px)').matches);
            setExpanded(!expanded);
          }}
          aria-label={expanded ? "Exit full screen" : "Full screen diagram"}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
          <span>{expanded ? "Exit full screen" : "Full screen"}</span>
        </Button>
      </div>
      <div
        className={cn(
          "diagram-surface relative w-full",
          expanded ? "min-h-0 flex-1" : "h-[clamp(320px,55dvh,620px)]",
        )}
        data-background="default"
        aria-label="Mermaid diagram"
      >
        {surface.frame}
        {flow && searchOpen && (
          <MermaidSearchBar
            items={searchItems}
            onSelect={selectSearchItem}
            onClose={() => setSearchOpen(false)}
          />
        )}
        {layout ? (
          <MermaidPreview flow={layout} onPaneClick={clearEntity} items={{diagramKey,nodes:layout.nodes,onMove,onSelect:notesContext ? (node)=>selectEntity('node',node.id,node.label) : undefined,notes:notesVisible ? diagramNotes : [], activeNoteIds,selectedId:selectedAnchor?.entityId}}/>
        ) : surface.imageOnly ? (
          <PreviewImage result={surface.image} onPaneClick={clearEntity} />
        ) : (
          <ReactFlow<MermaidCanvasNode, Edge>
            proOptions={{ hideAttribution: true }}
            className={surface.boxes ? 'native-flow' : undefined}
            nodes={surface.nodes.map((node) => ({
              ...node,
              selectable: !!notesContext,
              draggable: false,
              connectable: false,
              selected: Boolean(
                node.selected ||
                  (searchSelection &&
                    searchSelection.type !== "edge" &&
                    searchSelection.id === node.id),
              ),
            }))}
            edges={surface.edges.map((edge) => ({
              ...edge,
              selected: Boolean(
                edge.selected ||
                  (searchSelection &&
                    searchSelection.type === "edge" &&
                    searchSelection.id === edge.id),
              ),
            }))}
            nodeTypes={mermaidNodeTypes}
            edgeTypes={surfaceEdges}
            onPaneClick={clearEntity}
            onInit={(value) => {
              instance.current = value;
            }}
            onNodeClick={(_, node) => {
              if (!notesContext) return;
              const label = String(
                (node.data as { label?: string }).label ?? node.id,
              );
              selectEntity(
                node.type === "diagramGroup" ? "group" : "node",
                node.id,
                label,
              );
            }}
            onEdgeClick={(_, edge) =>
              selectEntity(
                "edge",
                edge.id,
                edge.label
                  ? String(edge.label)
                  : `${edge.source} → ${edge.target}`,
              )
            }
            nodesDraggable={false}
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            elementsSelectable={!!notesContext}
            onNodesChange={() => {}}
            onEdgesChange={() => {}}
            fitView
            fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
            panOnScroll={false}
            zoomOnScroll={false}
            minZoom={0.001}
            maxZoom={4}
          >
            <MermaidFocus diagramKey={diagramKey} />
            {surface.background ?? <Background />}
            <Controls showInteractive={false} />
          </ReactFlow>
        )}
        {flow && !flow.nodes.length && !flow.source.trim() && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
            Empty diagram
          </div>
        )}
      </div>
      {rail}
    </div>
  );
  return expanded ? createPortal(content, document.body) : content;
}
