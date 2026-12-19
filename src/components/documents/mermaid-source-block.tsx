"use client";

import { Maximize2, Minimize2 } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import "@xyflow/react/dist/style.css";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MAX_MERMAID_SOURCE } from "@/lib/documents/mermaid-flow";
import MermaidPreview from "./mermaid-preview";

export default function MermaidSourceBlock({
  source,
  onChange,
}: {
  source: string;
  onChange?: (source: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      setExpanded(false);
    };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [expanded]);
  const content = (
    <div
      data-document-diagram="true"
      className={
        expanded
          ? "document-diagram fixed inset-0 z-[100] flex h-[100dvh] flex-col bg-card"
          : "document-diagram my-3 overflow-hidden rounded-lg border border-border bg-card"
      }
    >
      <div className="flex justify-end border-b border-border p-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
          {expanded ? "Exit full screen" : "Full screen"}
        </Button>
      </div>
      <div
        className={expanded ? "min-h-0 flex-1" : "h-[clamp(320px,55dvh,620px)]"}
      >
        <MermaidPreview flow={{ source }} />
      </div>
      {onChange && !expanded && (
        <Textarea
          aria-label="Mermaid source"
          className="min-h-40 font-mono text-sm"
          spellCheck={false}
          maxLength={MAX_MERMAID_SOURCE}
          value={source}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </div>
  );
  return expanded ? createPortal(content, document.body) : content;
}
