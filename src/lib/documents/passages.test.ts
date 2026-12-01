import { describe, expect, it } from "vitest";
import { documentText, locatePassage, makePassage } from "./passages";

describe("document passage anchors", () => {
  it("indexes visible text across formatting, headings and table cells", () => {
    const text = documentText("# Read\n\nA **bold** phrase.\n\n| Name |\n| --- |\n| Test |");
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
