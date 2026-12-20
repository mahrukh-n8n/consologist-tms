import { describe, expect, it } from "vitest";
import { documentDiagrams } from "./passages";
import { mermaidDiagramKey, mermaidRenderSource, parseMermaidFlowDocument } from "./mermaid-flow";
import {
  applyDiagramChanges,
  documentMarkupError,
  findDocumentMarkupIssues,
  repairDocumentMarkup,
} from "./markdown";

describe("document markdown markup checks", () => {
  it("accumulates explicit moves and reads back absolute coordinates", () => {
    const source = "flowchart TD\nA --> B";
    const target = { index: 0, diagramKey: mermaidDiagramKey(source), id: "A" };
    const raw = "```mermaid\n" + source + "\n```";
    const { x, y } = documentDiagrams(raw)[0]!.nodes[0]!.position!;
    const first = applyDiagramChanges(raw, [{ ...target, x: x + 10, y }]);
    const next = applyDiagramChanges(first, [{ ...target, x: x - 5, y: y + 2 }]);
    const chart = documentDiagrams(next)[0]!;
    expect(chart.key).toBe(target.diagramKey);
    expect(chart.nodes[0]).toMatchObject({ position: { x: x - 5, y: y + 2 }, offset: { x: -5, y: 2 } });
    expect(chart.nodes[1]!.offset).toBeUndefined();
  });
  it.each([100, 1499])("keeps native routing after adding to %i independent nodes", count => {
    const source = "flowchart TD\n" + Array.from({length: count}, (_, i) => `N${i}[Task ${i}]`).join("\n");
    const diagramKey = mermaidDiagramKey(source);
    const result = applyDiagramChanges("```mermaid\n" + source + "\n```", [], [
      { index: 0, diagramKey, id: "Next", op: "add", label: "Extra" },
    ]);
    expect(documentMarkupError(result)).toBeNull();
    const flow = parseMermaidFlowDocument(result.split("\n")[1]!).state!;
    expect(flow.nodes).toHaveLength(count + 1);
    expect(flow.diagramKey).toBe(diagramKey);
    expect(mermaidRenderSource(flow, false)).toBe(flow.source);
  });

  it("flags raw HTML, comments and angle-bracket autolinks outside code", () => {
    const issues = findDocumentMarkupIssues(
      [
        "# Notes",
        "",
        "Use <br> and <filename> here.",
        "Visit <https://example.com> and email <a@b.com>.",
        "<!-- hidden -->",
        "",
        "Inline `<div>` and fenced:",
        "",
        "```html",
        "<div>example</div>",
        "```",
        "",
        "[normal](https://example.com)",
      ].join("\n"),
    );
    expect(issues.map((issue) => issue.kind)).toEqual([
      "html",
      "html",
      "autolink",
      "autolink",
      "html",
    ]);
    expect(
      documentMarkupError("Plain **markdown** [link](https://example.com)"),
    ).toBeNull();
  });

  it("escapes HTML and converts autolinks without touching code", () => {
    const repaired = repairDocumentMarkup(
      "Before <br> <https://example.com>\n\n```\n<div>\n```\nAfter",
    );
    expect(repaired.repairs).toBe(2);
    expect(repaired.markdown).toBe(
      "Before &lt;br&gt; [https://example.com](https://example.com)\n\n```\n<div>\n```\nAfter",
    );
    expect(findDocumentMarkupIssues(repaired.markdown)).toHaveLength(0);
  });

  it("leaves clean markdown unchanged", () => {
    const markdown = "# Title\n\n- item\n\n`<span>`\n";
    expect(repairDocumentMarkup(markdown)).toEqual({ markdown, repairs: 0 });
  });
});
