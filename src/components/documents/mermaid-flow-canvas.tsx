"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ReactFlow, Background, Controls, type Edge, type ReactFlowInstance } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Maximize2, Minimize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { MermaidFlow } from "@/lib/documents/mermaid-flow";
import { mermaidFlowToReactFlow, mermaidNodeTypes, type MermaidCanvasNode } from "./mermaid-flow-nodes";

export default function MermaidFlowCanvas({ flow }: { flow: MermaidFlow }) {
  const [expanded, setExpanded] = useState(false);
  const view = useMemo(() => mermaidFlowToReactFlow(flow), [flow]);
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

  const content = (
    <div data-theme={flow.theme ?? "default"} className={cn("document-diagram mermaid-flow-view overflow-hidden rounded-lg border border-border bg-card text-foreground",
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
          nodesDraggable={false} nodesConnectable={false} nodesFocusable={false} edgesFocusable={false} elementsSelectable={false}
          onNodesChange={() => {}} onEdgesChange={() => {}}
          fitView fitViewOptions={{ padding: 0.15, maxZoom: 1 }} panOnScroll={false} zoomOnScroll={false} minZoom={0.1} maxZoom={4}
        >
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
        {!flow.nodes.length && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Empty diagram</div>}
      </div>
    </div>
  );
  return expanded ? createPortal(content, document.body) : content;
}
