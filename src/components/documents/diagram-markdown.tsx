"use client";

import dynamic from "next/dynamic";
import { useSyncExternalStore } from "react";
import { DiagramNotesProvider, useDiagramNotes } from "./diagram-notes-context";
import type { Components } from "react-markdown";
import {
  MERMAID_FLOW_LANGUAGE,
  RAW_MERMAID_LANGUAGE,
  isNativeMermaid,
  codeBlockFromPre,
  mermaidDiagramKey,
  type MermaidFlow,
  parseMermaidFlowDocument,
  sourceToMermaidFlow,
} from "@/lib/documents/mermaid-flow";

const MermaidFlowCanvas = dynamic(() => import("./mermaid-flow-canvas"), {
  ssr: false,
  loading: () => (
    <div
      className="h-[360px] rounded-lg border border-border"
      aria-label="Loading Mermaid diagram"
    />
  ),
});

const MermaidSourceBlock = dynamic(() => import("./mermaid-source-block"), {
  ssr: false,
});

function MarkupError({
  message,
  children,
}: {
  message: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p role="alert" className="text-sm text-destructive">
        {message}
      </p>
      <pre>{children}</pre>
    </div>
  );
}

const noSubscription = () => () => {};

function ReaderDiagram({ start, original, flow }: {
  start?: number;
  original: string;
  flow?: MermaidFlow;
}) {
  const context = useDiagramNotes();
  const drafts = context?.chartDrafts;
  const draft = useSyncExternalStore(
    drafts?.subscribe ?? noSubscription,
    () => start === undefined ? undefined : drafts?.get(start),
    () => undefined,
  );
  const change = drafts && start !== undefined
    ? (next: string | MermaidFlow) => drafts.set(start, { original, next })
    : undefined;
  if (!flow) {
    return <MermaidSourceBlock
      source={typeof draft?.next === "string" ? draft.next : original.replace(/\n$/, "")}
      onChange={change}
    />;
  }
  const current = typeof draft?.next === "object" ? draft.next : flow;
  const canvas = <MermaidFlowCanvas flow={current} />;
  if (!change || !context) return canvas;
  return (
    <DiagramNotesProvider value={{
      ...context,
      onEditFlow: (previous, next) => {
        if (previous !== current) return;
        change({ ...next, diagramKey: flow.diagramKey ?? mermaidDiagramKey(flow.source) });
      },
    }}>
      {canvas}
    </DiagramNotesProvider>
  );
}

export const diagramMarkdownComponents: Components = {
  pre({ node, children, ...props }) {
    const editorCode = node && codeBlockFromPre(node, MERMAID_FLOW_LANGUAGE);
    if (editorCode !== undefined) {
      const result = parseMermaidFlowDocument(editorCode);
      return (
        <div data-document-diagram="true">
          {result.state ? (
            <ReaderDiagram start={node?.position?.start.offset} original={editorCode} flow={result.state} />
          ) : (
            <MarkupError
              message={`${result.error} Correct the diagram in Markdown mode.`}
            >
              {children}
            </MarkupError>
          )}
        </div>
      );
    }
    const rawMermaid = node && codeBlockFromPre(node, RAW_MERMAID_LANGUAGE);
    if (rawMermaid !== undefined) {
      if (isNativeMermaid(rawMermaid))
        return <ReaderDiagram start={node?.position?.start.offset} original={rawMermaid} />;
      const result = sourceToMermaidFlow(rawMermaid);
      return (
        <div data-document-diagram="true">
          {result.state ? (
            <ReaderDiagram start={node?.position?.start.offset} original={rawMermaid} flow={result.state} />
          ) : (
            <MarkupError
              message={`${result.error} Correct the diagram in Markdown mode.`}
            >
              {children}
            </MarkupError>
          )}
        </div>
      );
    }
    return <pre {...props}>{children}</pre>;
  },
};
