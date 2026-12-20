import type { Root, RootContent } from "mdast";
import { unified } from "unified";
import remarkParse from "remark-parse";
import { readLayout, writeLayout } from "./mermaid-layout";
import { MAX_DIAGRAMS, MAX_DIAGRAM_COORDINATE, MAX_DIAGRAM_NODES } from "./diagrams";
import type { DiagramEdit, DiagramMove } from "./schema";
import {
  independentNodeSource,
  type MermaidFlow,
  MERMAID_FLOW_LANGUAGE,
  RAW_MERMAID_LANGUAGE,
  isNativeMermaid,
  MAX_MERMAID_SOURCE,
  mermaidDiagramKey,
  mermaidFlowSchema,
  mermaidRenderSource,
  parseMermaidFlowDocument,
  sourceToMermaidFlow,
} from "./mermaid-flow";

const parser = unified().use(remarkParse);

export type DocumentMarkupIssue = {
  kind: "html" | "autolink";
  start: number;
  end: number;
  raw: string;
  url?: string;
};

/**
 * MDXEditor parses markdown with MDX extensions, which reject raw HTML tags,
 * HTML comments and angle-bracket autolinks instead of rendering the document.
 * Fenced and inline code are mdast code nodes, so they are not flagged.
 */
export function findDocumentMarkupIssues(
  markdown: string,
  tree: Root = parser.parse(markdown) as Root,
): DocumentMarkupIssue[] {
  const issues: DocumentMarkupIssue[] = [];

  function visit(node: Root | RootContent) {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (node.type === "html" && start !== undefined && end !== undefined) {
      issues.push({
        kind: "html",
        start,
        end,
        raw: markdown.slice(start, end),
      });
      return;
    }
    if (
      node.type === "link" &&
      start !== undefined &&
      end !== undefined &&
      markdown[start] === "<"
    ) {
      issues.push({
        kind: "autolink",
        start,
        end,
        raw: markdown.slice(start, end),
        url: node.url,
      });
      return;
    }
    if ("children" in node) for (const child of node.children) visit(child);
  }

  visit(tree);
  return issues.sort((a, b) => a.start - b.start);
}

export function documentMarkupError(markdown: string): string | null {
  const tree = parser.parse(markdown) as Root;
  const [first] = findDocumentMarkupIssues(markdown, tree);
  if (!first) return findDiagramError(tree);
  const snippet =
    first.raw.length > 60 ? `${first.raw.slice(0, 57)}…` : first.raw;
  return `Document markdown cannot contain raw HTML or angle-bracket links (found ${snippet}). Use plain markdown such as [text](url); repair existing documents from the document viewer.`;
}

/**
 * Converts unsupported markup into plain markdown without dropping content:
 * raw HTML is escaped so it renders as text, and autolinks become inline links.
 */
export function repairDocumentMarkup(markdown: string): {
  markdown: string;
  repairs: number;
} {
  const issues = findDocumentMarkupIssues(markdown);
  if (!issues.length) return { markdown, repairs: 0 };
  let repaired = "";
  let cursor = 0;
  for (const issue of issues) {
    repaired += markdown.slice(cursor, issue.start);
    if (issue.kind === "html") {
      repaired += issue.raw.replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    } else {
      const label = issue.raw.slice(1, -1);
      repaired += `[${label}](${issue.url ?? label})`;
    }
    cursor = issue.end;
  }
  repaired += markdown.slice(cursor);
  return { markdown: repaired, repairs: issues.length };
}

function changeFlow(state: MermaidFlow, moves: DiagramMove[], edits: DiagramEdit[]) {
  const nodes = new Map(state.nodes.map(node => [node.id, node]));
  const additions = edits.filter(edit => edit.op === "add");
  if (additions.length) {
    if (state.nodes.length + additions.length > MAX_DIAGRAM_NODES)
      throw new Error("Diagram node limit exceeded.");
    const lines = additions.map(({ id, label }) => {
      if (nodes.has(id) || state.groups?.some(group => group.id === id))
        throw new Error("Diagram ID already exists.");
      return independentNodeSource(id, label!);
    });
    const automatic = !moves.length && !!mermaidRenderSource(state, false);
    state.diagramKey ??= mermaidDiagramKey(state.source);
    state.source += "\n" + lines.join("\n");
    if (state.source.length > MAX_MERMAID_SOURCE)
      throw new Error("Diagram source size limit exceeded.");
    // Parse once for automatic placement. Never replace existing editor state
    // with the regenerated layout, even for nodes inside groups.
    const parsed = sourceToMermaidFlow(state.source);
    if (!parsed.state) throw new Error(parsed.error);
    const layout = new Map(parsed.state.nodes.map(node => [node.id, node]));
    // Adding an independent node can shift every generated coordinate. Keep
    // automatic charts native without replacing manually positioned nodes.
    if (automatic) {
      for (const node of state.nodes) {
        const next = layout.get(node.id);
        if (next) node.position = next.position;
      }
      state.groups = parsed.state.groups;
    }
    for (const { id } of additions) {
      const node = layout.get(id);
      if (!node) throw new Error("Could not add diagram node.");
      state.nodes.push(node);
      nodes.set(id, node);
    }
  }
  function editable(id: string) {
    const node = nodes.get(id);
    if (!node || node.data.locked) throw new Error("Unknown or locked diagram node.");
    return node;
  }
  for (const edit of edits) {
    const { data } = editable(edit.id);
    if (edit.label !== undefined) data.label = edit.label;
    if (edit.kind !== undefined) data.kind = edit.kind;
    if (edit.fill !== undefined) data.fill = edit.fill;
    if (edit.stroke !== undefined) data.stroke = edit.stroke;
    if (edit.textColor !== undefined) data.textColor = edit.textColor;
  }
  for (const { id, x, y } of moves) {
    const node = editable(id);
    const offset = {
      x: (node.offset?.x ?? 0) + (x - node.position.x),
      y: (node.offset?.y ?? 0) + (y - node.position.y),
    };
    if (Math.max(Math.abs(offset.x), Math.abs(offset.y)) > MAX_DIAGRAM_COORDINATE)
      throw new Error("Diagram offset exceeds coordinate limit.");
    node.offset = offset;
    node.position = { x, y };
  }
}

// Resolve indexed blocks through the Markdown AST; never replace matching text
// in another chart or prose. Reject mismatched keys before any write.
export function applyDiagramChanges(markdown: string, moves: DiagramMove[] = [], edits: DiagramEdit[] = []) {
 const tree=parser.parse(markdown) as Root;
 const blocks:Extract<RootContent,{type:'code'}>[]=[];
 function visit(node:Root|RootContent){
  if(node.type==='code'&&(node.lang===MERMAID_FLOW_LANGUAGE||node.lang===RAW_MERMAID_LANGUAGE))blocks.push(node);
  if('children' in node)for(const child of node.children)visit(child);
 }
 visit(tree);
 const indices = new Set([...moves, ...edits].map(change => change.index));
 for(const index of [...indices].sort((a,b)=>b-a)){
  const block=blocks[index];const start=block?.position?.start.offset;const end=block?.position?.end.offset;
  if(!block||start===undefined||end===undefined)throw new Error('Unknown diagram index.');
  const blockMoves = moves.filter(move => move.index === index);
  const blockEdits = edits.filter(edit => edit.index === index);
  const batch = [...blockMoves, ...blockEdits];
  if (new Set(batch.map(change => change.id)).size !== batch.length)
    throw new Error("Duplicate diagram target.");
  function checkKey(key: string) {
    if (batch.some(change => change.diagramKey !== key))
      throw new Error("Diagram changed. Reload before editing items.");
  }
  const raw=block.lang===RAW_MERMAID_LANGUAGE;
  let code: string, language: string;
  if(raw&&isNativeMermaid(block.value)){
   const layout=readLayout(block.value);if(layout.error)throw new Error(layout.error);
   checkKey(layout.key);
   if (blockEdits.length) throw new Error("Only flowchart nodes support edits.");
   code = writeLayout(layout, blockMoves);
   language = RAW_MERMAID_LANGUAGE;
  }else{
   // The display parser upgrades legacy edges and group layouts. A partial
   // write must instead validate and retain the stored representation.
   let state: MermaidFlow;
   if (raw) {
     const parsed = sourceToMermaidFlow(block.value);
     if (!parsed.state) throw new Error(parsed.error);
     state = parsed.state;
   } else {
     state = mermaidFlowSchema.parse(JSON.parse(block.value));
   }
   checkKey(state.diagramKey ?? mermaidDiagramKey(state.source));
   changeFlow(state, blockMoves, blockEdits);
   code=JSON.stringify(state);language=MERMAID_FLOW_LANGUAGE;
  }

  const original=markdown.slice(start,end);
  const firstBreak=original.indexOf('\n');const lastBreak=original.lastIndexOf('\n');
  const closing=original.slice(lastBreak+1);
  const indent=closing.match(/^([\s>]*)(?:`{3,}|~{3,})\s*$/)?.[1];
  if(indent===undefined||firstBreak===lastBreak)throw new Error('Close the Mermaid fence before moving items.');
  const newline=original.includes('\r\n')?'\r\n':'\n';
  const opening=original.slice(0,firstBreak).replace(/\r$/, "").replace(block.lang!,language);
  const body=code.split(/\r?\n/).map(line=>indent+line).join(newline);
  markdown=markdown.slice(0,start)+opening+newline+body+newline+closing+markdown.slice(end);
 }
 if(markdown.length>500000)throw new Error('Document size limit exceeded.');
 return markdown;
}

/** Validate the document's reserved diagram blocks using Markdown syntax. */
function findDiagramError(tree: Root): string | null {
  let count = 0;
  function visit(node: Root | RootContent): string | null {
    if (
      node.type === "code" &&
      (node.lang === MERMAID_FLOW_LANGUAGE ||
        node.lang === RAW_MERMAID_LANGUAGE)
    ) {
      count++;
      if (count > MAX_DIAGRAMS)
        return `Documents support up to ${MAX_DIAGRAMS} diagrams.`;
      if (node.lang === MERMAID_FLOW_LANGUAGE) {
        const result = parseMermaidFlowDocument(node.value);
        return result.error
          ? `Mermaid diagram ${count}: ${result.error} Correct the diagram in Markdown mode.`
          : null;
      }
      if (node.value.length > MAX_MERMAID_SOURCE)
        return `Mermaid diagram ${count}: source exceeds ${MAX_MERMAID_SOURCE} characters.`;
      if (isNativeMermaid(node.value)) {
        const {error} = readLayout(node.value);
        return error ? `Mermaid diagram ${count}: ${error}` : null;
      }
      const result = sourceToMermaidFlow(node.value);
      return result.error
        ? `Mermaid diagram ${count}: ${result.error} Correct the diagram in Markdown mode.`
        : null;
    }
    if ("children" in node)
      for (const child of node.children) {
        const error = visit(child);
        if (error) return error;
      }
    return null;
  }
  return visit(tree);
}
