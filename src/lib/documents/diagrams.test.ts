import { describe, expect, it } from "vitest";
import { DIAGRAM_LANGUAGE, MAX_DIAGRAMS, MAX_DIAGRAM_NODES, parseDiagram } from "./diagrams";
import { documentMarkupError } from "./markdown";
import { documentText, locatePassage, makePassage } from "./passages";

const graph = {
  version: 1,
  nodes: [{ id: "a", position: { x: 0, y: 0 }, data: { label: "Start <here>" } }, { id: "b", position: { x: 50, y: 100 }, data: { label: "Review" } }],
  edges: [{ id: "e", source: "a", target: "b", label: "Next" }],
};
const block = (value: unknown) => `\`\`\`${DIAGRAM_LANGUAGE}\n${JSON.stringify(value)}\n\`\`\``;

describe("document diagrams", () => {
  it("preserves a versioned flow as plain Markdown without treating labels as HTML", () => {
    const markdown = `Before\n\n${block(graph)}\n\nAfter`;
    expect(documentMarkupError(markdown)).toBeNull();
    expect(parseDiagram(JSON.stringify(graph)).diagram).toEqual(graph);
    expect(documentMarkupError(`\`\`\`json\n${JSON.stringify({ invalid: true })}\n\`\`\``)).toBeNull();
  });

  it("rejects malformed data, unsupported versions, duplicate IDs, missing endpoints and excessive graphs", () => {
    expect(parseDiagram("not JSON").error).toContain("JSON");
    expect(documentMarkupError(block({ ...graph, version: 2 }))).toContain("version");
    expect(documentMarkupError(block({ ...graph, nodes: [graph.nodes[0], graph.nodes[0]] }))).toContain("unique");
    expect(documentMarkupError(block({ ...graph, edges: [graph.edges[0], graph.edges[0]] }))).toContain("unique");
    expect(documentMarkupError(block({ ...graph, nodes: [graph.nodes[0]] }))).toContain("endpoints");
    expect(documentMarkupError(block({ ...graph, nodes: Array.from({ length: MAX_DIAGRAM_NODES + 1 }, (_, i) => ({ ...graph.nodes[0], id: `n${i}` })), edges: [] }))).toBeTruthy();
    expect(documentMarkupError(Array(MAX_DIAGRAMS + 1).fill(block(graph)).join("\n\n"))).toContain(`up to ${MAX_DIAGRAMS}`);
    expect(documentMarkupError(`> ${block({ ...graph, version: 2 }).replaceAll("\n", "\n> ")}`)).toContain("version");
  });

  it("excludes diagram labels and JSON from passage offsets, preserving nearby notes after diagram edits", () => {
    const before = documentText(`Before\n\n${block(graph)}\n\nAfter`);
    expect(before).toBe("Before\n\nAfter");
    const anchor = makePassage(before, 8, 13, 1);
    const after = documentText(`Before\n\n${block({ ...graph, nodes: [], edges: [] })}\n\nAfter`);
    expect(locatePassage(after, anchor, 2)).toBe(8);
  });
});
