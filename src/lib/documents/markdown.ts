import type { Root, RootContent } from "mdast";
import { unified } from "unified";
import remarkParse from "remark-parse";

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
export function findDocumentMarkupIssues(markdown: string): DocumentMarkupIssue[] {
  const tree = parser.parse(markdown) as Root;
  const issues: DocumentMarkupIssue[] = [];

  function visit(node: Root | RootContent) {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (node.type === "html" && start !== undefined && end !== undefined) {
      issues.push({ kind: "html", start, end, raw: markdown.slice(start, end) });
      return;
    }
    if (node.type === "link" && start !== undefined && end !== undefined && markdown[start] === "<") {
      issues.push({ kind: "autolink", start, end, raw: markdown.slice(start, end), url: node.url });
      return;
    }
    if ("children" in node) for (const child of node.children) visit(child);
  }

  visit(tree);
  return issues.sort((a, b) => a.start - b.start);
}

export function documentMarkupError(markdown: string): string | null {
  const [first] = findDocumentMarkupIssues(markdown);
  if (!first) return null;
  const snippet = first.raw.length > 60 ? `${first.raw.slice(0, 57)}…` : first.raw;
  return `Document markdown cannot contain raw HTML or angle-bracket links (found ${snippet}). Use plain markdown such as [text](url); repair existing documents from the document viewer.`;
}

/**
 * Converts unsupported markup into plain markdown without dropping content:
 * raw HTML is escaped so it renders as text, and autolinks become inline links.
 */
export function repairDocumentMarkup(markdown: string): { markdown: string; repairs: number } {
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
