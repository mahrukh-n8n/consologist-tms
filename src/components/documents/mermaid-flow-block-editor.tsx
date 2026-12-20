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
  isNativeMermaid,
  parseMermaidFlowDocument,
  sourceToMermaidFlow,
} from "@/lib/documents/mermaid-flow";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { mermaidTemplates } from "@/lib/documents/mermaid-templates";
import MermaidSourceBlock from "./mermaid-source-block";
import MermaidFlowCanvas from "./mermaid-flow-canvas";
import MermaidFlowEditor from "./mermaid-flow-editor";

const templates = Object.entries(mermaidTemplates).map(([label, source]) => ({
  label,
  value: label,
  source,
  searchText: source.split(/\s/, 1)[0],
}));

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
      if (isNativeMermaid(code)) return { native: true };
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
        onKeyDown={(event) => {
          // React Flow listens for selection modifiers on the window.
          if (event.key !== "Control" && event.key !== "Meta") event.stopPropagation();
        }}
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
        {result.native || (rawLanguage && !result.state) ? (
          <MermaidSourceBlock
            source={code}
            onChange={readOnly ? undefined : setCode}
          />
        ) : result.state ? (
          readOnly ? (
            <MermaidFlowCanvas flow={result.state} />
          ) : (
            <MermaidFlowEditor
              state={result.state}
              onChange={(next) => {
                if (
                  next.source !== result.state.source &&
                  isNativeMermaid(next.source)
                ) {
                  setLanguage(RAW_MERMAID_LANGUAGE);
                  setCode(next.source);
                  return;
                }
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
    <div className="flex items-center gap-1">
      <Workflow className="size-4" />
      <SearchableSelect
        compact
        noClear
        className="w-48"
        options={templates}
        value=""
        placeholder="Insert Mermaid"
        onChange={(value) => {
          const template = templates.find((option) => option.value === value);
          if (template)
            insertCodeBlock({
              language: RAW_MERMAID_LANGUAGE,
              code: template.source,
            });
        }}
      />
    </div>
  );
}
