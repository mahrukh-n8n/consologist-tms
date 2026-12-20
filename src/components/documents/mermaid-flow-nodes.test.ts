import { describe, expect, it } from "vitest";
import { sourceToMermaidFlow } from "@/lib/documents/mermaid-flow";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Position } from "@xyflow/react";
import { surfaceEdges } from "./mermaid-flow-surface";
import { DiagramNotesProvider, useDiagramNotes, type DiagramNotesContextValue } from "./diagram-notes-context";
import { MermaidNoteBadges, mermaidEdgePlans, mermaidFlowToReactFlow } from "./mermaid-flow-nodes";

it("counts unread roots and nested replies separately and keeps totals after Mark all read", () => {
  function ObjectBadges() {
    const { notes } = useDiagramNotes()!;
    return createElement(MermaidNoteBadges, { noteCount: notes.length, unreadCount: notes[0]?.unreadCount });
  }
  function render(unreadNoteIds: number[]) {
    const value = {
      notes: [{ id: 1 }], unreadNoteIds,
      threadNotes: [{ id: 1, replyToId: null }, { id: 2, replyToId: 1 },
        { id: 3, replyToId: 2 }, { id: 4, replyToId: null }],
    } as DiagramNotesContextValue;
    const props = { value, children: createElement(ObjectBadges) };
    return renderToStaticMarkup(createElement(DiagramNotesProvider, props));
  }
  expect(render([1, 2, 3, 4])).toContain('aria-label="3 unread notes"');
  expect(render([3])).toContain('aria-label="1 unread note"');
  expect(render([])).not.toContain("unread");
  expect(render([])).toContain('aria-label="1 note"');
});

it("shows both counts on an unselected native route without changing its path", () => {
  const data = { path: "M0 0L100 0", midpoint: { x: 50, y: 0 }, noteCount: 2, unreadCount: 3 };
  const route = createElement(surfaceEdges.nativeRoute, {
    id: "ab", source: "a", target: "b", data,
    sourceX: 0, sourceY: 0, targetX: 100, targetY: 0,
    sourcePosition: Position.Right, targetPosition: Position.Left,
  });
  const html = renderToStaticMarkup(createElement("svg", null, route));
  expect(html).toContain('d="M0 0L100 0"');
  expect(html).toContain('</g><foreignObject');
  expect(html).toContain('aria-label="2 notes"');
  expect(html).toContain('aria-label="3 unread notes"');
});

describe("mermaidFlowToReactFlow", () => {
  it.each([['RL','left','right'],['BT','top','bottom'],['LR','right','left'],['TD','bottom','top']])(
    'keeps %s ports and labels on grouped decisions', (direction,sourceHandle,targetHandle) => {
      const result = sourceToMermaidFlow(`flowchart ${direction}\n subgraph G[Decisions]\n A{Available?} -->|Yes| B[Keep]\n end`);
      if (!result.state) throw new Error(result.error);
      expect(mermaidFlowToReactFlow(result.state).edges[0]).toMatchObject({sourceHandle,targetHandle,label:'Yes'});
    },
  );
  it("inlines edge paint so exported SVG paths keep their stroke", () => {
    const parsed = sourceToMermaidFlow(
      "flowchart LR\n  A[Start] --> B[Done]\n  style A fill:#dcfce7",
    );
    if (!parsed.state) throw new Error(parsed.error);
    const edge = mermaidFlowToReactFlow(parsed.state).edges[0]!;
    expect(edge.style).toMatchObject({
      stroke: "#64748b",
      strokeWidth: 1.5,
      fill: "none",
    });
    expect(edge.labelStyle).toEqual({
      fill: "#475569",
      fontSize: "16px",
      fontWeight: 500,
    });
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
    const groups = view.nodes.filter((node) => node.type === "diagramGroup");
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      id: "KEY",
      zIndex: -1,
      selectable: false,
      style: { width: expect.any(Number), height: expect.any(Number) },
    });
    expect(view.nodes.filter((node) => node.type === "diagram")).toHaveLength(
      4,
    );
    const groupEdge = view.edges.find(
      (edge) => edge.source === "KEY" && edge.target === "P1",
    );
    expect(groupEdge).toMatchObject({
      sourceHandle: "bottom",
      targetHandle: "top",
    });
    const nodeEdge = view.edges.find(
      (edge) => edge.source === "A1" && edge.target === "A2",
    );
    expect(nodeEdge).toMatchObject({
      type: "step",
      sourceHandle: "right",
      targetHandle: "left",
    });
  });

  it("normalizes multiline labels from Mermaid source and stored node data", () => {
    const parsed = sourceToMermaidFlow(`flowchart TD
  A["First<br/>Second"] --> B["Used"]
  B --> C["Third\\nFourth"]`);
    if (!parsed.state) throw new Error(parsed.error);
    const view = mermaidFlowToReactFlow(parsed.state);
    expect(view.nodes.find((node) => node.id === "A")?.data.label).toBe(
      "First\nSecond",
    );
    expect(view.nodes.find((node) => node.id === "C")?.data.label).toBe(
      "Third\nFourth",
    );
    parsed.state.nodes[0]!.data.label = "Stored<br/>Line";
    expect(
      mermaidFlowToReactFlow(parsed.state).nodes.find((node) => node.id === "A")
        ?.data.label,
    ).toBe("Stored\nLine");
  });

  it("uses explicit edge colors and dashed paths", () => {
    const parsed = sourceToMermaidFlow("flowchart LR\n  A --> B");
    if (!parsed.state) throw new Error(parsed.error);
    parsed.state.edges[0] = {
      ...parsed.state.edges[0]!,
      color: "blue",
      style: "dashed",
      stroke: "#123456",
    };
    const edge = mermaidFlowToReactFlow(parsed.state).edges[0]!;
    expect(edge.style).toMatchObject({
      stroke: "#123456",
      strokeDasharray: "8 5",
    });
    expect(edge).toMatchObject({
      type: "step",
      sourceHandle: "right",
      targetHandle: "left",
    });
  });

  it("gives each fan-out connection its own lane and exit point", () => {
    const parsed = sourceToMermaidFlow(`flowchart TD
  subgraph P3["Fan out"]
    direction LR
    C1["Source"] --> C2["Top"] --> C5["Join"]
    C1 --> C3["Middle"] --> C5
    C1 --> C4["Bottom"]
  end`);
    if (!parsed.state) throw new Error(parsed.error);
    const plans = mermaidEdgePlans(parsed.state);
    const fanOut = parsed.state.edges
      .filter((edge) => edge.source === "C1")
      .map((edge) => plans.get(edge.id)!);
    expect(fanOut.length).toBe(3);
    for (const plan of fanOut) expect(plan.custom).toBe(true);
    const lanes = fanOut.map((plan) => plan.lane).sort((a, b) => a - b);
    expect(new Set(lanes).size).toBe(3);
    const exits = fanOut.map((plan) => plan.source).sort((a, b) => a - b);
    expect(new Set(exits).size).toBe(3);
    // Two edges converge on C5 and must enter at different points too.
    const join = parsed.state.edges
      .filter((edge) => edge.target === "C5")
      .map((edge) => plans.get(edge.id)!.target);
    expect(new Set(join).size).toBe(2);
    const view = mermaidFlowToReactFlow(parsed.state);
    const fanEdges = view.edges.filter((edge) => edge.source === "C1");
    expect(fanEdges.every((edge) => edge.type === "mermaidStep")).toBe(true);
    const single = sourceToMermaidFlow("flowchart LR\n  A --> B");
    if (!single.state) throw new Error(single.error);
    expect(mermaidFlowToReactFlow(single.state).edges[0]?.type).toBe("step");
  });
});
