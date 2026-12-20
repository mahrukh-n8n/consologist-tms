import type { DocumentAttachmentMeta } from "./attachment";

type ThreadNode = { id: number; replyToId: number | null };

/** Map every note and reply to the root note that owns its passage. */
export function threadRootIds<T extends ThreadNode>(
  notes: T[],
): Map<number, number> {
  const byId = new Map(notes.map((note) => [note.id, note]));
  const roots = new Map<number, number>();
  for (const note of notes) {
    let current = note;
    const seen = new Set<number>();
    while (current.replyToId != null && !seen.has(current.id)) {
      seen.add(current.id);
      const parent = byId.get(current.replyToId);
      if (!parent) break;
      current = parent;
    }
    roots.set(note.id, current.id);
  }
  return roots;
}

export function unreadByRoot(
  notes: ThreadNode[],
  unreadIds: number[],
): Map<number, number> {
  const counts = new Map<number, number>();
  if (!unreadIds.length) return counts;
  const roots = threadRootIds(notes);
  for (const id of new Set(unreadIds)) {
    const root = roots.get(id);
    if (root != null) counts.set(root, (counts.get(root) ?? 0) + 1);
  }
  return counts;
}

/** Root notes whose thread has no selected passage; replies inherit their root. */
export function unanchoredThreadRootIds<
  T extends ThreadNode & { passage: unknown },
>(notes: T[]): Set<number> {
  return new Set(
    notes
      .filter((note) => note.replyToId == null && !note.passage)
      .map((note) => note.id),
  );
}

/** Depth-first order keeps replies with their parent regardless of their creation date. */
export function threadEntries(
  notes: DocumentAttachmentMeta[],
  focused: number[],
) {
  const children = new Map<number | null, DocumentAttachmentMeta[]>();
  for (const note of notes) {
    const siblings = children.get(note.replyToId);
    if (siblings) siblings.push(note);
    else children.set(note.replyToId, [note]);
  }
  const selected = new Set(focused);
  const roots = (children.get(null) ?? []).filter(
    (note) => !selected.size || selected.has(note.id),
  );
  const stack = roots
    .reverse()
    .map((note) => ({ note, depth: 0, parentAuthor: "" }));
  const entries: typeof stack = [];
  while (stack.length) {
    const entry = stack.pop()!;
    entries.push(entry);
    const replies = children.get(entry.note.id) ?? [];
    for (let i = replies.length - 1; i >= 0; i--) {
      stack.push({
        note: replies[i]!,
        depth: entry.depth + 1,
        parentAuthor: entry.note.authorName,
      });
    }
  }
  return entries;
}
