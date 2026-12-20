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
import { Maximize2, MessageSquare, Minimize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Layout, Offset } from "@/lib/documents/mermaid-layout";
import MermaidPreview, { PreviewImage } from "./mermaid-preview";
import { useFlowSurface, surfaceEdges } from "./mermaid-flow-surface";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  mermaidDiagramKey,
  type MermaidFlow,
} from "@/lib/documents/mermaid-flow";
import type { DiagramAnchor } from "@/lib/documents/schema";
import { threadEntries, threadRootIds } from "@/lib/documents/threads";
import {
  useDiagramNotes,
  type DiagramNotesContextValue,
} from "./diagram-notes-context";
import { VoiceNoteRecorder } from "./voice-note-recorder";
import {

  mermaidFlowToReactFlow,
  mermaidNodeTypes,
  type MermaidCanvasNode,
} from "./mermaid-flow-nodes";

function anchorKey(anchor: DiagramAnchor) {
  return `${anchor.entityType}:${anchor.entityId}`;
}

function noteAge(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days < 7 ? `${days}d ago` : new Date(iso).toLocaleDateString();
}

// Fullscreen portals remount the rail. Keep drafts on the chart instead.
function useRailDrafts() {
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [replyText, setReplyText] = useState("");
  return { text, setText, replyTo, setReplyTo, replyText, setReplyText };
}

function DiagramNotesRail({
  drafts, onReanchor, reanchorControls,
  expanded, onClose, visible, onClear, saved,
  notes,
  threadNotes,
  activeNoteIds,
  unreadNoteIds,
  selectedAnchor,
  canAddNote,
  pending,
  onViewNote,
  onAddNote,
  onReply,
  onReplyVoice,
}: DiagramNotesContextValue & {
  drafts: ReturnType<typeof useRailDrafts>;
  expanded:boolean; onClose:()=>void;
  visible: boolean;
  saved: boolean;
  onClear: () => void;
}) {
  const { text, setText, replyTo, setReplyTo, replyText, setReplyText } = drafts;
  const unread = new Set(unreadNoteIds);
  const roots = useMemo(
    () => new Map(notes.map((note) => [note.id, note.anchor])),
    [notes],
  );
  const rootIds = useMemo(() => threadRootIds(threadNotes), [threadNotes]);
  const entries = useMemo(
    // Empty focus means all document threads, not an empty diagram.
    () => (roots.size ? threadEntries(threadNotes, [...roots.keys()]) : []),
    [roots, threadNotes],
  );
  const list = useRef<HTMLDivElement>(null);
  const activeId = activeNoteIds.length === 1 ? activeNoteIds[0] : undefined;
  const latestId = threadNotes.at(-1)?.id;
  const previousLatest = useRef(latestId);
  useEffect(() => {
    const added = previousLatest.current !== latestId;
    previousLatest.current = latestId;
    const panel = list.current;
    if (!visible || !panel) return;
    const target = panel.querySelector<HTMLElement>(
      `[data-thread-note="${added ? latestId : activeId}"]`,
    );
    if (added && !target) return;
    // Keep the document and diagram viewport still while the rail scrolls.
    panel.scrollTop = target
      ? target.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop - 12
      : 0;
  }, [visible, selectedAnchor, activeId, latestId]);
  return (
    <section
      aria-label="Diagram notes"
      className={cn("flex w-full flex-col overflow-hidden border border-border bg-background text-sm shadow-xl",expanded?"h-full":"max-h-[min(22rem,45dvh)] rounded-lg")}
    >
      <div className="border-b border-border px-3 py-2">
        <div className="flex items-center justify-between"><p className="font-heading font-bold">Diagram notes ({notes.length})</p>{expanded && <Button type="button" variant="ghost" size="sm" onClick={onClose}>Close notes</Button>}</div>
        {reanchorControls && (expanded || selectedAnchor) ? reanchorControls : (selectedAnchor ? (
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-xs text-muted-foreground">
              Selected {selectedAnchor.entityType}: {selectedAnchor.label}
            </p>
            <Button type="button" size="sm" variant="ghost" onClick={onClear}>All notes</Button>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            Select a diagram item to link a note.
          </p>
        ))}
      </div>
      <div ref={list} className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-3">
        {!entries.length && (
          <p className="text-xs text-muted-foreground">
            {selectedAnchor
              ? "No notes on this entity yet."
              : "No diagram notes yet."}
          </p>
        )}
        {entries.map((entry) => {
          const rootId = rootIds.get(entry.note.id) ?? entry.note.id;
          const rootAnchor = roots.get(rootId);
          const isNew = unread.has(entry.note.id);
          const isActive = activeNoteIds.includes(rootId);
          return (
            <article
              key={entry.note.id}
              data-thread-note={entry.note.id}
              className={`space-y-2 rounded-md border p-2 ${isNew ? "border-pink-300 bg-pink-50/70" : "border-border"} ${isActive ? "ring-2 ring-pink-300" : ""}`}
              style={
                entry.depth
                  ? {
                      marginInlineStart: `${Math.min(entry.depth, 3) * 0.6}rem`,
                    }
                  : undefined
              }
            >
              {entry.depth > 0 && (
                <p className="text-[11px] text-muted-foreground">
                  Reply to {entry.parentAuthor}
                </p>
              )}
              <button
                type="button"
                className="block w-full text-left"
                onClick={() => onViewNote(entry.note.id)}
              >
                <span className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold">
                    {entry.note.kind === "AUDIO" ? "Voice note" : "Text note"}
                  </span>
                  {isNew ? (
                    <span className="chip chip-pink !text-[10px]">New</span>
                  ) : null}
                </span>
                {rootAnchor && entry.depth === 0 ? (
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {rootAnchor.label} · {rootAnchor.entityType}
                  </span>
                ) : null}
                <span className="block text-[11px] text-muted-foreground">
                  {entry.note.authorName} · {noteAge(entry.note.createdAt)}
                </span>
              </button>
              {entry.note.kind === "AUDIO" ? (
                <audio
                  controls
                  preload="none"
                  className="w-full"
                  src={`/api/documents/attachments/${entry.note.id}`}
                />
              ) : (
                <p className="whitespace-pre-wrap break-words text-xs">
                  {entry.note.noteText}
                </p>
              )}
              {canAddNote && onReanchor && !reanchorControls && entry.note.replyToId == null && (
                <Button type="button" size="sm" variant="ghost" disabled={pending}
                  onClick={() => onReanchor(entry.note)}>Re-anchor</Button>
              )}
              {canAddNote &&
                (replyTo === entry.note.id ? (
                  <div className="space-y-2">
                    <Textarea
                      aria-label={`Reply to ${entry.note.authorName}`}
                      placeholder="Write a reply…"
                      maxLength={4000}
                      autoFocus
                      value={replyText}
                      disabled={pending}
                      onChange={(event) => setReplyText(event.target.value)}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={pending || !replyText.trim()}
                        onClick={() => {
                          onReply(entry.note.id, replyText);
                          setReplyTo(null);
                          setReplyText("");
                        }}
                      >
                        Send reply
                      </Button>
                      <VoiceNoteRecorder
                        disabled={pending}
                        onRecorded={(file) => {
                          onReplyVoice(entry.note.id, file);
                          setReplyTo(null);
                          setReplyText("");
                        }}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() => {
                          setReplyTo(null);
                          setReplyText("");
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => {
                      setReplyTo(entry.note.id);
                      setReplyText("");
                    }}
                  >
                    Reply
                  </Button>
                ))}
            </article>
          );
        })}
      </div>
      {!reanchorControls && selectedAnchor && canAddNote && !saved && <p className="p-3 text-xs">Save this diagram before adding a note to this item.</p>}
      {!reanchorControls && selectedAnchor && canAddNote && saved && (
        <div className="space-y-2 border-t border-border p-3">
          <Textarea
            aria-label={`Note on ${selectedAnchor.label}`}
            placeholder="Write a note…"
            maxLength={4000}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <Button
            type="button"
            size="sm"
            disabled={pending || !text.trim()}
            onClick={() => {
              onAddNote(text, selectedAnchor);
              setText("");
            }}
          >
            Add note
          </Button>
        </div>
      )}
    </section>
  );
}

type CanvasProps = {flow:MermaidFlow;layout?:never;onMove?:never} | {flow?:never;layout:Layout;onMove?:(id:string,offset:Offset)=>void};
export function useChartNotes(source:string, expanded:boolean, flow?:MermaidFlow, editorView?:ReturnType<typeof mermaidFlowToReactFlow>) {
  // Undefined means initially hidden; false means explicitly dismissed.
  const [inlineOpen, setInlineOpen] = useState<boolean>();
  const [fullscreenOpen, setFullscreenOpen] = useState(true);
  const setNotesOpen = expanded ? setFullscreenOpen : setInlineOpen;
  const notesContext = useDiagramNotes();
  const drafts = useRailDrafts();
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
    if (!notesVisible || (!diagramNotes.length && !selectedAnchor)) return base;
    const counts = new Map<string, number>();
    const active = new Set(activeNoteIds);
    const activeEntities = new Set<string>();
    for (const entry of diagramNotes) {
      const key = anchorKey(entry.anchor);
      counts.set(key, (counts.get(key) ?? 0) + 1);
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
          data: { ...node.data, noteCount, noteActive, noteSelected },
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
      <MessageSquare />{notesVisible ? "Hide notes" : "Show notes"}
    </Button>
  );
  const rail = notesContext && (
    <div hidden={!notesVisible} className={expanded ? "absolute inset-y-0 right-0 z-40 w-[min(20rem,100vw)]" : undefined}>
      <DiagramNotesRail {...notesContext} drafts={drafts} expanded={expanded} onClose={()=>setNotesOpen(false)}
        visible={notesVisible} onClear={clearEntity} notes={notesContext.reanchorControls ? diagramNotes : railNotes} selectedAnchor={selectedAnchor}
        saved={!selectedAnchor || (notesContext.canAnchor?.(selectedAnchor) ?? true)} />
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
  const source=flow ? flow.source : layout.source;
  const {rail,toggle,view,railExpanded,setFullscreenOpen,notesContext,diagramKey,diagramNotes,activeNoteIds,selectedAnchor,notesVisible,clearEntity,selectEntity}=useChartNotes(source,expanded,flow);
  const surface = useFlowSurface(flow, view?.nodes ?? [], view?.edges ?? []);
  const instance = useRef<ReactFlowInstance<MermaidCanvasNode, Edge> | null>(
    null,
  );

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
      if (event.key !== "Escape") return;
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

        {toggle}
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            if (!expanded) setFullscreenOpen(true);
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
        {layout ? (
          <MermaidPreview flow={layout} onPaneClick={clearEntity} items={{nodes:layout.nodes,onMove,onSelect:notesContext ? (node)=>selectEntity('node',node.id,node.label) : undefined,notes:notesVisible ? diagramNotes : [], activeNoteIds,selectedId:notesVisible?selectedAnchor?.entityId:undefined}}/>
        ) : surface.imageOnly ? (
          <PreviewImage result={surface.image} onPaneClick={clearEntity} />
        ) : (
          <ReactFlow<MermaidCanvasNode, Edge>
            proOptions={{ hideAttribution: true }}
            className={surface.boxes ? 'native-flow' : undefined}
            nodes={surface.nodes.map((node) => ({ ...node, draggable: false, connectable: false }))}
            edges={surface.edges}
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
            elementsSelectable={false}
            onNodesChange={() => {}}
            onEdgesChange={() => {}}
            fitView
            fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
            panOnScroll={false}
            zoomOnScroll={false}
            minZoom={0.001}
            maxZoom={4}
          >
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
