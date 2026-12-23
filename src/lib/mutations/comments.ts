import type { PrismaClient } from "@/generated/prisma/client";
import type { AddCommentInput } from "@/lib/tasks/schema";
import { assertProjectComment } from "@/lib/projects/access";

type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

/** Single gatekeeper for task comments. */
export async function gkCreateComment(
  tx: Tx,
  companyId: number,
  userId: number,
  input: AddCommentInput,
) {
  const task = await tx.task.findFirst({
    where: { id: input.taskId, project: { group: { companyId } } },
    select: { id: true, projectId: true },
  });
  if (!task) throw new Error("Task not found in this workspace.");
  await assertProjectComment(tx, companyId, userId, task.projectId);

  if (input.replyToId) {
    const parent = await tx.comment.findFirst({
      where: {
        id: input.replyToId,
        projectId: task.projectId,
        itemType: "task",
        itemId: task.id,
      },
      select: { id: true },
    });
    if (!parent) throw new Error("Reply target not found on this task.");
  }

  return tx.comment.create({
    include: { user: { select: { fullName: true } } },
    data: {
      projectId: task.projectId,
      itemType: "task",
      itemId: task.id,
      userId,
      body: input.body,
      replyToId: input.replyToId ?? null,
    },
  });
}
