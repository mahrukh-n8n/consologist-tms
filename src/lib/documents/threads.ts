import type { DocumentAttachmentMeta } from "./attachment";

/** Depth-first order keeps replies with their parent regardless of their creation date. */
export function threadEntries(notes: DocumentAttachmentMeta[], focused: number[]) {
  const children = new Map<number | null, DocumentAttachmentMeta[]>();
  for (const note of notes) {
    const siblings = children.get(note.replyToId);
    if (siblings) siblings.push(note);
    else children.set(note.replyToId, [note]);
  }
  const selected = new Set(focused);
  const roots = (children.get(null) ?? []).filter(note => !selected.size || selected.has(note.id));
  const stack = roots.reverse().map(note => ({ note, depth: 0, parentAuthor: "" }));
  const entries: typeof stack = [];
  while (stack.length) {
    const entry = stack.pop()!;
    entries.push(entry);
    const replies = children.get(entry.note.id) ?? [];
    for (let i = replies.length - 1; i >= 0; i--) {
      stack.push({ note: replies[i]!, depth: entry.depth + 1, parentAuthor: entry.note.authorName });
    }
  }
  return entries;
}
