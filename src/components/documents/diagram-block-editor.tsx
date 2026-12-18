"use client";

import { useMemo } from "react";
import { Network, Trash2 } from "lucide-react";
import { insertCodeBlock$, readOnly$, useCellValue, usePublisher, useCodeBlockEditorContext, type CodeBlockEditorDescriptor } from "@mdxeditor/editor";
import { Button } from "@/components/ui/button";
import { DIAGRAM_LANGUAGE, parseDiagram } from "@/lib/documents/diagrams";
import DiagramCanvas from "./diagram-canvas";

export const diagramEditorDescriptor: CodeBlockEditorDescriptor = {
  priority: 100,
  match: language => language === DIAGRAM_LANGUAGE,
  Editor: function DiagramBlockEditor({ code }) {
    const { setCode, parentEditor, lexicalNode } = useCodeBlockEditorContext();
    const readOnly = useCellValue(readOnly$);
    const result = useMemo(() => parseDiagram(code), [code]);
    return (
      <div contentEditable={false} onKeyDown={event => event.stopPropagation()}>
        {!readOnly && <div className="flex justify-end">
          <Button type="button" size="sm" variant="ghost" onClick={() => parentEditor.update(() => lexicalNode.remove())}><Trash2 /> Remove diagram</Button>
        </div>}
        {result.diagram ? <DiagramCanvas diagram={result.diagram} onChange={readOnly ? undefined : diagram => setCode(JSON.stringify(diagram))} /> : (
          <div className="rounded-lg border border-border p-3">
            <p role="alert" className="text-sm text-destructive">{result.error} Correct the diagram in Markdown mode.</p>
            <pre>{code}</pre>
          </div>
        )}
      </div>
    );
  },
};

export function InsertDiagram() {
  const insertCodeBlock = usePublisher(insertCodeBlock$);
  return <Button type="button" size="sm" variant="ghost" onClick={() => insertCodeBlock({
    language: DIAGRAM_LANGUAGE,
    code: JSON.stringify({ version: 1, nodes: [{ id: "start", position: { x: 0, y: 0 }, data: { label: "Start", kind: "start" } }], edges: [] }),
  })}><Network /> Insert diagram</Button>;
}
