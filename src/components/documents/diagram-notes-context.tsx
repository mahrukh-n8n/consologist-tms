"use client";

import type { ChartScope } from "./notes-panel";
import { createContext, useContext, useMemo } from "react";
import { unreadByRoot } from "@/lib/documents/threads";
import type { DocumentAttachmentMeta } from "@/lib/documents/attachment";
import type { DiagramAnchor } from "@/lib/documents/schema";
import type { MermaidFlow } from "@/lib/documents/mermaid-flow";
import type { createDiagramDrafts } from "./diagram-drafts";

export type DiagramNoteEntry = {
  id: number;
  unreadCount?: number;
  anchor: DiagramAnchor;
  note: DocumentAttachmentMeta;
};

export type DiagramNotesContextValue = {
  chartDrafts?: ReturnType<typeof createDiagramDrafts>;
  onEditFlow?: (previous: MermaidFlow, next: MermaidFlow) => void;
  notes: DiagramNoteEntry[];
  threadNotes: DocumentAttachmentMeta[];
  activeNoteIds: number[];
  unreadNoteIds: number[];
  selectedAnchor: DiagramAnchor | null;
  focusRequest?: DiagramAnchor | null;
  onFocusHandled?: (request: DiagramAnchor) => void;
  renderNotes: (chart: ChartScope) => React.ReactNode;
  reanchorControls?: React.ReactNode;
  onSelectEntity: (anchor: DiagramAnchor | null, revealNotes?: boolean) => void;

};

const DiagramNotesContext = createContext<DiagramNotesContextValue | null>(
  null,
);

export function DiagramNotesProvider({
  value,
  children,
}: {
  value: DiagramNotesContextValue | null;
  children: React.ReactNode;
}) {
  const context = useMemo(() => {
    if (!value) return null;
    const counts = unreadByRoot(value.threadNotes, value.unreadNoteIds);
    const notes = value.notes.map(entry => ({ ...entry, unreadCount: counts.get(entry.id) ?? 0 }));
    return { ...value, notes };
  }, [value]);
  return (
    <DiagramNotesContext.Provider value={context}>
      {children}
    </DiagramNotesContext.Provider>
  );
}

export function useDiagramNotes() {
  return useContext(DiagramNotesContext);
}
