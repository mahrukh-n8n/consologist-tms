"use client";

import {useMemo} from "react";
import {Textarea} from "@/components/ui/textarea";
import {notify} from "@/lib/notifications/client";
import {MAX_MERMAID_SOURCE} from "@/lib/documents/mermaid-flow";
import {readLayout,writeLayout,type Offset} from "@/lib/documents/mermaid-layout";
import MermaidFlowCanvas from "./mermaid-flow-canvas";

export default function MermaidSourceBlock({source,onChange}:{source:string;onChange?:(source:string)=>void}) {
  const layout=useMemo(()=>readLayout(source),[source]);
  // readLayout trims trailing whitespace for rendering. Keep the actual input
  // (including newlines while typing) separate from the layout comment.
  const metadata = source.match(/\r?\n[ \t]*%% tms-layout-v1 [^\r\n]*\s*$/)?.[0] ?? "";
  const code = source.slice(0, source.length - metadata.length);
  function move(id:string, offset:Offset){
    try { onChange?.(id ? writeLayout(layout,[{id,...offset}]):layout.source); }
    catch(error){notify.error("Layout not saved",error instanceof Error?error.message:"Try again.","mermaid-layout");}
  }
  return <div data-document-diagram="true">
    {layout.error ? <p role="alert">{layout.error}</p> : <MermaidFlowCanvas layout={layout} onMove={onChange?move:undefined}/>}
    {onChange && <details>
      <summary className="cursor-pointer py-2 text-sm font-medium">Code</summary>
      <Textarea aria-label="Mermaid source" className="min-h-40 font-mono text-sm" spellCheck={false} maxLength={MAX_MERMAID_SOURCE} value={code} onChange={(event)=>onChange(event.target.value + metadata)} />
      {layout.error && metadata && <button type="button" onClick={() => onChange(code)}>Reset layout</button>}
    </details>}
  </div>;
}
