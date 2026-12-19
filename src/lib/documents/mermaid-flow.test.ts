import { describe, expect, it } from "vitest";
import {
  MERMAID_FLOW_LANGUAGE, alignMermaidNodes, distributeMermaidNodes, mermaidDirection, mermaidFlowError,
  parseMermaidFlow, parseMermaidFlowDocument, relayoutMermaidFlow, sourceToMermaidFlow, withMermaidDirection,
} from "./mermaid-flow";
import { documentMarkupError } from "./markdown";
import { documentText } from "./passages";

const sample = `flowchart TD
  A[Start] --> B{Ready?}
  B -->|Yes| C[Launch]
  B -->|No| D(Revise)
  C -.-> E([Done])
  E ==> A
  style A fill:#dcfce7`;

describe("Mermaid flowchart conversion", () => {
  it("uses orthogonal Mermaid arrows and upgrades legacy edge defaults", () => {
    const built = sourceToMermaidFlow("flowchart TD\n  A[Start] --> B[Done]");
    if (!built.state) throw new Error(built.error);
    expect(built.state.edges[0]?.type).toBe("step");
    const legacy = { ...built.state, edges: built.state.edges.map(edge => ({ ...edge, type: "smoothstep" as const })) };
    expect(parseMermaidFlowDocument(JSON.stringify(legacy)).state?.edges[0]?.type).toBe("step");
    const curved = { ...built.state, edges: built.state.edges.map(edge => ({ ...edge, type: "default" as const })) };
    expect(parseMermaidFlowDocument(JSON.stringify(curved)).state?.edges[0]?.type).toBe("step");
    const custom = { ...built.state, edges: [{ ...built.state.edges[0]!, type: "straight" as const }] };
    expect(parseMermaidFlowDocument(JSON.stringify(custom)).state?.edges[0]?.type).toBe("straight");
  });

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

  it("parses frontmatter, @{ shape } syntax, classDef and arbitrary hex style colors", () => {
    const source = `---
config:
  layout: dagre
---
flowchart LR
  n19["Communication System"] --> n21["chat messenger"]
  n21 --> n23["yahoo"] & n24["skype"]
  n36@{ shape: rect, label: "Sms/Call" }
  n23 --> n36
  style n19 fill:#E1BEE7,stroke:#8E24AA,color:#311B92
  style n21 fill:#FFCDD2
  classDef accent fill:#C8E6C9,stroke:#43A047,color:#1B5E20
  class n24 accent`;
    const parsed = parseMermaidFlow(source);
    if ("error" in parsed) throw new Error(parsed.error);
    expect(parsed.nodes.find(node => node.id === "n19")?.data).toMatchObject({
      fill: "#E1BEE7", stroke: "#8E24AA", textColor: "#311B92", kind: "process",
    });
    expect(parsed.nodes.find(node => node.id === "n21")?.data.fill).toBe("#FFCDD2");
    expect(parsed.nodes.find(node => node.id === "n36")).toMatchObject({ data: { label: "Sms/Call", kind: "process" } });
    expect(parsed.nodes.find(node => node.id === "n24")?.data).toMatchObject({ fill: "#C8E6C9", stroke: "#43A047", textColor: "#1B5E20" });
    expect(parsed.edges.map(edge => `${edge.source}->${edge.target}`)).toEqual(["n19->n21", "n21->n23", "n21->n24", "n23->n36"]);
  });

  it("supports graph LR direction, multiple targets and multiline labels", () => {
    const parsed = parseMermaidFlow("graph LR\n  A[\"One<br/>two\"] --> B[First] & C[Second]\n  B --> C");
    if ("error" in parsed) throw new Error(parsed.error);
    expect(parsed.direction).toBe("LR");
    expect(parsed.nodes.find(node => node.id === "A")?.data.label).toBe("One\ntwo");
    expect(parsed.edges.map(edge => `${edge.source}->${edge.target}`)).toEqual(["A->B", "A->C", "B->C"]);
    expect(parsed.nodes.find(node => node.id === "B")!.position.x).toBeGreaterThan(parsed.nodes.find(node => node.id === "A")!.position.x);
  });


  it("parses subgraphs as nested containers and lays out their LR contents", () => {
    const source = `flowchart TD
  subgraph KEY["Key"]
    direction LR
    K1["Used"] --- K2["Backup"]
  end
  subgraph P1["01 · Setup"]
    direction LR
    A1["TMS brief"] --> A2["Seller Central"] --> A3["Check"]
  end
  KEY --- P1
  style KEY fill:#E2E8F0,stroke:#94A3B8,color:#0F172A
  classDef used fill:#DCFCE7
  class K1 used`;
    const parsed = parseMermaidFlow(source);
    if ("error" in parsed) throw new Error(parsed.error);
    expect(parsed.groups.map(group => [group.id, group.label, group.direction, group.nodeIds])).toEqual([
      ["KEY", "Key", "LR", ["K1", "K2"]],
      ["P1", "01 · Setup", "LR", ["A1", "A2", "A3"]],
    ]);
    expect(parsed.groups[0]).toMatchObject({ fill: "#E2E8F0", stroke: "#94A3B8", textColor: "#0F172A" });
    expect(parsed.nodes.map(node => node.id)).toEqual(["K1", "K2", "A1", "A2", "A3"]);
    expect(parsed.nodes.find(node => node.id === "K1")?.data.color).toBe("green");
    expect(parsed.edges.find(edge => edge.source === "KEY" && edge.target === "P1")).toMatchObject({ arrow: "none" });
    expect(parsed.groups[0]!.position.y).toBeLessThan(parsed.groups[1]!.position.y);
    expect(parsed.groups[0]!.width).toBeGreaterThan(200);
    const positions = Object.fromEntries(parsed.nodes.map(node => [node.id, node.position]));
    expect(positions.A1!.x).toBeLessThan(positions.A2!.x);
    expect(positions.A2!.x).toBeLessThan(positions.A3!.x);
    expect(positions.A1!.y).toBe(positions.A2!.y);
    const state = sourceToMermaidFlow(source);
    if (!state.state) throw new Error(state.error);
    expect(state.state.groups).toHaveLength(2);
    expect(parseMermaidFlowDocument(JSON.stringify(state.state)).state).toEqual(state.state);
    const legacy = {
      ...state.state,
      groups: undefined,
      nodes: [
        ...state.state.nodes,
        { id: "KEY", position: { x: 0, y: 0 }, data: { label: "Key", kind: "process" as const } },
        { id: "P1", position: { x: 0, y: 0 }, data: { label: "01 · Setup", kind: "process" as const } },
      ],
    };
    const upgraded = parseMermaidFlowDocument(JSON.stringify(legacy)).state;
    expect(upgraded?.groups).toHaveLength(2);
    expect(upgraded?.nodes.some(node => node.id === "KEY" || node.id === "P1")).toBe(false);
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

  it("validates raw Mermaid blocks and excludes Mermaid code from passage text", () => {
    const rawBlock = "```mermaid\nflowchart TD\n  A[Start] --> B[Done]\n```";
    expect(documentMarkupError(`Before\n\n${rawBlock}\n\nAfter`)).toBeNull();
    expect(documentMarkupError("```mermaid\nsequenceDiagram\n  A->>B: Hi\n```")).toContain("Mermaid diagram 1");
    const built = sourceToMermaidFlow(sample);
    if (!built.state) throw new Error(built.error);
    const storedBlock = "```" + MERMAID_FLOW_LANGUAGE + "\n" + JSON.stringify(built.state) + "\n```";
    expect(documentText(`Before\n\n${rawBlock}\n\nAfter`)).toBe("Before\n\nAfter");
    expect(documentText(`Before\n\n${storedBlock}\n\nAfter`)).toBe("Before\n\nAfter");
  });

  it("switches diagram direction and re-lays out nodes", () => {
    const initial = sourceToMermaidFlow("flowchart TD\n A --> B\n A --> C");
    if (!initial.state) throw new Error(initial.error);
    expect(mermaidDirection(initial.state.source)).toBe("TB");
    const changed = relayoutMermaidFlow(initial.state, "LR");
    expect(changed.source).toContain("flowchart LR");
    expect(withMermaidDirection("graph TD\n A-->B", "RL")).toContain("graph RL");
    expect(mermaidDirection(changed.source)).toBe("LR");
    const positions = Object.fromEntries(changed.nodes.map(node => [node.id, node.position]));
    expect(positions.B!.x).toBeGreaterThan(positions.A!.x);
    expect(positions.C!.y).not.toBe(positions.B!.y);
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
