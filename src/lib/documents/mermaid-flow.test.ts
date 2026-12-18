import { describe, expect, it } from "vitest";
import {
  MERMAID_FLOW_LANGUAGE, alignMermaidNodes, distributeMermaidNodes, mermaidFlowError,
  parseMermaidFlow, parseMermaidFlowDocument, sourceToMermaidFlow,
} from "./mermaid-flow";
import { documentMarkupError } from "./markdown";

const sample = `flowchart TD
  A[Start] --> B{Ready?}
  B -->|Yes| C[Launch]
  B -->|No| D(Revise)
  C -.-> E([Done])
  E ==> A
  style A fill:#dcfce7`;

describe("Mermaid flowchart conversion", () => {
  it("parses common nodes, shapes, chained edges, labels and edge styles into positioned React Flow data", () => {
    const parsed = parseMermaidFlow(sample);
    if ("error" in parsed) throw new Error(parsed.error);
    expect(parsed.direction).toBe("TB");
    expect(parsed.nodes.map(node => [node.id, node.data.kind, node.data.label])).toEqual([
      ["A", "process", "Start"], ["B", "decision", "Ready?"], ["C", "process", "Launch"],
      ["D", "process", "Revise"], ["E", "start", "Done"],
    ]);
    expect(parsed.nodes.find(node => node.id === "A")?.data.color).toBe("green");
    expect(parsed.edges.map(edge => [edge.source, edge.target, edge.label ?? "", edge.style, edge.arrow])).toEqual([
      ["A", "B", "", "solid", "end"], ["B", "C", "Yes", "solid", "end"], ["B", "D", "No", "solid", "end"],
      ["C", "E", "", "dashed", "end"], ["E", "A", "", "solid", "end"],
    ]);
    expect(new Set(parsed.nodes.map(node => `${node.position.x},${node.position.y}`)).size).toBe(parsed.nodes.length);
  });

  it("supports graph LR direction, multiple targets and multiline labels", () => {
    const parsed = parseMermaidFlow("graph LR\n  A[\"One<br/>two\"] --> B[First] & C[Second]\n  B --> C");
    if ("error" in parsed) throw new Error(parsed.error);
    expect(parsed.direction).toBe("LR");
    expect(parsed.nodes.find(node => node.id === "A")?.data.label).toBe("One\ntwo");
    expect(parsed.edges.map(edge => `${edge.source}->${edge.target}`)).toEqual(["A->B", "A->C", "B->C"]);
    expect(parsed.nodes.find(node => node.id === "B")!.position.x).toBeGreaterThan(parsed.nodes.find(node => node.id === "A")!.position.x);
  });

  it("rejects non-flowchart or malformed source clearly", () => {
    expect(parseMermaidFlow("sequenceDiagram\nA->>B: Hi")).toMatchObject({ error: expect.stringContaining("flowchart header") });
    expect(parseMermaidFlow("flowchart TD\nA -->")).toMatchObject({ error: expect.stringContaining("Unsupported") });
  });

  it("preserves positions and locks when source text is edited", () => {
    const first = sourceToMermaidFlow(sample);
    if (!first.state) throw new Error(first.error);
    first.state.nodes[0]!.data.locked = true;
    first.state.nodes[0]!.position = { x: 321, y: 123 };
    const next = sourceToMermaidFlow(sample.replace("Launch", "Ship"), first.state);
    if (!next.state) throw new Error(next.error);
    expect(next.state.nodes[0]!.position).toEqual({ x: 321, y: 123 });
    expect(next.state.nodes[0]!.data.locked).toBe(true);
    expect(next.state.nodes.find(node => node.id === "C")?.data.label).toBe("Ship");
  });

  it("validates stored document state and Markdown blocks", () => {
    const built = sourceToMermaidFlow(sample);
    if (!built.state) throw new Error(built.error);
    const code = JSON.stringify(built.state);
    expect(parseMermaidFlowDocument(code).state).toEqual(built.state);
    expect(mermaidFlowError(code)).toBeNull();
    expect(mermaidFlowError('{"version":1,"source":"", "nodes":[{"id":"a","position":{"x":0,"y":0},"data":{"label":"x","kind":"bogus"}}],"edges":[]}')).toContain("kind");
    const block = `\`\`\`${MERMAID_FLOW_LANGUAGE}\n${code}\n\`\`\``;
    expect(documentMarkupError(`Before\n\n${block}\n\nAfter`)).toBeNull();
    expect(documentMarkupError(`\`\`\`${MERMAID_FLOW_LANGUAGE}\n{"version":1,"nodes":[],"edges":[]}\n\`\`\``)).toContain("source");
  });

  it("aligns and distributes selected nodes without touching unselected nodes", () => {
    const parsed = parseMermaidFlow("flowchart TD\n A --> B\n B --> C");
    if ("error" in parsed) throw new Error(parsed.error);
    const nodes = parsed.nodes.map((node, index) => ({
      ...node, position: { x: [0, 100, 300][index]!, y: [0, 40, 160][index]! },
    }));
    const aligned = alignMermaidNodes(nodes, ["A", "B", "C"], "left");
    expect(aligned.map(node => node.position.x)).toEqual([0, 0, 0]);
    expect(aligned.map(node => node.position.y)).toEqual([0, 40, 160]);
    const untouched = alignMermaidNodes(nodes, ["A", "B"], "left");
    expect(untouched[2]!.position.x).toBe(300);
    const distributed = distributeMermaidNodes(nodes, ["A", "B", "C"], "horizontal");
    expect(distributed.map(node => node.position.x)).toEqual([0, 150, 300]);
  });
});
