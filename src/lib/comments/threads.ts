export type ThreadComment = {
  id: number;
  replyToId: number | null;
  authorName: string;
};

/** Depth-first order keeps replies under their parent regardless of creation time. */
export function commentThreadEntries<T extends ThreadComment>(comments: T[]) {
  const ids = new Set(comments.map((comment) => comment.id));
  const children = new Map<number | null, T[]>();
  for (const comment of comments) {
    const parent =
      comment.replyToId != null && ids.has(comment.replyToId)
        ? comment.replyToId
        : null;
    const siblings = children.get(parent);
    if (siblings) siblings.push(comment);
    else children.set(parent, [comment]);
  }
  const stack = (children.get(null) ?? [])
    .slice()
    .reverse()
    .map((comment) => ({ comment, depth: 0, parentAuthor: "" }));
  const entries: typeof stack = [];
  const seen = new Set<number>();
  while (stack.length) {
    const entry = stack.pop()!;
    if (seen.has(entry.comment.id)) continue;
    seen.add(entry.comment.id);
    entries.push(entry);
    const replies = children.get(entry.comment.id) ?? [];
    for (let i = replies.length - 1; i >= 0; i--) {
      stack.push({
        comment: replies[i]!,
        depth: entry.depth + 1,
        parentAuthor: entry.comment.authorName,
      });
    }
  }
  return entries;
}
