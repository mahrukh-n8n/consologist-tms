import { describe, expect, it } from "vitest";
import {
  documentMarkupError,
  findDocumentMarkupIssues,
  repairDocumentMarkup,
} from "./markdown";

describe("document markdown markup checks", () => {
  it("flags raw HTML, comments and angle-bracket autolinks outside code", () => {
    const issues = findDocumentMarkupIssues(
      [
        "# Notes",
        "",
        "Use <br> and <filename> here.",
        "Visit <https://example.com> and email <a@b.com>.",
        "<!-- hidden -->",
        "",
        "Inline `<div>` and fenced:",
        "",
        "```html",
        "<div>example</div>",
        "```",
        "",
        "[normal](https://example.com)",
      ].join("\n"),
    );
    expect(issues.map((issue) => issue.kind)).toEqual([
      "html",
      "html",
      "autolink",
      "autolink",
      "html",
    ]);
    expect(
      documentMarkupError("Plain **markdown** [link](https://example.com)"),
    ).toBeNull();
  });

  it("escapes HTML and converts autolinks without touching code", () => {
    const repaired = repairDocumentMarkup(
      "Before <br> <https://example.com>\n\n```\n<div>\n```\nAfter",
    );
    expect(repaired.repairs).toBe(2);
    expect(repaired.markdown).toBe(
      "Before &lt;br&gt; [https://example.com](https://example.com)\n\n```\n<div>\n```\nAfter",
    );
    expect(findDocumentMarkupIssues(repaired.markdown)).toHaveLength(0);
  });

  it("leaves clean markdown unchanged", () => {
    const markdown = "# Title\n\n- item\n\n`<span>`\n";
    expect(repairDocumentMarkup(markdown)).toEqual({ markdown, repairs: 0 });
  });
});
