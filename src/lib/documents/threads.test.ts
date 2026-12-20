import { describe, expect, it } from "vitest";
import { threadRootIds, unanchoredThreadRootIds, unreadByRoot } from "./threads";

const note = (
  id: number,
  replyToId: number | null = null,
  passage: object | null = null,
) => ({
  id,
  replyToId,
  passage,
});

describe("document note threads", () => {
  it("counts distinct unread roots and nested replies, ignoring unknown IDs", () => {
    const notes = [note(3, 2), note(2, 1), note(1), note(4), note(5, 4), note(6)];
    expect(unreadByRoot(notes, [1, 3, 3, 5, 99])).toEqual(new Map([[1, 2], [4, 1]]));
    expect(unreadByRoot(notes, [])).toEqual(new Map());
  });
  it("maps replies at any depth to their root note", () => {
    const roots = threadRootIds([note(1), note(2, 1), note(3, 2), note(4, 1)]);
    expect(roots.get(1)).toBe(1);
    expect(roots.get(2)).toBe(1);
    expect(roots.get(3)).toBe(1);
    expect(roots.get(4)).toBe(1);
  });

  it("leaves an orphaned reply as its own root", () => {
    const roots = threadRootIds([note(9, 404)]);
    expect(roots.get(9)).toBe(9);
  });

  it("lists only threads whose root note has no passage", () => {
    const unanchored = unanchoredThreadRootIds([
      note(1),
      note(2, 1),
      note(3, null, { quote: "anchored" }),
      note(4, 3),
    ]);
    expect([...unanchored]).toEqual([1]);
  });
});
