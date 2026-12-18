import { describe, expect, it } from "vitest";
import { DIAGRAM_LANGUAGE, MAX_DIAGRAMS, MAX_DIAGRAM_NODES, layoutDiagram, parseDiagram } from "./diagrams";
import { documentMarkupError } from "./markdown";
import { documentText, locatePassage, makePassage } from "./passages";

const graph = {
  version: 1 as const,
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
    expect(documentMarkupError(block({ ...graph, nodes: Array.from({ length: MAX_DIAGRAM_NODES + 1 }, (_, i) => ({ ...graph.nodes[0]!, id: `n${i}` })), edges: [] }))).toBeTruthy();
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

  it("accepts node kinds/colors and edge styles while rejecting unknown style values", () => {
    const styled = {
      ...graph,
      title: "Review flow",
      background: "slate" as const,
      nodes: [
        { ...graph.nodes[0]!, data: { ...graph.nodes[0]!.data, label: "Start\nline two", kind: "start", color: "green", align: "left", fontSize: "lg" } },
        { ...graph.nodes[1]!, data: { ...graph.nodes[1]!.data, kind: "decision", color: "blue", align: "center", fontSize: "sm" } },
      ],
      edges: [{ ...graph.edges[0]!, type: "smoothstep", style: "dashed", arrow: "both", color: "purple", animated: true }],
    };
    expect(parseDiagram(JSON.stringify(styled)).diagram).toEqual(styled);
    expect(parseDiagram(JSON.stringify({ ...styled, nodes: [{ ...styled.nodes[0]!, data: { ...styled.nodes[0]!.data, kind: "custom" } }], edges: [] })).error).toContain("kind");
    expect(parseDiagram(JSON.stringify({ ...styled, background: "pattern" })).error).toContain("background");
    expect(parseDiagram(JSON.stringify({ ...styled, nodes: [styled.nodes[0]], edges: [{ ...styled.edges[0]!, type: "zigzag", target: "node" }] })).error).toBeTruthy();
  });

  it("arranges nodes into non-overlapping direction layers without dropping content", () => {
    const laidOut = layoutDiagram({
      ...graph,
      nodes: [
        { id: "a", position: { x: 500, y: 0 }, data: { label: "A" } },
        { id: "b", position: { x: 0, y: 400 }, data: { label: "B" } },
        { id: "c", position: { x: 50, y: 50 }, data: { label: "C" } },
      ],
      edges: [{ id: "e1", source: "a", target: "b" }, { id: "e2", source: "a", target: "c" }],
    });
    const positions = Object.fromEntries(laidOut.nodes.map(node => [node.id, node.position]));
    expect(positions.a).toEqual({ x: 0, y: 0 });
    expect(positions.b?.y).toBeGreaterThan(positions.a!.y);
    expect(positions.c?.y).toBe(positions.b!.y);
    expect(positions.b?.x).not.toBe(positions.c?.x);
    expect(laidOut.nodes.map(node => node.id)).toEqual(["a", "b", "c"]);
    expect(laidOut.edges).toEqual([{ id: "e1", source: "a", target: "b" }, { id: "e2", source: "a", target: "c" }]);
  });
});
