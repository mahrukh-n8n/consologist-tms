import { describe, expect, it } from "vitest";
import {
  MERMAID_FLOW_LANGUAGE,
  MAX_MERMAID_SOURCE,
  independentNodeSource,
  alignMermaidNodes,
  distributeMermaidNodes,
  mermaidDirection,
  mermaidRenderSource,
  nativeFlowSource,
  prefersMermaidSource,
  mermaidFlowError,
  parseMermaidFlow,
  parseMermaidFlowDocument,
  relayoutMermaidFlow,
  sourceToMermaidFlow,
  withMermaidDirection,
  wrapMermaidLabel,
} from "./mermaid-flow";
import { mermaidTemplates } from "./mermaid-templates";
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
  it("accepts 1500 independent nodes and rejects the next one", () => {
    const source = "flowchart TD\n" + Array.from({ length: 1500 }, (_, i) =>
      `N${i}["Independent node number ${i} in this document"]`).join("\n");
    const { state } = sourceToMermaidFlow(source);
    expect(state?.nodes.length).toBe(1500);
    expect(mermaidFlowError(JSON.stringify(state))).toBeNull();
    expect(sourceToMermaidFlow(source + "\nExtra\n!").error).toMatch(/1500 nodes/);
    expect(sourceToMermaidFlow(" ".repeat(MAX_MERMAID_SOURCE + 1)).error).toMatch(/source/i);
  });

  it("checks cumulative fan-out before expansion and never truncates chains", () => {
    const list = (n: number) => Array.from({length:n}, (_,i) => `N${i}`).join(" & ");
    const full = `flowchart TD\n${list(45)} --> ${list(100)}`;
    expect(sourceToMermaidFlow(full).state?.edges.length).toBe(4500);
    expect(sourceToMermaidFlow(full + "\nA --> B\n!").error).toMatch(/4500 connections/);
    expect(sourceToMermaidFlow("flowchart TD\nA" + " --> B".repeat(4501)).error).toMatch(/4500 connections/);
  });

  it("keeps an independent declaration on one line and round trips escaped labels", () => {
    const label = 'A"] --> B\n<&>`#';
    const line = independentNodeSource("N_1", label);
    expect(line).not.toContain("\n");
    const state = sourceToMermaidFlow(`flowchart TD\n${line}`).state;
    expect(state?.nodes.map(n => n.data.label)).toEqual([label]);
    expect(state?.edges).toEqual([]);
    expect(() => independentNodeSource("A --> B", label)).toThrow();
  });

  it("renders stored node edits in both modes without changing the source key", () => {
    const flow = sourceToMermaidFlow(sample).state!;
    const node = flow.nodes.find(n => n.id === "A")!;
    node.data = { ...node.data, label: 'Check "this"', color: "blue", fill: undefined };
    const stored = parseMermaidFlowDocument(JSON.stringify(flow)).state!;
    const canvas = nativeFlowSource(stored);
    expect(canvas).toContain('A["Check #34;this#34;"]');
    expect(canvas).toContain("style A fill:#60a5fa");
    expect(stored.source).toBe(sample);
    stored.nodes[0]!.position.x += 30;
    expect(mermaidRenderSource(stored, false)).toBeUndefined();
    expect(nativeFlowSource(stored)).toBe(canvas);
  });

  it("keeps native declarations across deletes, duplicates and edge edits", () => {
    const source = 'flowchart LR\nsubgraph G[Tasks]\ndirection TB\nA --> B["`**Run**`"]:::hot --> C\nend\nclassDef hot fill:red,stroke-width:4px\nlinkStyle 1 stroke:blue';
    const flow = sourceToMermaidFlow(source).state!;
    flow.nodes[0]!.position.x++;
    flow.groups![0]!.width++;
    expect(nativeFlowSource(flow)).toBe(source);
    flow.nodes.shift();
    flow.edges.shift();
    flow.nodes.push({ ...flow.nodes[0]!, id: "Copy" });
    flow.edges.push({ id: "added", source: "C", target: "Copy", label: 'Say "yes"', style: "dotted", stroke: "purple" });
    const rendered = nativeFlowSource(flow);
    expect(rendered).not.toContain("A -->");
    expect(rendered).toContain("subgraph G[Tasks]");
    expect(rendered).toContain('B["`**Run**`"]:::hot');
    expect(rendered).toContain('Copy["`**Run**`"]');
    expect(rendered).toContain('Say #34;yes#34;');
    expect(rendered).toContain("linkStyle 0 stroke:blue");
    expect(rendered).toContain("linkStyle 1 stroke:purple");
    expect(rendered).toContain("stroke-dasharray");
    expect(flow.source).toBe(source);
    expect(flow.edges[0]!.id).toBe("e2");
  });

  it("renders edited parallel links without replacing their note IDs", () => {
    const flow = sourceToMermaidFlow('flowchart LR\nA -->|old| B\nA ==> B').state!;
    Object.assign(flow.edges[0]!, { label: "**new**", arrow: "both", style: "dashed" });
    const rendered = nativeFlowSource(flow);
    expect(rendered).not.toContain("old");
    expect(rendered).toContain('A e1@<-.->|"`**new**`"| B');
    expect(rendered).toContain("A e2@==> B");
    expect(flow.edges.map(edge => edge.id)).toEqual(["e1", "e2"]);
  });

  it("keeps unsupported authored syntax and bounded explicit offsets", () => {
    const flow = sourceToMermaidFlow(sample).state!;
    flow.nodes[0]!.offset = { x: 3, y: -4 };
    expect(sourceToMermaidFlow(sample, flow).state!.nodes[0]!.offset).toEqual({ x: 3, y: -4 });
    flow.source = "flowchart LR\nA ~~~ B";
    expect(nativeFlowSource(flow)).toBe(flow.source);
    flow.nodes[0]!.offset.x = 1_000_001;
    expect(mermaidFlowError(JSON.stringify(flow))).toMatch(/offset/);
  });

  it("previews source unless stored canvas edits would disappear", () => {
    const flow = sourceToMermaidFlow(sample).state!;
    const stored = parseMermaidFlowDocument(JSON.stringify(flow)).state!;
    expect(prefersMermaidSource({ ...stored, theme: "dark" })).toBe(true);
    expect(prefersMermaidSource({ ...stored, edges: [] })).toBe(false);
    stored.nodes[0]!.position.x += 25;
    expect(prefersMermaidSource(stored)).toBe(false);
    expect(prefersMermaidSource({ ...flow, source: "" })).toBe(false);
  });

  it("uses orthogonal Mermaid arrows and upgrades legacy edge defaults", () => {
    const built = sourceToMermaidFlow("flowchart TD\n  A[Start] --> B[Done]");
    if (!built.state) throw new Error(built.error);
    expect(built.state.edges[0]?.type).toBe("step");
    const legacy = {
      ...built.state,
      edges: built.state.edges.map((edge) => ({
        ...edge,
        type: "smoothstep" as const,
      })),
    };
    expect(
      parseMermaidFlowDocument(JSON.stringify(legacy)).state?.edges[0]?.type,
    ).toBe("step");
    const curved = {
      ...built.state,
      edges: built.state.edges.map((edge) => ({
        ...edge,
        type: "default" as const,
      })),
    };
    expect(
      parseMermaidFlowDocument(JSON.stringify(curved)).state?.edges[0]?.type,
    ).toBe("step");
    const custom = {
      ...built.state,
      edges: [{ ...built.state.edges[0]!, type: "straight" as const }],
    };
    expect(
      parseMermaidFlowDocument(JSON.stringify(custom)).state?.edges[0]?.type,
    ).toBe("straight");
  });

  it("parses common nodes, shapes, chained edges, labels and edge styles into positioned React Flow data", () => {
    const parsed = parseMermaidFlow(sample);
    if ("error" in parsed) throw new Error(parsed.error);
    expect(parsed.direction).toBe("TB");
    expect(
      parsed.nodes.map((node) => [node.id, node.data.kind, node.data.label]),
    ).toEqual([
      ["A", "process", "Start"],
      ["B", "decision", "Ready?"],
      ["C", "process", "Launch"],
      ["D", "process", "Revise"],
      ["E", "start", "Done"],
    ]);
    expect(parsed.nodes.find((node) => node.id === "A")?.data.color).toBe(
      "green",
    );
    expect(
      parsed.edges.map((edge) => [
        edge.source,
        edge.target,
        edge.label ?? "",
        edge.style,
        edge.arrow,
      ]),
    ).toEqual([
      ["A", "B", "", "solid", "end"],
      ["B", "C", "Yes", "solid", "end"],
      ["B", "D", "No", "solid", "end"],
      ["C", "E", "", "dashed", "end"],
      ["E", "A", "", "solid", "end"],
    ]);
    expect(
      new Set(
        parsed.nodes.map((node) => `${node.position.x},${node.position.y}`),
      ).size,
    ).toBe(parsed.nodes.length);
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
    expect(parsed.nodes.find((node) => node.id === "n19")?.data).toMatchObject({
      fill: "#E1BEE7",
      stroke: "#8E24AA",
      textColor: "#311B92",
      kind: "process",
    });
    expect(parsed.nodes.find((node) => node.id === "n21")?.data.fill).toBe(
      "#FFCDD2",
    );
    expect(parsed.nodes.find((node) => node.id === "n36")).toMatchObject({
      data: { label: "Sms/Call", kind: "process" },
    });
    expect(parsed.nodes.find((node) => node.id === "n24")?.data).toMatchObject({
      fill: "#C8E6C9",
      stroke: "#43A047",
      textColor: "#1B5E20",
    });
    expect(
      parsed.edges.map((edge) => `${edge.source}->${edge.target}`),
    ).toEqual(["n19->n21", "n21->n23", "n21->n24", "n23->n36"]);
  });

  it("supports graph LR direction, multiple targets and multiline labels", () => {
    const parsed = parseMermaidFlow(
      'graph LR\n  A["One<br/>two"] --> B[First] & C[Second]\n  B --> C',
    );
    if ("error" in parsed) throw new Error(parsed.error);
    expect(parsed.direction).toBe("LR");
    expect(parsed.nodes.find((node) => node.id === "A")?.data.label).toBe(
      "One\ntwo",
    );
    expect(
      parsed.edges.map((edge) => `${edge.source}->${edge.target}`),
    ).toEqual(["A->B", "A->C", "B->C"]);
    expect(
      parsed.nodes.find((node) => node.id === "B")!.position.x,
    ).toBeGreaterThan(parsed.nodes.find((node) => node.id === "A")!.position.x);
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
    expect(
      parsed.groups.map((group) => [
        group.id,
        group.label,
        group.direction,
        group.nodeIds,
      ]),
    ).toEqual([
      ["KEY", "Key", "LR", ["K1", "K2"]],
      ["P1", "01 · Setup", "LR", ["A1", "A2", "A3"]],
    ]);
    expect(parsed.groups[0]).toMatchObject({
      fill: "#E2E8F0",
      stroke: "#94A3B8",
      textColor: "#0F172A",
    });
    expect(parsed.nodes.map((node) => node.id)).toEqual([
      "K1",
      "K2",
      "A1",
      "A2",
      "A3",
    ]);
    expect(parsed.nodes.find((node) => node.id === "K1")?.data.color).toBe(
      "green",
    );
    expect(
      parsed.edges.find(
        (edge) => edge.source === "KEY" && edge.target === "P1",
      ),
    ).toMatchObject({ arrow: "none" });
    expect(parsed.groups[0]!.position.y).toBeLessThan(
      parsed.groups[1]!.position.y,
    );
    expect(parsed.groups[0]!.width).toBeGreaterThan(200);
    const positions = Object.fromEntries(
      parsed.nodes.map((node) => [node.id, node.position]),
    );
    expect(positions.A1!.x).toBeLessThan(positions.A2!.x);
    expect(positions.A2!.x).toBeLessThan(positions.A3!.x);
    expect(positions.A1!.y).toBe(positions.A2!.y);
    const state = sourceToMermaidFlow(source);
    if (!state.state) throw new Error(state.error);
    expect(state.state.groups).toHaveLength(2);
    expect(parseMermaidFlowDocument(JSON.stringify(state.state)).state).toEqual(
      state.state,
    );
    const legacy = {
      ...state.state,
      groups: undefined,
      nodes: [
        ...state.state.nodes,
        {
          id: "KEY",
          position: { x: 0, y: 0 },
          data: { label: "Key", kind: "process" as const },
        },
        {
          id: "P1",
          position: { x: 0, y: 0 },
          data: { label: "01 · Setup", kind: "process" as const },
        },
      ],
    };
    const upgraded = parseMermaidFlowDocument(JSON.stringify(legacy)).state;
    expect(upgraded?.groups).toHaveLength(2);
    expect(
      upgraded?.nodes.some((node) => node.id === "KEY" || node.id === "P1"),
    ).toBe(false);
  });

  it("stacks containers that connect only through their member nodes", () => {
    const source = `flowchart TD
  subgraph S["Scope"]
    A["Store"] --> B["Context"]
  end
  subgraph F["Family"]
    C["Inventory"] --> D["Variants"]
  end
  B --> C`;
    const parsed = parseMermaidFlow(source);
    if ("error" in parsed) throw new Error(parsed.error);
    const s = parsed.groups.find((group) => group.id === "S")!;
    const f = parsed.groups.find((group) => group.id === "F")!;
    expect(s.position.y).toBeLessThan(f.position.y);
    expect(Math.abs(s.position.x - f.position.x)).toBeLessThan(f.width);
  });

  it("wraps labels at the reference text width", () => {
    expect(wrapMermaidLabel("Manage Inventory")).toEqual([
      "Manage",
      "Inventory",
    ]);
    expect(wrapMermaidLabel("Business Reports")).toEqual(["Business Reports"]);
    expect(wrapMermaidLabel("Live child listings")).toEqual([
      "Live child",
      "listings",
    ]);
    expect(wrapMermaidLabel("Helium 10 volume")).toEqual(["Helium 10 volume"]);
    expect(wrapMermaidLabel("Niche → Search terms → Top 3 clicks")).toEqual([
      "Niche → Search",
      "terms → Top 3",
      "clicks",
    ]);
    expect(wrapMermaidLabel("Own ASIN lookup · gaps")).toEqual([
      "Own ASIN lookup",
      "· gaps",
    ]);
    expect(wrapMermaidLabel("Keyword backup: POE / BA")).toEqual([
      "Keyword backup:",
      "POE / BA",
    ]);
    expect(wrapMermaidLabel("Cerebro · reverse + multi")).toEqual([
      "Cerebro ·",
      "reverse + multi",
    ]);
  });

  it("reserves room for labeled release-gate branches", () => {
    const source = `flowchart TD
  subgraph P8["08 · RELEASE GATE"]
    direction LR
    H1{"Release validator"} -->|This run| H2["Held · parent evidence"]
    H1 -.->|Exit 0 only| H3["Deliver workbook"]
  end`;
    const parsed = parseMermaidFlow(source);
    if ("error" in parsed) throw new Error(parsed.error);
    const positions = Object.fromEntries(
      parsed.nodes.map((node) => [node.id, node.position]),
    );
    expect(positions.H2!.x - positions.H1!.x).toBeGreaterThan(350);
    expect(positions.H2!.y).toBeLessThan(positions.H3!.y);
  });

  it("orders branches like the reference renderer and spaces branched columns wider", () => {
    const source = `flowchart TD
  subgraph P3["03 · FIND DEMAND & TEST IDEAS"]
    direction LR
    C1["POE Explore · Top ASIN niches"] --> C2["Niche → Search terms → Top 3 clicks"] --> C3["Validate Product Ideas"]
    C1 --> C4["Brand Analytics"] --> C3
    C1 --> C5["Own ASIN lookup · gaps"]
    C5 -.-> C6["Best Sellers · niche proxy"]
  end
  subgraph P6["06 · CHECK CUSTOMER EXPERIENCE"]
    direction LR
    F1["Review Insights"] --> F2["Amazon written reviews"]
    F1 --> F3["Export disabled · 2 pools"]
    F3 -.-> F2
    F4["Voice of the Customer"] --> F5["Returns Insights"] --> F6["Recovery"]
  end
  P3 --> P6`;
    const parsed = parseMermaidFlow(source);
    if ("error" in parsed) throw new Error(parsed.error);
    const positions = Object.fromEntries(
      parsed.nodes.map((node) => [node.id, node.position]),
    );
    const group = (id: string) => parsed.groups.find((item) => item.id === id)!;
    const p3 = group("P3");
    const p6 = group("P6");
    const local = (id: string, parent: typeof p3) => ({
      x: positions[id]!.x - parent.position.x,
      y: positions[id]!.y - parent.position.y,
    });
    expect(local("C4", p3).y).toBeLessThan(local("C2", p3).y);
    expect(local("C2", p3).y).toBeLessThan(local("C5", p3).y);
    expect(local("C1", p3).x).toBeLessThan(local("C4", p3).x);
    expect(local("C4", p3).x).toBeLessThan(local("C3", p3).x);
    expect(positions.C3!.x - positions.C4!.x).toBeGreaterThan(240);
    expect(positions.C6!.x - positions.C5!.x).toBeGreaterThan(240);
    expect(local("F4", p6).y).toBeLessThan(local("F1", p6).y);
    expect(local("F5", p6).y).toBeLessThan(local("F3", p6).y);
    expect(local("F6", p6).y).toBeLessThan(local("F2", p6).y);
    expect(positions.F5!.x - positions.F4!.x).toBeGreaterThan(200);
    expect(positions.F5!.x - positions.F4!.x).toBeLessThan(215);
    expect(positions.F3!.x - positions.F1!.x).toBeGreaterThan(240);
  });

  it("rejects non-flowchart or malformed source clearly", () => {
    expect(parseMermaidFlow("sequenceDiagram\nA->>B: Hi")).toMatchObject({
      error: expect.stringContaining("flowchart header"),
    });
    expect(parseMermaidFlow("flowchart TD\nA -->")).toMatchObject({
      error: expect.stringContaining("Unsupported"),
    });
  });

  it("preserves positions and locks when source text is edited", () => {
    const first = sourceToMermaidFlow(sample);
    if (!first.state) throw new Error(first.error);
    first.state.nodes[0]!.data.locked = true;
    first.state.nodes[0]!.position = { x: 321, y: 123 };
    const next = sourceToMermaidFlow(
      sample.replace("Launch", "Ship"),
      first.state,
    );
    if (!next.state) throw new Error(next.error);
    expect(next.state.nodes[0]!.position).toEqual({ x: 321, y: 123 });
    expect(next.state.nodes[0]!.data.locked).toBe(true);
    expect(next.state.nodes.find((node) => node.id === "C")?.data.label).toBe(
      "Ship",
    );
  });

  it("validates stored document state and Markdown blocks", () => {
    const built = sourceToMermaidFlow(sample);
    if (!built.state) throw new Error(built.error);
    const code = JSON.stringify(built.state);
    expect(parseMermaidFlowDocument(code).state).toEqual(built.state);
    expect(mermaidFlowError(code)).toBeNull();
    expect(
      mermaidFlowError(
        '{"version":1,"source":"", "nodes":[{"id":"a","position":{"x":0,"y":0},"data":{"label":"x","kind":"bogus"}}],"edges":[]}',
      ),
    ).toContain("kind");
    const block = `\`\`\`${MERMAID_FLOW_LANGUAGE}\n${code}\n\`\`\``;
    expect(documentMarkupError(`Before\n\n${block}\n\nAfter`)).toBeNull();
    expect(
      documentMarkupError(
        `\`\`\`${MERMAID_FLOW_LANGUAGE}\n{"version":1,"nodes":[],"edges":[]}\n\`\`\``,
      ),
    ).toContain("source");
  });

  it.each(Object.entries(mermaidTemplates))(
    "accepts %s without indexing its code as prose",
    (_, source) => {
      const block = "```mermaid\n" + source + "\n```";
      expect(documentMarkupError(block)).toBeNull();
      expect(documentText(block)).toBe("");
    },
  );

  it("checks native headers, frontmatter, size and count", () => {
    const wrap = (body: string) => "```mermaid\n" + body + "\n```\n";
    expect(
      documentMarkupError(
        wrap("---\ntitle: Chat\n---\n%% note\nsequenceDiagram\n A->>B: Hi"),
      ),
    ).toBeNull();
    expect(documentMarkupError(wrap("sequenceDiagramFake"))).toBeTruthy();
    expect(documentMarkupError(wrap("pie\n" + "a".repeat(MAX_MERMAID_SOURCE)))).toBeTruthy();
    expect(documentMarkupError(wrap('pie\n  "A": 1').repeat(21))).toBeTruthy();
  });

  it("validates raw Mermaid blocks and excludes Mermaid code from passage text", () => {
    const rawBlock = "```mermaid\nflowchart TD\n  A[Start] --> B[Done]\n```";
    expect(documentMarkupError(`Before\n\n${rawBlock}\n\nAfter`)).toBeNull();
    expect(
      documentMarkupError("```mermaid\nunrecognizedDiagram\n  A->>B: Hi\n```"),
    ).toContain("Mermaid diagram 1");
    const built = sourceToMermaidFlow(sample);
    if (!built.state) throw new Error(built.error);
    const storedBlock =
      "```" +
      MERMAID_FLOW_LANGUAGE +
      "\n" +
      JSON.stringify(built.state) +
      "\n```";
    expect(documentText(`Before\n\n${rawBlock}\n\nAfter`)).toBe(
      "Before\n\nAfter",
    );
    expect(documentText(`Before\n\n${storedBlock}\n\nAfter`)).toBe(
      "Before\n\nAfter",
    );
  });

  it("switches diagram direction and re-lays out nodes", () => {
    const initial = sourceToMermaidFlow("flowchart TD\n A --> B\n A --> C");
    if (!initial.state) throw new Error(initial.error);
    expect(mermaidDirection(initial.state.source)).toBe("TB");
    const changed = relayoutMermaidFlow(initial.state, "LR");
    expect(changed.source).toContain("flowchart LR");
    expect(withMermaidDirection("graph TD\n A-->B", "RL")).toContain(
      "graph RL",
    );
    expect(mermaidDirection(changed.source)).toBe("LR");
    const positions = Object.fromEntries(
      changed.nodes.map((node) => [node.id, node.position]),
    );
    expect(positions.B!.x).toBeGreaterThan(positions.A!.x);
    expect(positions.C!.y).not.toBe(positions.B!.y);
  });

  it("aligns and distributes selected nodes without touching unselected nodes", () => {
    const parsed = parseMermaidFlow("flowchart TD\n A --> B\n B --> C");
    if ("error" in parsed) throw new Error(parsed.error);
    const nodes = parsed.nodes.map((node, index) => ({
      ...node,
      position: { x: [0, 100, 300][index]!, y: [0, 40, 160][index]! },
    }));
    const aligned = alignMermaidNodes(nodes, ["A", "B", "C"], "left");
    expect(aligned.map((node) => node.position.x)).toEqual([0, 0, 0]);
    expect(aligned.map((node) => node.position.y)).toEqual([0, 40, 160]);
    const untouched = alignMermaidNodes(nodes, ["A", "B"], "left");
    expect(untouched[2]!.position.x).toBe(300);
    const distributed = distributeMermaidNodes(
      nodes,
      ["A", "B", "C"],
      "horizontal",
    );
    expect(distributed.map((node) => node.position.x)).toEqual([0, 150, 300]);
  });
});
