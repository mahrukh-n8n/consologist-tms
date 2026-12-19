import type { PrismaClient } from "@/generated/prisma/client";
import { assertProjectAccess } from "@/lib/projects/access";

/**
 * Per-user note read markers.
 *
 * These are view state, not business records: the GUI-only "seen" action is
 * deliberately not exposed as an MCP write tool (see CLAUDE.md).
 */
export async function getDocumentNoteSeenAt(
  db: PrismaClient,
  documentId: number,
  userId: number,
): Promise<string | null> {
  const row = await db.documentNoteRead.findUnique({
    where: { documentId_userId: { documentId, userId } },
    select: { lastSeenAt: true },
  });
  return row?.lastSeenAt.toISOString() ?? null;
}

/** Notes by other people created after this user last opened the Notes panel. */
export function unreadNoteIds(
  notes: { id: number; createdById: number; createdAt: string }[],
  seenAt: string | null,
  currentUserId: number,
): number[] {
  return notes
    .filter(
      (note) =>
        note.createdById !== currentUserId &&
        (!seenAt || note.createdAt > seenAt),
    )
    .map((note) => note.id);
}

export async function markDocumentNotesSeen(
  db: PrismaClient,
  companyId: number,
  userId: number,
  documentId: number,
): Promise<string> {
  const document = await db.projectDocument.findFirst({
    where: { id: documentId, project: { group: { companyId } } },
    select: { id: true, projectId: true },
  });
  if (!document) throw new Error("Document not found in this workspace.");
  await assertProjectAccess(db, companyId, userId, document.projectId);

  const seenAt = new Date();
  await db.documentNoteRead.upsert({
    where: { documentId_userId: { documentId, userId } },
    create: { documentId, userId, lastSeenAt: seenAt },
    update: { lastSeenAt: seenAt },
  });
  return seenAt.toISOString();
}
