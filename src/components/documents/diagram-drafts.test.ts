import { expect, it } from "vitest";
import { createDiagramDrafts } from "./diagram-drafts";

const code = 'pie\n"A": 1';
const fence = `~~~mermaid meta\n${code}\n~~~`;

it("targets identical charts by AST offset and preserves surrounding bytes", () => {
  const drafts = createDiagramDrafts();
  const markdown = `😀\n\n${fence}\n\n**keep**  \n\n${fence}\n\nend`;
  drafts.set(markdown.lastIndexOf(fence), { original: code + "\n", next: code + "2" });
  expect(drafts.apply(markdown)).toBe(`😀\n\n${fence}\n\n**keep**  \n\n${fence.replace("1", "12")}\n\nend`);
  expect(() => drafts.apply("x" + markdown)).toThrow(/changed/);
  expect(drafts.dirty()).toBe(true);
  drafts.clear();
  expect(drafts.dirty()).toBe(false);
});

it("rejects an embedded closing fence or stale source", () => {
  const drafts = createDiagramDrafts();
  drafts.set(0, { original: code + "\n", next: code + "\n~~~\nnew prose" });
  expect(() => drafts.apply(fence)).toThrow(/surrounding/);
  expect(() => drafts.apply(fence.replace("1", "2"))).toThrow(/changed/);
});

it("preserves quoted fences and CRLF in a batch", () => {
  const drafts = createDiagramDrafts();
  const quoted = fence.replaceAll("\n", "\r\n> ");
  const markdown = `> ${quoted}\r\n\r\n${fence}`;
  drafts.set(2, { original: code.replace("\n", "\r\n") + "\n", next: code + "23" });
  drafts.set(markdown.lastIndexOf(fence), { original: code + "\n", next: code + "4" });
  expect(drafts.apply(markdown)).toBe(`> ${quoted.replace("1", "123")}\r\n\r\n${fence.replace("1", "14")}`);
});