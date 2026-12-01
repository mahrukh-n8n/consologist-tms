"use client";

import { useMemo, type RefObject } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { highlightPassages, type NoteRange } from "@/lib/documents/passages";
import "./document-style.css";

export function DocumentReader({ markdown, ranges, host, onHighlight }: {
  markdown: string; ranges: NoteRange[]; host: RefObject<HTMLDivElement | null>;
  onHighlight: (ids: number[]) => void;
}) {
  const content = useMemo(() => (
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[highlightPassages, ranges]]}>{markdown}</ReactMarkdown>
  ), [markdown, ranges]);
  return (
    <div ref={host} className="portfolio-document-prose tms-prose min-h-full break-words px-4 py-3 leading-relaxed sm:px-8"
      onClick={event => {
        const mark = event.target instanceof Element && event.target.closest<HTMLElement>("mark[data-note-ids]");
        if (!mark || window.getSelection()?.toString()) return;
        event.preventDefault();
        onHighlight(mark.dataset.noteIds!.split(" ").map(Number));
      }}
    >{content}</div>
  );
}
