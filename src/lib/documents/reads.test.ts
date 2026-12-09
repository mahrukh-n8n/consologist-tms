import { describe, expect, it } from "vitest";
import { unreadNoteIds } from "./reads";

const notes = [
  { id: 1, createdById: 7, createdAt: "2026-12-09T08:00:00.000Z" },
  { id: 2, createdById: 8, createdAt: "2026-12-09T09:00:00.000Z" },
  { id: 3, createdById: 8, createdAt: "2026-12-09T10:00:00.000Z" },
];

describe("document note unread state", () => {
  it("treats other people's notes as new on the first visit", () => {
    expect(unreadNoteIds(notes, null, 7)).toEqual([2, 3]);
  });

  it("only returns notes created after the seen time", () => {
    expect(unreadNoteIds(notes, "2026-12-09T09:30:00.000Z", 7)).toEqual([3]);
    expect(unreadNoteIds(notes, "2026-12-09T10:00:00.000Z", 7)).toEqual([]);
  });

  it("never marks the user's own notes as new", () => {
    expect(unreadNoteIds(notes, null, 8)).toEqual([1]);
  });
});
