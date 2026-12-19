"use client";

import dynamic from "next/dynamic";
import type { Components } from "react-markdown";
import {
  MERMAID_FLOW_LANGUAGE,
  RAW_MERMAID_LANGUAGE,
  isNativeMermaid,
  codeBlockFromPre,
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

export const diagramMarkdownComponents: Components = {
  pre({ node, children, ...props }) {
    const editorCode = node && codeBlockFromPre(node, MERMAID_FLOW_LANGUAGE);
    if (editorCode !== undefined) {
      const result = parseMermaidFlowDocument(editorCode);
      return (
        <div data-document-diagram="true">
          {result.state ? (
            <MermaidFlowCanvas flow={result.state} />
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
        return <MermaidSourceBlock source={rawMermaid} />;
      const result = sourceToMermaidFlow(rawMermaid);
      return (
        <div data-document-diagram="true">
          {result.state ? (
            <MermaidFlowCanvas flow={result.state} />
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
