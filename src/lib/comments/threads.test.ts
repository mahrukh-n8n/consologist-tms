import { expect, it } from "vitest";
import { commentThreadEntries } from "./threads";

it("orders task comments depth-first and keeps nested replies under their parent", () => {
  const entries = commentThreadEntries([
    { id: 1, replyToId: null, authorName: "Ana" },
    { id: 2, replyToId: 1, authorName: "Ben" },
    { id: 3, replyToId: null, authorName: "Cara" },
    { id: 4, replyToId: 2, authorName: "Dan" },
  ]);
  expect(entries.map(({ comment, depth, parentAuthor }) => ({
    id: comment.id,
    depth,
    parentAuthor,
  }))).toEqual([
    { id: 1, depth: 0, parentAuthor: "" },
    { id: 2, depth: 1, parentAuthor: "Ana" },
    { id: 4, depth: 2, parentAuthor: "Ben" },
    { id: 3, depth: 0, parentAuthor: "" },
  ]);
});

it("keeps an orphaned reply visible at the root", () => {
  const entries = commentThreadEntries([
    { id: 5, replyToId: 99, authorName: "Ana" },
  ]);
  expect(entries).toEqual([
    expect.objectContaining({ comment: expect.objectContaining({ id: 5 }), depth: 0 }),
  ]);
});
