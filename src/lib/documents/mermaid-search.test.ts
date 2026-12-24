import { expect, it } from "vitest";
import { filterMermaidSearch, mermaidSearchItems } from "./mermaid-search";

const flow = {
  nodes: [
    { id: "A", data: { label: "Start here" } },
    { id: "B", data: { label: "Review order" } },
  ],
  groups: [{ id: "G", label: "Sales team" }],
  edges: [
    { id: "e1", source: "A", target: "B", label: "Approve" },
    { id: "e2", source: "B", target: "A" },
  ],
} as never;

it("builds searchable items for nodes, groups and connection labels", () => {
  const items = mermaidSearchItems(flow);
  expect(items.map((item) => [item.type, item.label])).toEqual([
    ["node", "Start here"],
    ["node", "Review order"],
    ["group", "Sales team"],
    ["edge", "Approve"],
    ["edge", "Review order → Start here"],
  ]);
});

it("filters case-insensitively and collapses whitespace", () => {
  const items = mermaidSearchItems(flow);
  expect(filterMermaidSearch(items, "  SALES   TEAM ").map((item) => item.key)).toEqual([
    "group:G",
  ]);
  expect(filterMermaidSearch(items, "review").map((item) => item.key)).toEqual([
    "node:B",
    "edge:e2",
  ]);
  expect(filterMermaidSearch(items, "")).toEqual([]);
});
