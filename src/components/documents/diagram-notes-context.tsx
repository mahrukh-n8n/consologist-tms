"use client";

import { createContext, useContext } from "react";
import type { DocumentAttachmentMeta } from "@/lib/documents/attachment";
import type { DiagramAnchor } from "@/lib/documents/schema";

export type DiagramNoteEntry = {
  id: number;
  anchor: DiagramAnchor;
  note: DocumentAttachmentMeta;
};

export type DiagramNotesContextValue = {
  notes: DiagramNoteEntry[];
  threadNotes: DocumentAttachmentMeta[];
  activeNoteIds: number[];
  unreadNoteIds: number[];
  selectedAnchor: DiagramAnchor | null;
  canAddNote: boolean;
  onReanchor?: (root: DocumentAttachmentMeta) => void;
  reanchorControls?: React.ReactNode;
  canAnchor?: (anchor: DiagramAnchor) => boolean;
  pending: boolean;
  onSelectEntity: (anchor: DiagramAnchor | null) => void;
  onViewNote: (noteId: number) => void;
  onAddNote: (text: string, anchor: DiagramAnchor) => void;
  onReply: (parentId: number, text: string) => void;
  onReplyVoice: (parentId: number, file: File) => void;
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
  return (
    <DiagramNotesContext.Provider value={value}>
      {children}
    </DiagramNotesContext.Provider>
  );
}

export function useDiagramNotes() {
  return useContext(DiagramNotesContext);
}
