"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ReactFlow, Background, Controls, type Edge, type ReactFlowInstance } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Maximize2, Minimize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { mermaidDiagramKey, type MermaidFlow } from "@/lib/documents/mermaid-flow";
import type { DiagramAnchor } from "@/lib/documents/schema";
import { useDiagramNotes, type DiagramNoteEntry } from "./diagram-notes-context";
import { mermaidFlowToReactFlow, mermaidNodeTypes, type MermaidCanvasNode } from "./mermaid-flow-nodes";

function anchorKey(anchor: DiagramAnchor) {
  return `${anchor.entityType}:${anchor.entityId}`;
}

function DiagramNotesRail({ notes, activeNoteIds, selectedAnchor, canAddNote, onViewNote, onAddNote }: {
  notes: DiagramNoteEntry[];
  activeNoteIds: number[];
  selectedAnchor: DiagramAnchor | null;
  canAddNote: boolean;
  onViewNote: (noteId: number) => void;
  onAddNote: (text: string, anchor: DiagramAnchor) => void;
}) {
  const [text, setText] = useState("");
  const active = new Set(activeNoteIds);
  const selectedNotes = selectedAnchor ? notes.filter(note => anchorKey(note.anchor) === anchorKey(selectedAnchor)) : [];
  const visibleNotes = selectedAnchor ? [...selectedNotes, ...notes.filter(note => anchorKey(note.anchor) !== anchorKey(selectedAnchor))] : notes;
  return <section aria-label="Diagram notes" className="absolute right-3 top-14 z-20 flex max-h-[70%] w-[min(20rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-lg border border-border bg-background/95 text-sm shadow-xl backdrop-blur">
    <div className="border-b border-border px-3 py-2">
      <p className="font-heading font-bold">Diagram notes ({notes.length})</p>
      {selectedAnchor ? <p className="truncate text-xs text-muted-foreground">Selected {selectedAnchor.entityType}: {selectedAnchor.label}</p>
        : <p className="text-xs text-muted-foreground">Select a node, group or edge to link a note.</p>}
    </div>
    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
      {!visibleNotes.length && <p className="text-xs text-muted-foreground">{selectedAnchor ? "No notes on this entity yet." : "No diagram notes yet."}</p>}
      {visibleNotes.map(entry => <article key={entry.id} className={`space-y-1 rounded-md border p-2 ${active.has(entry.id) ? "border-pink-300 bg-pink-50/70" : "border-border"}`}>
        <button type="button" className="block w-full text-left" onClick={() => onViewNote(entry.id)}>
          <span className="block truncate text-xs font-semibold">{entry.anchor.label}</span>
          <span className="block text-[11px] text-muted-foreground">{entry.note.authorName} · {entry.anchor.entityType}</span>
        </button>
        {entry.note.kind === "AUDIO" ? <audio controls preload="none" className="w-full" src={`/api/documents/attachments/${entry.id}`} />
          : <p className="whitespace-pre-wrap break-words text-xs">{entry.note.noteText}</p>}
      </article>)}
    </div>
    {selectedAnchor && canAddNote && <div className="space-y-2 border-t border-border p-3">
      <Textarea aria-label={`Note on ${selectedAnchor.label}`} placeholder="Write a note…" maxLength={4000} value={text} onChange={event => setText(event.target.value)} />
      <Button type="button" size="sm" disabled={!text.trim()} onClick={() => { onAddNote(text, selectedAnchor); setText(""); }}>Add note</Button>
    </div>}
  </section>;
}

export default function MermaidFlowCanvas({ flow }: { flow: MermaidFlow }) {
  const [expanded, setExpanded] = useState(false);
  const notesContext = useDiagramNotes();
  const diagramKey = useMemo(() => mermaidDiagramKey(flow.source), [flow.source]);
  const diagramNotes = useMemo(() => (notesContext?.notes ?? []).filter(entry => entry.anchor.diagramKey === diagramKey), [diagramKey, notesContext?.notes]);
  const activeNoteIds = useMemo(() => notesContext?.activeNoteIds ?? [], [notesContext?.activeNoteIds]);
  const selectedAnchor = notesContext?.selectedAnchor?.diagramKey === diagramKey ? notesContext.selectedAnchor : null;
  const view = useMemo(() => {
    const base = mermaidFlowToReactFlow(flow);
    if (!diagramNotes.length && !selectedAnchor) return base;
    const counts = new Map<string, number>();
    const active = new Set(activeNoteIds);
    const activeEntities = new Set<string>();
    for (const entry of diagramNotes) {
      const key = anchorKey(entry.anchor);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      if (active.has(entry.id)) activeEntities.add(key);
    }
    const isSelected = (type: DiagramAnchor["entityType"], id: string) => selectedAnchor?.entityType === type && selectedAnchor.entityId === id;
    return {
      ...base,
      nodes: base.nodes.map<MermaidCanvasNode>(node => {
        const type = node.type === "diagramGroup" ? "group" : "node";
        const key = `${type}:${node.id}`;
        const noteCount = counts.get(key) ?? 0;
        const noteActive = activeEntities.has(key);
        const noteSelected = isSelected(type, node.id);
        if (!noteCount && !noteActive && !noteSelected) return node;
        return { ...node, data: { ...node.data, noteCount, noteActive, noteSelected } } as MermaidCanvasNode;
      }),
      edges: base.edges.map(edge => {
        const key = `edge:${edge.id}`;
        const noteCount = counts.get(key) ?? 0;
        const noteActive = activeEntities.has(key);
        const noteSelected = isSelected("edge", edge.id);
        if (!noteCount && !noteActive && !noteSelected) return edge;
        return {
          ...edge,
          className: [edge.className, noteCount ? "diagram-edge-has-notes" : "", noteActive ? "diagram-edge-note-active" : "",
            noteSelected ? "diagram-edge-note-selected" : ""].filter(Boolean).join(" "),
        };
      }),
    };
  }, [activeNoteIds, diagramNotes, flow, selectedAnchor]);
  const instance = useRef<ReactFlowInstance<MermaidCanvasNode, Edge> | null>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => { void instance.current?.fitView({ padding: 0.15, maxZoom: 1 }); });
    return () => cancelAnimationFrame(frame);
  }, [flow.source, flow.nodes.length, flow.groups?.length, expanded]);

  useEffect(() => {
    if (!expanded) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault(); event.stopPropagation(); setExpanded(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener("keydown", onKeyDown, true); };
  }, [expanded]);

  function selectEntity(entityType: DiagramAnchor["entityType"], entityId: string, label: string) {
    if (!notesContext) return;
    notesContext.onSelectEntity({ diagramKey, entityType, entityId, label: label.trim().slice(0, 8000) || entityId });
  }

  const content = (
    <div data-theme={flow.theme ?? "default"} data-diagram-key={diagramKey} data-diagram-notes={notesContext ? "true" : undefined}
      className={cn("document-diagram mermaid-flow-view overflow-hidden rounded-lg border border-border bg-card text-foreground",
      expanded ? "fixed inset-0 z-[100] flex h-[100dvh] w-screen flex-col rounded-none border-0 shadow-2xl" : "my-3")} data-document-diagram="true">
      <div className={cn("diagram-surface relative w-full", expanded ? "min-h-0 flex-1" : "h-[360px]")} data-background="default" aria-label="Mermaid diagram">
        <div className="absolute right-2 top-2 z-10">
          <Button type="button" size="sm" variant="outline" onClick={() => setExpanded(value => !value)} aria-label={expanded ? "Exit full screen" : "Full screen diagram"}>
            {expanded ? <Minimize2 /> : <Maximize2 />}<span>{expanded ? "Exit full screen" : "Full screen"}</span>
          </Button>
        </div>
        <ReactFlow<MermaidCanvasNode, Edge>
          nodes={view.nodes} edges={view.edges} nodeTypes={mermaidNodeTypes}
          onInit={value => { instance.current = value; }}
          onNodeClick={(_, node) => {
            if (!notesContext) return;
            const label = String((node.data as { label?: string }).label ?? node.id);
            selectEntity(node.type === "diagramGroup" ? "group" : "node", node.id, label);
          }}
          onEdgeClick={(_, edge) => selectEntity("edge", edge.id, edge.label ? String(edge.label) : `${edge.source} → ${edge.target}`)}
          nodesDraggable={false} nodesConnectable={false} nodesFocusable={false} edgesFocusable={false} elementsSelectable={false}
          onNodesChange={() => {}} onEdgesChange={() => {}}
          fitView fitViewOptions={{ padding: 0.15, maxZoom: 1 }} panOnScroll={false} zoomOnScroll={false} minZoom={0.1} maxZoom={4}
        >
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
        {!flow.nodes.length && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Empty diagram</div>}
        {expanded && notesContext && (diagramNotes.length > 0 || selectedAnchor) && <DiagramNotesRail
          notes={diagramNotes} activeNoteIds={activeNoteIds} selectedAnchor={selectedAnchor}
          canAddNote={notesContext.canAddNote} onViewNote={notesContext.onViewNote} onAddNote={notesContext.onAddNote} />}
      </div>
    </div>
  );
  return expanded ? createPortal(content, document.body) : content;
}
