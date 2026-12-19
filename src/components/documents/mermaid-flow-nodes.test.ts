import { describe, expect, it } from "vitest";
import { sourceToMermaidFlow } from "@/lib/documents/mermaid-flow";
import { mermaidFlowToReactFlow } from "./mermaid-flow-nodes";

describe("mermaidFlowToReactFlow", () => {
  it("inlines edge paint so exported SVG paths keep their stroke", () => {
    const parsed = sourceToMermaidFlow("flowchart LR\n  A[Start] --> B[Done]\n  style A fill:#dcfce7");
    if (!parsed.state) throw new Error(parsed.error);
    const edge = mermaidFlowToReactFlow(parsed.state).edges[0]!;
    expect(edge.style).toMatchObject({ stroke: "#64748b", strokeWidth: 2, fill: "none" });
    expect(edge.labelStyle).toEqual({ fill: "#0f172a", fontSize: "11px", fontWeight: 700 });
    expect(edge.markerEnd).toBeDefined();
  });


  it("renders subgraphs as background group nodes and connects group edges through their handles", () => {
    const parsed = sourceToMermaidFlow(`flowchart TD
  subgraph KEY["Key"]
    K1["Used"] --- K2["Backup"]
  end
  subgraph P1["01 · Setup"]
    direction LR
    A1["Brief"] --> A2["Check"]
  end
  KEY --- P1`);
    if (!parsed.state) throw new Error(parsed.error);
    const view = mermaidFlowToReactFlow(parsed.state);
    const groups = view.nodes.filter(node => node.type === "diagramGroup");
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ id: "KEY", zIndex: -1, selectable: false, style: { width: expect.any(Number), height: expect.any(Number) } });
    expect(view.nodes.filter(node => node.type === "diagram")).toHaveLength(4);
    const groupEdge = view.edges.find(edge => edge.source === "KEY" && edge.target === "P1");
    expect(groupEdge).toMatchObject({ sourceHandle: "bottom", targetHandle: "top" });
    const nodeEdge = view.edges.find(edge => edge.source === "A1" && edge.target === "A2");
    expect(nodeEdge).toMatchObject({ type: "default", sourceHandle: "right", targetHandle: "left" });
  });

  it("uses explicit edge colors and dashed paths", () => {
    const parsed = sourceToMermaidFlow("flowchart LR\n  A --> B");
    if (!parsed.state) throw new Error(parsed.error);
    parsed.state.edges[0] = { ...parsed.state.edges[0]!, color: "blue", style: "dashed", stroke: "#123456" };
    const edge = mermaidFlowToReactFlow(parsed.state).edges[0]!;
    expect(edge.style).toMatchObject({ stroke: "#123456", strokeDasharray: "8 5" });
    expect(edge).toMatchObject({ type: "default", sourceHandle: "right", targetHandle: "left" });
  });
});
