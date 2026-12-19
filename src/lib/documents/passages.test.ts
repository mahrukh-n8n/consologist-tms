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
import { mermaidDiagramKey, sourceToMermaidFlow } from "./mermaid-flow";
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

it("shows the active note count once across formatting and only on the overlapping segment", () => {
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
  ])(tree);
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
});
