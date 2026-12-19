"use client";

import { useMemo } from "react";
import { Trash2, Workflow } from "lucide-react";
import {
  insertCodeBlock$,
  readOnly$,
  useCellValue,
  usePublisher,
  useCodeBlockEditorContext,
  type CodeBlockEditorDescriptor,
} from "@mdxeditor/editor";
import { Button } from "@/components/ui/button";
import {
  MERMAID_FLOW_LANGUAGE,
  RAW_MERMAID_LANGUAGE,
  parseMermaidFlowDocument,
  sourceToMermaidFlow,
} from "@/lib/documents/mermaid-flow";
import MermaidFlowCanvas from "./mermaid-flow-canvas";
import MermaidFlowEditor from "./mermaid-flow-editor";

export const MERMAID_FLOW_SAMPLE = `flowchart TD
  A[Start] --> B{Ready?}
  B -->|Yes| C[Launch]
  B -->|No| D[Revise]
  D --> B`;

export const mermaidFlowEditorDescriptor: CodeBlockEditorDescriptor = {
  priority: 100,
  match: (language) =>
    language === MERMAID_FLOW_LANGUAGE || language === RAW_MERMAID_LANGUAGE,
  Editor: function MermaidFlowBlockEditor({ code }) {
    const { setCode, setLanguage, parentEditor, lexicalNode } =
      useCodeBlockEditorContext();
    const readOnly = useCellValue(readOnly$);
    const result = useMemo(() => {
      const stored = parseMermaidFlowDocument(code);
      if (stored.state) return { state: stored.state, convertToStored: false };
      const raw = sourceToMermaidFlow(code);
      if (raw.state) return { state: raw.state, convertToStored: true };
      return { error: stored.error ?? raw.error };
    }, [code]);
    const rawLanguage =
      typeof lexicalNode.getLanguage === "function" &&
      lexicalNode.getLanguage() === RAW_MERMAID_LANGUAGE;
    const convert = result.convertToStored || rawLanguage;
    return (
      <div
        contentEditable={false}
        onKeyDown={(event) => event.stopPropagation()}
      >
        {!readOnly && (
          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => parentEditor.update(() => lexicalNode.remove())}
            >
              <Trash2 /> Remove Mermaid diagram
            </Button>
          </div>
        )}
        {result.state ? (
          readOnly ? (
            <MermaidFlowCanvas flow={result.state} />
          ) : (
            <MermaidFlowEditor
              state={result.state}
              onChange={(next) => {
                if (convert) setLanguage(MERMAID_FLOW_LANGUAGE);
                setCode(JSON.stringify(next));
              }}
            />
          )
        ) : (
          <div className="rounded-lg border border-border p-3">
            <p role="alert" className="text-sm text-destructive">
              {result.error} Correct the diagram in Markdown mode.
            </p>
            <pre>{code}</pre>
          </div>
        )}
      </div>
    );
  },
};

export function InsertMermaidFlow() {
  const insertCodeBlock = usePublisher(insertCodeBlock$);
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      onClick={() => {
        insertCodeBlock({
          language: RAW_MERMAID_LANGUAGE,
          code: MERMAID_FLOW_SAMPLE,
        });
      }}
    >
      <Workflow /> Insert Mermaid
    </Button>
  );
}
