"use client";

import dynamic from "next/dynamic";
import type { Components } from "react-markdown";
import { diagramCodeFromPre, parseDiagram } from "@/lib/documents/diagrams";

const DiagramCanvas = dynamic(() => import("./diagram-canvas"), {
  ssr: false,
  loading: () => <div className="h-[360px] rounded-lg border border-border" aria-label="Loading diagram" />,
});

export const diagramMarkdownComponents: Components = {
  pre({ node, children, ...props }) {
    const code = node && diagramCodeFromPre(node);
    if (code === undefined) return <pre {...props}>{children}</pre>;
    const result = parseDiagram(code);
    return <div data-document-diagram="true">
      {result.diagram ? <DiagramCanvas diagram={result.diagram} /> : <div className="rounded-lg border border-border p-3">
        <p role="alert" className="text-sm text-destructive">{result.error} Correct the diagram in Markdown mode.</p>
        <pre {...props}>{children}</pre>
      </div>}
    </div>;
  },
};
