import type { Root, RootContent } from "mdast";
import { unified } from "unified";
import remarkParse from "remark-parse";
import { readLayout,writeLayout,type Offset } from "./mermaid-layout";
import { MAX_DIAGRAMS } from "./diagrams";
import {
  MERMAID_FLOW_LANGUAGE,
  RAW_MERMAID_LANGUAGE,
  isNativeMermaid,
  MAX_MERMAID_SOURCE,
  mermaidDiagramKey,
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

// Resolve indexed blocks through the Markdown AST; never replace matching text
// in another chart or prose. Reject mismatched keys before any write.
export function applyDiagramMoves(markdown:string,moves:(Offset & {index:number;diagramKey:string;id:string})[]){
 const tree=parser.parse(markdown) as Root;
 const blocks:Extract<RootContent,{type:'code'}>[]=[];
 function visit(node:Root|RootContent){
  if(node.type==='code'&&(node.lang===MERMAID_FLOW_LANGUAGE||node.lang===RAW_MERMAID_LANGUAGE))blocks.push(node);
  if('children' in node)for(const child of node.children)visit(child);
 }
 visit(tree);
 for(const index of [...new Set(moves.map(m=>m.index))].sort((a,b)=>b-a)){
  const block=blocks[index];const start=block?.position?.start.offset;const end=block?.position?.end.offset;
  if(!block||start===undefined||end===undefined)throw new Error('Unknown diagram index.');
  const batch=moves.filter(m=>m.index===index);
  if(new Set(batch.map(m=>m.id)).size!==batch.length)throw new Error('Duplicate diagram move.');
  const raw=block.lang===RAW_MERMAID_LANGUAGE;
  let key:string, code:string,language:string;
  if(raw&&isNativeMermaid(block.value)){
   const layout=readLayout(block.value);if(layout.error)throw new Error(layout.error);
   key=layout.key;code=writeLayout(layout,batch);language=RAW_MERMAID_LANGUAGE;
  }else{
   const parsed=raw?sourceToMermaidFlow(block.value):parseMermaidFlowDocument(block.value);
   if(!parsed.state)throw new Error(parsed.error);
   const state=parsed.state;key=mermaidDiagramKey(state.source);
   for(const move of batch){
    const node=state.nodes.find(n=>n.id===move.id);
    if(!node||node.data.locked)throw new Error('Unknown or locked diagram node.');
    node.position={x:move.x,y:move.y};
   }
   code=JSON.stringify(state);language=MERMAID_FLOW_LANGUAGE;
  }
  if(batch.some(m=>m.diagramKey!==key))throw new Error('Diagram changed. Reload before moving items.');
  const original=markdown.slice(start,end);
  const firstBreak=original.indexOf('\n');const lastBreak=original.lastIndexOf('\n');
  const closing=original.slice(lastBreak+1);
  const indent=closing.match(/^([\s>]*)(?:`{3,}|~{3,})\s*$/)?.[1];
  if(indent===undefined||firstBreak===lastBreak)throw new Error('Close the Mermaid fence before moving items.');
  const newline=original.includes('\r\n')?'\r\n':'\n';
  const opening=original.slice(0,firstBreak).trimEnd().replace(block.lang!,language);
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
