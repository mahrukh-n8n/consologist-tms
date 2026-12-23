import {
  Prisma,
  type PrismaClient,
  type Task,
} from "@/generated/prisma/client";
import type {
  ArchiveTaskInput,
  BulkTaskActionInput,
  CreateTaskInput,
  UpdateTaskDetailsInput,
  UpdateTaskStatusInput,
} from "@/lib/tasks/schema";
import { TaskStatus } from "@/generated/prisma/enums";
import { assertProjectWrite } from "@/lib/projects/access";

type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

/**
 * Single gatekeeper for task creation. Used by GUI and MCP.
 * Enforces project/list/assignee/tag/date invariants and owns all writes.
 */
export async function gkCreateTask(
  tx: Tx,
  companyId: number,
  userId: number,
  input: CreateTaskInput,
): Promise<Task> {
  const project = await tx.project.findFirst({
    where: { id: input.projectId, group: { companyId } },
    select: { id: true },
  });
  if (!project) throw new Error("Project not found in this workspace.");
  await assertProjectWrite(tx, companyId, userId, input.projectId);

  const list = await tx.taskList.findFirst({
    where: { id: input.listId, projectId: input.projectId },
    select: { id: true },
  });
  if (!list) throw new Error("Task list does not belong to this project.");

  if (input.parentId) {
    const parent = await tx.task.findFirst({
      where: { id: input.parentId, projectId: input.projectId },
      select: { id: true },
    });
    if (!parent)
      throw new Error("Parent task does not belong to this project.");
  }

  if (
    input.startAt &&
    input.dueAt &&
    new Date(input.startAt) > new Date(input.dueAt)
  ) {
    throw new Error("Start date cannot be after the due date.");
  }

  const assigneeIds = [...new Set(input.assigneeIds)];
  if (input.customStatusId) {
    const status = await tx.customStatus.findFirst({
      where: { id: input.customStatusId, companyId, archived: false },
      select: { id: true },
    });
    if (!status) throw new Error("Custom status not found in this workspace.");
  }
  if (assigneeIds.length > 0) {
    const members = await tx.projectMember.findMany({
      where: { projectId: input.projectId, userId: { in: assigneeIds } },
      select: { userId: true },
    });
    if (members.length !== assigneeIds.length) {
      throw new Error("Every assignee must be a member of this project.");
    }
  }

  const last = await tx.task.findFirst({
    where: { listId: input.listId },
    orderBy: { order: "desc" },
    select: { order: true },
  });

  const task = await tx.task.create({
    data: {
      projectId: input.projectId,
      listId: input.listId,
      parentId: input.parentId ?? null,
      title: input.title,
      description: input.description,
      priority: input.priority,
      quadrant: input.quadrant ?? null,
      ...taskStatusFields(input.status),
      createdById: userId,
      customStatusId: input.customStatusId ?? null,
      startAt: input.startAt ? new Date(input.startAt) : null,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
      order: (last?.order ?? 0) + 1000,
    },
  });

  if (assigneeIds.length > 0) {
    await tx.taskAssignee.createMany({
      data: assigneeIds.map((assigneeId) => ({
        taskId: task.id,
        userId: assigneeId,
      })),
    });
  }

  const titles = [
    ...new Set(input.tags.map((tag) => tag.trim()).filter(Boolean)),
  ];
  for (const title of titles) {
    const tag = await tx.tag.upsert({
      where: { companyId_title: { companyId, title } },
      update: {},
      create: { companyId, title, ownerId: userId },
    });
    await tx.taskTag.create({ data: { taskId: task.id, tagId: tag.id } });
  }

  return task;
}

/** All built-in states can transition to one another. Closing preserves completion history and stamps it when absent. */
function taskStatusFields(
  status: TaskStatus,
  previous?: Pick<Task, "status" | "progress" | "completedAt">,
  progress?: number,
) {
  if (!Object.values(TaskStatus).includes(status))
    throw new Error("Invalid task status.");
  if (status === TaskStatus.CLOSED) {
    return {
      status,
      progress: progress ?? previous?.progress ?? 0,
      completedAt: previous?.completedAt ?? new Date(),
    };
  }
  const completed = status === TaskStatus.COMPLETED;
  const previousProgress = previous?.status === status ? previous.progress : 0;
  return {
    status,
    progress: progress ?? (completed ? 100 : previousProgress),
    completedAt: completed ? (previous?.completedAt ?? new Date()) : null,
  };
}

export async function gkUpdateTaskStatus(
  tx: Tx,
  companyId: number,
  actorId: number,
  input: UpdateTaskStatusInput,
): Promise<Task> {
  const task = await tx.task.findFirst({
    where: { id: input.taskId, project: { group: { companyId } } },
    select: {
      id: true,
      status: true,
      progress: true,
      completedAt: true,
      projectId: true,
    },
  });
  if (!task) throw new Error("Task not found in this workspace.");
  await assertProjectWrite(tx, companyId, actorId, task.projectId);

  const updated = await tx.task.update({
    where: { id: input.taskId },
    data: taskStatusFields(input.status, task),
  });

  await tx.auditLog.create({
    data: {
      companyId,
      userId: actorId,
      tableName: "tasks",
      recordId: task.id,
      action: "STATUS_CHANGE",
      oldValues: { status: task.status },
      newValues: { status: input.status },
      changedFields: ["status"],
    },
  });

  return updated;
}

/** Full task edit used by GUI list/board/table/detail and MCP. */
/**
 * Description-only update. Full-detail edits keep using gkUpdateTaskDetails.
 * Description is capped at the same limit as the full update schema.
 */
export async function gkUpdateTaskDescription(
  tx: Tx,
  companyId: number,
  actorId: number,
  input: { taskId: number; description: string },
): Promise<Task> {
  const task = await tx.task.findFirst({
    where: { id: input.taskId, project: { group: { companyId } } },
    select: { id: true, description: true, projectId: true },
  });
  if (!task) throw new Error("Task not found in this workspace.");
  await assertProjectWrite(tx, companyId, actorId, task.projectId);
  const description = input.description ?? "";
  if (description.length > 100_000)
    throw new Error("Description is limited to 100,000 characters.");

  const updated = await tx.task.update({
    where: { id: task.id },
    data: { description },
  });

  await tx.auditLog.create({
    data: {
      companyId,
      userId: actorId,
      tableName: "tasks",
      recordId: task.id,
      action: "UPDATE",
      oldValues: { description: task.description },
      newValues: { description },
      changedFields: ["description"],
    },
  });

  return updated;
}

export async function gkUpdateTaskDetails(
  tx: Tx,
  companyId: number,
  actorId: number,
  input: UpdateTaskDetailsInput,
): Promise<Task> {
  const task = await tx.task.findFirst({
    where: { id: input.taskId, project: { group: { companyId } } },
    select: {
      id: true,
      projectId: true,
      listId: true,
      parentId: true,
      status: true,
      progress: true,
      completedAt: true,
      title: true,
    },
  });
  if (!task) throw new Error("Task not found in this workspace.");
  await assertProjectWrite(tx, companyId, actorId, task.projectId);

  const project = await tx.project.findFirst({
    where: { id: input.projectId, group: { companyId } },
    select: { id: true },
  });
  if (!project) throw new Error("Project not found in this workspace.");
  await assertProjectWrite(tx, companyId, actorId, input.projectId);

  const list = await tx.taskList.findFirst({
    where: { id: input.listId, projectId: input.projectId, archived: false },
    select: { id: true },
  });
  if (!list) throw new Error("Task list does not belong to this project.");

  const assigneeIds = [...new Set(input.assigneeIds)];
  if (assigneeIds.length > 0) {
    const members = await tx.projectMember.findMany({
      where: { projectId: input.projectId, userId: { in: assigneeIds } },
      select: { userId: true },
    });
    if (members.length !== assigneeIds.length)
      throw new Error("Every assignee must be a member of the project.");
  }

  if (
    task.projectId !== input.projectId ||
    task.listId !== input.listId ||
    (input.parentId !== undefined && input.parentId !== task.parentId)
  ) {
    await gkBulkUpdateTasks(tx, companyId, actorId, {
      action: "move",
      taskIds: [task.id],
      listId: input.listId,
      parentId: input.parentId,
    });
  }

  if (input.customStatusId) {
    const status = await tx.customStatus.findFirst({
      where: { id: input.customStatusId, companyId, archived: false },
      select: { id: true },
    });
    if (!status) throw new Error("Custom status not found in this workspace.");
  }

  const dueAt = input.dueAt ? new Date(input.dueAt) : null;
  if (dueAt && Number.isNaN(dueAt.getTime()))
    throw new Error("A valid due date is required.");

  const updated = await tx.task.update({
    where: { id: task.id },
    data: {
      title: input.title,
      description: input.description,
      ...taskStatusFields(input.status, task, input.progress),
      priority: input.priority,
      quadrant: input.quadrant ?? null,
      dueAt,
      customStatusId: input.customStatusId ?? null,
    },
  });

  await tx.taskAssignee.deleteMany({ where: { taskId: task.id } });
  if (assigneeIds.length > 0) {
    await tx.taskAssignee.createMany({
      data: assigneeIds.map((userId) => ({ taskId: task.id, userId })),
    });
  }

  const titles = [
    ...new Set(input.tags.map((tag) => tag.trim()).filter(Boolean)),
  ];
  const existing = await tx.taskTag.findMany({
    where: { taskId: task.id },
    include: { tag: true },
  });
  const keep = new Set(titles.map((title) => title.toLowerCase()));
  const toRemove = existing
    .filter((link) => !keep.has(link.tag.title.toLowerCase()))
    .map((link) => link.tagId);
  if (toRemove.length > 0)
    await tx.taskTag.deleteMany({
      where: { taskId: task.id, tagId: { in: toRemove } },
    });
  for (const title of titles) {
    const tag = await tx.tag.upsert({
      where: { companyId_title: { companyId, title } },
      update: {},
      create: { companyId, title, ownerId: actorId },
    });
    await tx.taskTag.upsert({
      where: { taskId_tagId: { taskId: task.id, tagId: tag.id } },
      update: {},
      create: { taskId: task.id, tagId: tag.id },
    });
  }

  await tx.auditLog.create({
    data: {
      companyId,
      userId: actorId,
      tableName: "tasks",
      recordId: task.id,
      action: "UPDATE",
      oldValues: {
        title: task.title,
        status: task.status,
        projectId: task.projectId,
        listId: task.listId,
      },
      newValues: {
        title: updated.title,
        status: updated.status,
        projectId: updated.projectId,
        listId: updated.listId,
      },
      changedFields: [
        "title",
        "description",
        "status",
        "priority",
        "dueAt",
        "customStatusId",
        "assignees",
        "tags",
        "projectId",
        "listId",
      ],
    },
  });

  return updated;
}

/** Archive or restore a task and its whole subtask subtree. */
export async function gkSetTaskArchived(
  tx: Tx,
  companyId: number,
  actorId: number,
  input: ArchiveTaskInput,
): Promise<{ updated: number }> {
  const task = await tx.task.findFirst({
    where: { id: input.taskId, project: { group: { companyId } } },
    select: { id: true, projectId: true },
  });
  if (!task) throw new Error("Task not found in this workspace.");
  await assertProjectWrite(tx, companyId, actorId, task.projectId);

  const ids = new Set<number>([task.id]);
  let frontier = [task.id];
  while (frontier.length > 0) {
    const children = await tx.task.findMany({
      where: { parentId: { in: frontier } },
      select: { id: true },
    });
    frontier = children.map((child) => child.id).filter((id) => !ids.has(id));
    for (const id of frontier) ids.add(id);
  }

  await tx.task.updateMany({
    where: { id: { in: [...ids] } },
    data: { archivedAt: input.archived ? new Date() : null },
  });
  await tx.auditLog.create({
    data: {
      companyId,
      userId: actorId,
      tableName: "tasks",
      recordId: task.id,
      action: input.archived ? "ARCHIVE" : "RESTORE",
      newValues: { archived: input.archived, taskIds: [...ids] },
    },
  });
  return { updated: ids.size };
}

/** Collect a task plus every descendant id. */
async function collectSubtreeIds(
  tx: Tx,
  roots: number[],
): Promise<Set<number>> {
  const ids = new Set<number>(roots);
  let frontier = [...roots];
  while (frontier.length > 0) {
    const children = await tx.task.findMany({
      where: { parentId: { in: frontier } },
      select: { id: true },
    });
    frontier = children.map((child) => child.id).filter((id) => !ids.has(id));
    for (const id of frontier) ids.add(id);
  }
  return ids;
}

/**
 * Bulk archive / unarchive / move. Used by the GUI selection bar and MCP.
 * Every task must be visible to the actor; moves validate list, parent and cycles.
 */
export async function gkBulkUpdateTasks(
  tx: Tx,
  companyId: number,
  actorId: number,
  input: BulkTaskActionInput,
): Promise<{ updated: number }> {
  const ids = [...new Set(input.taskIds)];
  const tasks = await tx.task.findMany({
    where: { id: { in: ids }, project: { group: { companyId } } },
    select: { id: true, projectId: true, listId: true, parentId: true },
  });
  if (tasks.length !== ids.length)
    throw new Error("Some selected tasks were not found in this workspace.");
  for (const projectId of new Set(tasks.map((task) => task.projectId))) {
    await assertProjectWrite(tx, companyId, actorId, projectId);
  }

  if (input.action === "archive" || input.action === "unarchive") {
    const subtree = await collectSubtreeIds(tx, ids);
    await tx.task.updateMany({
      where: { id: { in: [...subtree] } },
      data: { archivedAt: input.action === "archive" ? new Date() : null },
    });
    await tx.auditLog.create({
      data: {
        companyId,
        userId: actorId,
        tableName: "tasks",
        recordId: ids[0] ?? 0,
        action: input.action === "archive" ? "BULK_ARCHIVE" : "BULK_RESTORE",
        newValues: { taskIds: ids, affected: [...subtree] },
      },
    });
    return { updated: subtree.size };
  }

  // move
  if (!input.listId && input.parentId === undefined)
    throw new Error("Choose a target list or parent task.");
  const destination = input.listId
    ? await tx.taskList.findFirst({
        where: {
          id: input.listId,
          archived: false,
          project: { archivedAt: null, group: { companyId } },
        },
        select: { id: true, projectId: true },
      })
    : null;
  if (input.listId && !destination)
    throw new Error("Choose an active destination list in this workspace.");
  if (destination)
    await assertProjectWrite(tx, companyId, actorId, destination.projectId);

  if (input.parentId) {
    const parent = await tx.task.findFirst({
      where: {
        id: input.parentId,
        archivedAt: null,
        project: { group: { companyId } },
      },
      select: { projectId: true },
    });
    if (
      !parent ||
      tasks.some(
        (task) =>
          (destination?.projectId ?? task.projectId) !== parent.projectId,
      )
    ) {
      throw new Error(
        "Parent task must be an active task in the destination project.",
      );
    }
    const visited = new Set(ids);
    let cursor: number | null = input.parentId;
    while (cursor !== null) {
      if (visited.has(cursor))
        throw new Error("Cannot move a task under itself or its own subtask.");
      visited.add(cursor);
      const row: { parentId: number | null } | null = await tx.task.findUnique({
        where: { id: cursor },
        select: { parentId: true },
      });
      cursor = row?.parentId ?? null;
    }
  }

  let updated = ids.length;
  if (destination) {
    const crossing = tasks.filter(
      (task) => task.projectId !== destination.projectId,
    );
    if (crossing.length) {
      const count = await transferTaskTrees(tx, crossing, destination);
      updated += count - crossing.length;
    }
    const localIds = tasks
      .filter((task) => task.projectId === destination.projectId)
      .map((task) => task.id);
    if (localIds.length)
      await tx.task.updateMany({
        where: { id: { in: localIds } },
        data: { listId: destination.id },
      });
  }
  if (input.parentId !== undefined)
    await tx.task.updateMany({
      where: { id: { in: ids } },
      data: { parentId: input.parentId },
    });
  await tx.auditLog.create({
    data: {
      companyId,
      userId: actorId,
      tableName: "tasks",
      recordId: ids[0] ?? 0,
      action: "BULK_MOVE",
      oldValues: { selected: tasks },
      newValues: {
        taskIds: ids,
        updated,
        listId: destination?.id,
        projectId: destination?.projectId,
        parentId: input.parentId,
      },
    },
  });
  return { updated };
}

/** Transfer whole same-project subtrees, including archived descendants.
 * UNION deduplicates overlapping selections. Only the affected count leaves PostgreSQL.
 */
async function transferTaskTrees(
  tx: Tx,
  roots: { id: number; projectId: number }[],
  destination: { id: number; projectId: number },
): Promise<number> {
  const projectId = destination.projectId;
  const [result] = await tx.$queryRaw<{ count: number }[]>(Prisma.sql`
    WITH RECURSIVE tree(id, source) AS (
      SELECT id, project_id FROM tasks WHERE (id, project_id) IN (
        ${Prisma.join(roots.map((root) => Prisma.sql`(${root.id}::int, ${root.projectId}::int)`))}
      )
      UNION
      SELECT child.id, child.project_id FROM tasks child
      JOIN tree ON child.parent_id = tree.id AND child.project_id = tree.source
    ), moved AS (
      UPDATE tasks t SET project_id = ${projectId}, list_id = ${destination.id},
        parent_id = CASE WHEN t.parent_id IN (SELECT id FROM tree) THEN t.parent_id END,
        updated_at = CURRENT_TIMESTAMP
      FROM tree WHERE t.id = tree.id RETURNING t.id
    ), comments_moved AS (
      UPDATE comments c SET project_id = ${projectId} FROM tree
      WHERE c.item_type = 'task' AND c.item_id = tree.id AND c.project_id = tree.source
    ), files_moved AS (
      UPDATE files f SET project_id = ${projectId}, folder_id = NULL FROM tree
      WHERE f.item_type = 'task' AND f.item_id = tree.id AND f.project_id = tree.source
    ), time_moved AS (
      UPDATE time_records r SET project_id = ${projectId} FROM tree
      WHERE r.link_item_type = 'task' AND r.link_item_id = tree.id AND r.project_id = tree.source
    ), obsolete_assignments AS (
      DELETE FROM task_assignees a USING tree WHERE a.task_id = tree.id AND NOT EXISTS (
        SELECT 1 FROM project_members m WHERE m.project_id = ${projectId} AND m.user_id = a.user_id
      )
    )
    SELECT count(*)::int AS count FROM moved
  `);
  if (!result) throw new Error("The task transfer returned no result.");
  return result.count;
}
