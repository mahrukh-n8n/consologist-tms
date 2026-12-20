import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import type { Nodes } from "mdast";
import { MERMAID_FLOW_LANGUAGE, RAW_MERMAID_LANGUAGE, isNativeMermaid, type MermaidFlow } from "@/lib/documents/mermaid-flow";
import { readLayout } from "@/lib/documents/mermaid-layout";

export type DiagramDraft = { original: string; next: MermaidFlow | string };

// Only the changed chart and the clean/dirty indicator need to subscribe.
export function createDiagramDrafts() {
  const changes = new Map<number, DiagramDraft>();
  const listeners = new Set<() => void>();
  function notify() { listeners.forEach((listener) => listener()); }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dirty: () => changes.size > 0,
    get: (start: number) => changes.get(start),
    set(start: number, draft: DiagramDraft) {
      changes.set(start, draft);
      notify();
    },
    clear() { changes.clear(); notify(); },
    apply: (markdown: string) => applyDrafts(markdown, changes),
  };
}

const parser = unified().use(remarkParse).use(remarkGfm);

function blocks(markdown: string) {
  const result = new Map<number, Extract<Nodes, {type: "code"}>>();
  function visit(node: Nodes) {
    if (node.type === "code" && node.position?.start.offset !== undefined &&
        (node.lang === RAW_MERMAID_LANGUAGE || node.lang === MERMAID_FLOW_LANGUAGE)) {
      result.set(node.position.start.offset, node);
    }
    if ("children" in node) node.children.forEach(visit);
  }
  visit(parser.parse(markdown));
  return result;
}

// HAST adds one newline to nonempty code. Match both the Markdown position
// and that exact original value; never search prose or guess by diagram key.
function applyDrafts(markdown: string, changes: Map<number, DiagramDraft>) {
  const source = blocks(markdown);
  const parts: string[] = [];
  let cursor = 0;
  const expected = new Map<number, string>();
  let shift = 0;
  for (const [start, {original, next}] of [...changes].sort(([a], [b]) => a - b)) {
    const node = source.get(start);
    const end = node?.position?.end.offset;
    if (!node || end === undefined || original !== (node.value ? node.value + "\n" : ""))
      throw new Error("Diagram changed. Reopen the document before editing.");
    const fence = markdown.slice(start, end);
    const opening = /^(`{3,}|~{3,})[^\r\n]*(\r?\n)/.exec(fence);
    const closing = fence.slice(fence.lastIndexOf("\n") + 1);
    const indent = /^([ >\t]*)(`{3,}|~{3,})[ \t]*$/.exec(closing);
    if (!opening || !indent || !indent[2]!.startsWith(opening[1]!))
      throw new Error("Close the diagram fence before saving.");
    const native = typeof next === "string";
    if (native && (!isNativeMermaid(next) || readLayout(next).error))
      throw new Error("Check the native Mermaid source and layout before saving.");
    const code = native ? next.replace(/\r\n/g, "\n") : JSON.stringify(next);
    const header = opening[0].replace(node.lang!, native ? RAW_MERMAID_LANGUAGE : MERMAID_FLOW_LANGUAGE);
    const body = code.split("\n").map(line => indent[1] + line + opening[2]).join("");
    const replacement = header + body + closing;
    parts.push(markdown.slice(cursor, start), replacement);
    expected.set(start + shift, code);
    shift += replacement.length - fence.length;
    cursor = end;
  }
  const result = parts.join("") + markdown.slice(cursor);
  // Reject embedded closing fences and ambiguous container indentation.
  const updated = blocks(result);
  for (const [offset, code] of expected) {
    if (updated.get(offset)?.value.replace(/\r\n/g, "\n") !== code)
      throw new Error("Diagram code would change the surrounding Markdown.");
  }
  return result;
}