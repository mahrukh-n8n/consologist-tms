"use client";

import { useEffect, useRef } from "react";
import { useNodesInitialized, useReactFlow } from "@xyflow/react";
import type { DiagramAnchor } from "@/lib/documents/schema";
import { useDiagramNotes } from "./diagram-notes-context";

// Mounted inside the current React Flow (including the fullscreen portal).
export function MermaidFocus({ diagramKey, items, onSelect }: {
  diagramKey: string;
  items?: boolean;
  onSelect?: (request: DiagramAnchor) => void;
}) {
  const marker = useRef<HTMLSpanElement>(null);
  const handled = useRef<DiagramAnchor | null>(null);
  const selected = useRef<DiagramAnchor | null>(null);
  const { focusRequest, onFocusHandled } = useDiagramNotes() ?? {};
  const ready = useNodesInitialized();
  const { viewportInitialized, getZoom, screenToFlowPosition, setViewport } = useReactFlow();

  useEffect(() => {
    if (!focusRequest) {
      handled.current = null;
      selected.current = null;
      return;
    }
    if (focusRequest.diagramKey !== diagramKey || handled.current === focusRequest ||
        (!items && !ready) || !viewportInitialized) return;
    const root = marker.current?.closest<HTMLElement>(".react-flow");
    if (!root) return;
    const id = CSS.escape(focusRequest.entityId);
    const selector = items ? `[data-item="${id}"]`
      : focusRequest.entityType === "edge" ? `.react-flow__edge[data-id="${id}"] path.react-flow__edge-path`
      : `.react-flow__node[data-id="${id}"]`;

    // Let initial fitView and SVG hit-target measurement finish first.
    let frame = 0;
    const focus = () => {
      const target = root.querySelector(selector);
      if (!target) return;
      // Selection can add a toolbar row and shrink the fullscreen pane.
      if (onSelect && selected.current !== focusRequest) {
        selected.current = focusRequest;
        onSelect(focusRequest);
        frame = requestAnimationFrame(focus);
        return;
      }
      const bounds = target.getBoundingClientRect();
      if (!(bounds.width || bounds.height) ||
          !root.clientWidth || !root.clientHeight) return;
      observer.disconnect();
      const center = screenToFlowPosition({
        x: bounds.left + bounds.width / 2,
        y: bounds.top + bounds.height / 2,
      });
      const zoom = Math.min(2, 0.75 * getZoom() * Math.min(
        root.clientWidth / bounds.width, root.clientHeight / bounds.height,
      ));
      handled.current = focusRequest;
      void setViewport({
        x: root.clientWidth / 2 - center.x * zoom,
        y: root.clientHeight / 2 - center.y * zoom,
        zoom,
      });
      root.scrollIntoView({ block: "center", inline: "nearest" });
      onFocusHandled?.(focusRequest);
    };
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(focus);
    });
    observer.observe(root, { childList: true, subtree: true });
    frame = requestAnimationFrame(() => { frame = requestAnimationFrame(focus); });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [diagramKey, focusRequest, getZoom, items, onFocusHandled, onSelect, ready,
      screenToFlowPosition, setViewport, viewportInitialized]);

  return <span hidden ref={marker} />;
}