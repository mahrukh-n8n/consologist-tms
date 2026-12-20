import { readLayout, type Offset } from "./mermaid-layout";
import type { Element, Root, Text } from "hast";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import type { DiagramAnchor, Passage } from "./schema";
import {
  MERMAID_FLOW_LANGUAGE,
  RAW_MERMAID_LANGUAGE,
  isNativeMermaid,
  codeBlockFromPre,
  mermaidDiagramKey,
  parseMermaidFlowDocument,
  sourceToMermaidFlow,
} from "./mermaid-flow";

const parser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: true });
type Leaf = { parent: Root | Element; node: Text; start: number };

// Match the reader's textContent, including Markdown's inter-block newlines.
// JSX omits structural whitespace inside tables and renders raw HTML as literal text.
export function indexPassages(tree: Root) {
  const leaves: Leaf[] = [];
  let length = 0;
  function visit(parent: Root | Element) {
    const table =
      parent.type === "element" &&
      ["table", "thead", "tbody", "tfoot", "tr"].includes(parent.tagName);
    for (const [i, child] of parent.children.entries()) {
      if (child.type === "element") {
        if (
          codeBlockFromPre(child, MERMAID_FLOW_LANGUAGE) === undefined &&
          codeBlockFromPre(child, RAW_MERMAID_LANGUAGE) === undefined
        )
          visit(child);
      } else if (child.type === "text" || child.type === "raw") {
        if (table && !child.value.trim()) continue;
        const node: Text =
          child.type === "text" ? child : { type: "text", value: child.value };
        parent.children[i] = node;
        leaves.push({ parent, node, start: length });
        length += node.value.length;
      }
    }
  }
  visit(tree);
  return { leaves, text: leaves.map((leaf) => leaf.node.value).join("") };
}

export function documentText(markdown: string) {
  return indexPassages(parser.runSync(parser.parse(markdown))).text;
}

export function makePassage(
  text: string,
  start: number,
  end: number,
  version: number,
): Passage {
  return {
    version,
    start,
    quote: text.slice(start, end),
    prefix: text.slice(Math.max(0, start - 48), start),
    suffix: text.slice(end, end + 48),
  };
}

export function makeDiagramPassage(
  anchor: DiagramAnchor,
  version: number,
): Passage {
  return {
    start: 0,
    quote: anchor.label.slice(0, 8000),
    prefix: "",
    suffix: "",
    version,
    diagram: anchor,
  };
}

export type DocumentDiagram = {
  key: string;
  source: string;
  nodes: { id: string; label: string; kind: string;offset?:Offset;position?:Offset }[];
  groups: { id: string; label: string }[];
  edges: { id: string; source: string; target: string; label?: string }[];
};

export function documentDiagrams(markdown: string): DocumentDiagram[] {
  const tree = parser.runSync(parser.parse(markdown));
  const diagrams: DocumentDiagram[] = [];
  function addDiagram(state: {
    diagramKey?: string;
    source: string;
    nodes: { id: string; position:Offset; offset?: Offset; data: { label: string; kind: string } }[];
    groups?: { id: string; label: string }[];
    edges: { id: string; source: string; target: string; label?: string }[];
  }) {
    diagrams.push({
      key: state.diagramKey ?? mermaidDiagramKey(state.source),
      source: state.source,
      nodes: state.nodes.map((node) => ({
        id: node.id,
        label: node.data.label,
        position: node.position,
        ...(node.offset ? { offset: node.offset } : {}),
        kind: node.data.kind,
      })),
      groups: (state.groups ?? []).map((group) => ({
        id: group.id,
        label: group.label,
      })),
      edges: state.edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        ...(edge.label ? { label: edge.label } : {}),
      })),
    });
  }
  function visit(node: Root | Element) {
    for (const child of node.children) {
      if (child.type !== "element") continue;
      const stored = codeBlockFromPre(child, MERMAID_FLOW_LANGUAGE);
      if (stored !== undefined) {
        const parsed = parseMermaidFlowDocument(stored);
        if (parsed.state) addDiagram(parsed.state);
        continue;
      }
      const raw = codeBlockFromPre(child, RAW_MERMAID_LANGUAGE);
      if (raw !== undefined) {
        if (isNativeMermaid(raw)) {
          const {key,source,nodes,error}=readLayout(raw);
          if (!error) diagrams.push({key,source,nodes,groups:[],edges:[]});
          continue;
        }
        const parsed = sourceToMermaidFlow(raw);
        if (parsed.state) addDiagram(parsed.state);
        continue;
      }
      visit(child);
    }
  }
  visit(tree);
  return diagrams;
}

export function locatePassage(
  text: string,
  passage: Passage,
  version: number,
): number | null {
  const { quote, start, prefix, suffix } = passage;
  if (passage.diagram || !quote) return null;
  if (version === passage.version)
    return text.startsWith(quote, start) ? start : null;
  // After revisions use context to distinguish repeated phrases. A tie stays unlinked.
  let best = -1;
  let found: number | null = null;
  for (let i = text.indexOf(quote); i >= 0; i = text.indexOf(quote, i + 1)) {
    let before = 0,
      after = 0;
    while (
      before < prefix.length &&
      text[i - 1 - before] === prefix[prefix.length - 1 - before]
    )
      before++;
    while (
      after < suffix.length &&
      text[i + quote.length + after] === suffix[after]
    )
      after++;
    const score = before + after;
    if (score > best) {
      best = score;
      found = i;
    } else if (score === best) found = null;
  }
  return found;
}

export type NoteRange = { id: number; start: number; end: number };

// Split text leaves only. A single mark can open multiple overlapping notes.
// Active ids (the note the user is looking at) render pink instead of yellow.
export function highlightPassages(
  ranges: NoteRange[],
  activeIds: number[] = [],
  unreadByRoot: ReadonlyMap<number, number> = new Map(),
) {
  return (tree: Root) => {
    if (!ranges.length) return;
    const activeSet = new Set(activeIds);
    const { leaves } = indexPassages(tree);
    const events = ranges
      .flatMap(({ id, start, end }) => [
        { pos: start, id, add: true },
        { pos: end, id, add: false },
      ])
      .sort((a, b) => a.pos - b.pos);
    let next = 0;
    let previousIds = "";
    const active = new Set<number>();
    const replacements = new Map<Text, (Text | Element)[]>();
    const parents = new Set<Root | Element>();
    for (const { parent, node, start } of leaves) {
      const end = start + node.value.length;
      const pieces: (Text | Element)[] = [];
      let marked = false;
      for (let pos = start; pos < end;) {
        while (next < events.length && events[next]!.pos <= pos) {
          const event = events[next++]!;
          if (event.add) active.add(event.id);
          else active.delete(event.id);
        }
        const to = Math.min(events[next]?.pos ?? end, end);
        const part: Text = {
          type: "text",
          value: node.value.slice(pos - start, to - start),
        };
        if (active.size) {
          marked = true;
          const ids = [...active].join(" ");
          const count = active.size === 1 ? "1 note" : `${active.size} notes`;
          const first = previousIds !== ids;
          let unread = 0;
          for (const id of active) unread += unreadByRoot.get(id) ?? 0;
          const label = unread ? `${count}, ${unread} unread` : count;
          // CSS supplies the digits so text selection offsets stay unchanged.
          const children: Element["children"] = [];
          if (first && unread) {
            children.push({
              type: "element",
              tagName: "span",
              properties: { dataUnreadCount: unread, ariaHidden: "true" },
              children: [],
            });
          }
          children.push(part);
          const highlighted = [...active].some((id) => activeSet.has(id));
          pieces.push({
            type: "element",
            tagName: "mark",
            properties: {
              dataNoteIds: ids,
              title: label,
              ...(first && {
                role: "button",
                tabIndex: 0,
                ariaDescription: `Open ${label} on this passage`,
              }),
              ...(active.size > 1 && { dataOverlap: true }),
              ...(first && active.size > 1 && { dataNoteCount: active.size }),
              ...(highlighted && { dataNoteActive: "true" }),
            },
            children,
          });
          previousIds = ids;
        } else {
          pieces.push(part);
          previousIds = "";
        }
        pos = to;
      }
      if (marked) {
        replacements.set(node, pieces);
        parents.add(parent);
      }
    }
    for (const parent of parents) {
      parent.children = parent.children.flatMap<Root["children"][number]>(
        (child) =>
          child.type === "text"
            ? (replacements.get(child) ?? [child])
            : [child],
      ) as Element["children"];
    }
  };
}
