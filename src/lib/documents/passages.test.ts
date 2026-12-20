import type { Root } from "hast";
import { describe, expect, it } from "vitest";
import {
  documentDiagrams,
  documentText,
  highlightPassages,
  locatePassage,
  makeDiagramPassage,
  makePassage,
} from "./passages";
import { mermaidDiagramKey, parseMermaidFlowDocument, sourceToMermaidFlow } from "./mermaid-flow";
import { diagramAnchorSchema, passageSchema } from "./schema";

describe("document passage anchors", () => {
  it("indexes visible text across formatting, headings and table cells", () => {
    const text = documentText(
      "# Read\n\nA **bold** phrase.\n\n| Name |\n| --- |\n| Test |",
    );
    expect(text).toBe("Read\nA bold phrase.\nNameTest");
  });
  it("keeps the selected occurrence and follows edits before it", () => {
    const text = "Review first. Review second.";
    const anchor = makePassage(text, 14, 20, 1);
    expect(locatePassage(text, anchor, 1)).toBe(14);
    expect(locatePassage("New. " + text, anchor, 2)).toBe(19);
  });
  it("leaves a removed or ambiguous passage unlinked", () => {
    const anchor = makePassage("review", 0, 6, 1);
    expect(locatePassage("gone", anchor, 2)).toBeNull();
    expect(locatePassage("review or review", anchor, 2)).toBeNull();
  });
});

it("indexes Mermaid diagrams from raw and stored blocks for entity anchors", () => {
  const source = "flowchart TD\n  A[Start] --> B[Done]";
  const built = sourceToMermaidFlow(source);
  if (!built.state) throw new Error(built.error);
  const markdown = `Before\n\n\`\`\`mermaid\n${source}\n\`\`\`\n\n\`\`\`tms-mermaid\n${JSON.stringify(built.state)}\n\`\`\`\n\nAfter`;
  const diagrams = documentDiagrams(markdown);
  expect(diagrams.map((diagram) => diagram.key)).toEqual([
    mermaidDiagramKey(source),
    mermaidDiagramKey(source),
  ]);
  expect(documentText(markdown)).toContain("Before");
  expect(documentText(markdown)).toContain("After");
  expect(documentText(markdown)).not.toContain("flowchart");
  expect(mermaidDiagramKey(source)).not.toBe(
    mermaidDiagramKey(source.replace("Done", "Shipped")),
  );

  const anchor = {
    diagramKey: diagrams[0]!.key,
    entityType: "node" as const,
    entityId: "A",
    label: "Start",
  };
  expect(passageSchema.parse(makeDiagramPassage(anchor, 2))).toMatchObject({
    diagram: anchor,
    quote: "Start",
    version: 2,
  });
  expect(locatePassage("Start", makeDiagramPassage(anchor, 2), 2)).toBeNull();
  expect(
    diagramAnchorSchema.safeParse({ ...anchor, entityId: "bad id" }).success,
  ).toBe(false);
});

it("resolves a saved node comment after a label edit, reload and node addition", () => {
  const source = "flowchart TD\n  A[Start] --> B[Done]";
  const original = sourceToMermaidFlow(source).state!;
  const saved = passageSchema.parse(makeDiagramPassage({
    diagramKey: mermaidDiagramKey(source),
    entityType: "node",
    entityId: "B",
    label: "Done",
  }, 1)).diagram!;
  const renamed = sourceToMermaidFlow(source.replace("Done", "Shipped"), original).state!;
  const reloaded = parseMermaidFlowDocument(JSON.stringify(renamed)).state!;
  expect(reloaded.diagramKey).toBe(saved.diagramKey);
  const extended = sourceToMermaidFlow(`${reloaded.source}\n  B --> C[Archive]`, reloaded).state!;
  const diagrams = documentDiagrams(`\`\`\`tms-mermaid\n${JSON.stringify(extended)}\n\`\`\``);
  const diagram = diagrams.find(({ key }) => key === saved.diagramKey);
  expect(diagram?.nodes.find(({ id }) => id === saved.entityId)?.label).toBe("Shipped");
  expect(diagram?.nodes).toContainEqual(expect.objectContaining({ id: "C" }));
});

it("marks only the selected note's passage as active", () => {
  const selected: Root = {
    type: "root",
    children: [{ type: "text", value: "Pay Friday." }],
  };
  highlightPassages([{ id: 4, start: 0, end: 11 }], [4])(selected);
  const selectedMarks = selected.children.filter(
    (node) => node.type === "element",
  );
  expect(selectedMarks.length).toBeGreaterThan(0);
  expect(
    selectedMarks.every((mark) => mark.properties.dataNoteActive === "true"),
  ).toBe(true);

  const unselected: Root = {
    type: "root",
    children: [{ type: "text", value: "Pay Friday." }],
  };
  highlightPassages([{ id: 4, start: 0, end: 11 }], [9])(unselected);
  const unselectedMarks = unselected.children.filter(
    (node) => node.type === "element",
  );
  expect(unselectedMarks.some((mark) => mark.properties.dataNoteActive)).toBe(
    false,
  );
});

it("shows unread replies even when a single passage has no ordinary count", () => {
  const tree: Root = { type: "root", children: [{ type: "text", value: "Pay" }] };
  highlightPassages([{ id: 4, start: 0, end: 3 }], [], new Map([[4, 2]]))(tree);
  const mark = tree.children[0];
  expect(mark).toMatchObject({
    tagName: "mark",
    children: [
      { properties: { dataUnreadCount: 2, ariaHidden: "true" }, children: [] },
      { type: "text", value: "Pay" },
    ],
  });
  expect(mark).not.toHaveProperty("properties.dataNoteCount");
});

it("shows ordinary and summed unread counts once across formatted overlap", () => {
  const tree: Root = {
    type: "root",
    children: [
      { type: "text", value: "Pay on " },
      {
        type: "element",
        tagName: "strong",
        properties: {},
        children: [{ type: "text", value: "Fri" }],
      },
      { type: "text", value: "day." },
    ],
  };
  highlightPassages([
    { id: 4, start: 0, end: 14 },
    { id: 9, start: 7, end: 13 },
    { id: 12, start: 7, end: 13 },
  ], [], new Map([[9, 2], [12, 3]]))(tree);
  const marks = tree.children
    .flatMap((node) =>
      node.type === "element" && node.tagName === "strong"
        ? node.children
        : [node],
    )
    .filter((node) => node.type === "element");
  expect(
    marks.map((mark) => [
      mark.properties.dataNoteIds,
      mark.properties.dataNoteCount,
    ]),
  ).toEqual([
    ["4", undefined],
    ["4 9 12", 3],
    ["4 9 12", undefined],
    ["4", undefined],
  ]);
  const badges = marks.map((mark) => mark.children.filter((child) => child.type === "element"));
  expect(badges).toMatchObject([[], [{
    tagName: "span", properties: { dataUnreadCount: 5 }, children: [],
  }], [], []]);
  expect(marks[1]?.properties.ariaDescription).toContain("5 unread");
  expect(marks.flatMap((mark) => mark.children).map((child) =>
    child.type === "text" ? child.value : "",
  ).join("")).toBe("Pay on Friday.");
});
