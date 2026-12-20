"use client";

import { useMemo, type RefObject } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { diagramMarkdownComponents } from "./diagram-markdown";
import {
  DiagramNotesProvider,
  type DiagramNotesContextValue,
} from "./diagram-notes-context";
import { highlightPassages, type NoteRange } from "@/lib/documents/passages";
import { unreadByRoot } from "@/lib/documents/threads";
import "./document-style.css";

export function DocumentReader({
  markdown,
  ranges,
  activeIds,
  host,
  onHighlight,
  diagramNotes,
}: {
  markdown: string;
  ranges: NoteRange[];
  activeIds: number[];
  host: RefObject<HTMLDivElement | null>;
  onHighlight: (ids: number[]) => void;
  diagramNotes?: DiagramNotesContextValue | null;
}) {
  const { threadNotes, unreadNoteIds } = diagramNotes ?? {};
  const unread = useMemo(
    () => unreadByRoot(threadNotes ?? [], unreadNoteIds ?? []),
    [threadNotes, unreadNoteIds],
  );
  const content = useMemo(
    () => (
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={diagramMarkdownComponents}
        rehypePlugins={[[highlightPassages, ranges, activeIds, unread]]}
      >
        {markdown}
      </ReactMarkdown>
    ),
    [markdown, ranges, activeIds, unread],
  );
  return (
    <DiagramNotesProvider value={diagramNotes ?? null}>
      <div
        ref={host}
        className="portfolio-document-prose tms-prose min-h-full break-words px-4 py-3 leading-relaxed sm:px-8"
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          if (
            !(event.target instanceof HTMLElement) ||
            !event.target.matches("mark[data-note-ids]")
          )
            return;
          event.preventDefault();
          onHighlight(event.target.dataset.noteIds!.split(" ").map(Number));
        }}
        onClick={(event) => {
          const mark =
            event.target instanceof Element &&
            event.target.closest<HTMLElement>("mark[data-note-ids]");
          if (!mark || window.getSelection()?.toString()) return;
          event.preventDefault();
          onHighlight(mark.dataset.noteIds!.split(" ").map(Number));
        }}
      >
        {content}
      </div>
    </DiagramNotesProvider>
  );
}
