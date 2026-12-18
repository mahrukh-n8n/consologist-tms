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

  it("uses explicit edge colors and dashed paths", () => {
    const parsed = sourceToMermaidFlow("flowchart LR\n  A --> B");
    if (!parsed.state) throw new Error(parsed.error);
    parsed.state.edges[0] = { ...parsed.state.edges[0]!, color: "blue", style: "dashed", stroke: "#123456" };
    const edge = mermaidFlowToReactFlow(parsed.state).edges[0]!;
    expect(edge.style).toMatchObject({ stroke: "#123456", strokeDasharray: "8 5" });
  });
});
