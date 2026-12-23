import type { PrismaClient } from "@/generated/prisma/client";
import { OPEN_TASK_STATUS_FILTER } from "@/lib/tasks/status";
import {
  sendDailyDigestEmail,
  sendTaskCommentEmail,
  sendTaskDueSoonEmail,
  sendTaskMentionEmail,
  sendTaskOverdueEmail,
} from "@/lib/email/alerts";
import {
  canSeeAllProjects,
  projectVisibilityWhere,
} from "@/lib/projects/access";

type Db = PrismaClient;

export const DUE_SOON_WINDOW_MS = 24 * 60 * 60 * 1000;

type Assignee = { id: number; email: string; fullName: string };

/**
 * Task mail follows the same project visibility gate as the GUI: workspace
 * admins see every project, everyone else only projects they belong to.
 */
async function canSeeTaskProject(
  db: Db,
  companyId: number,
  userId: number,
  members: { userId: number }[],
): Promise<boolean> {
  if (members.some((member) => member.userId === userId)) return true;
  return canSeeAllProjects(db, userId, companyId);
}

async function preferences(db: Db, userId: number, companyId: number) {
  const row = await db.emailAlertPreference.findUnique({
    where: { userId_companyId: { userId, companyId } },
  });
  return {
    dueSoon: row?.dueSoon ?? true,
    overdue: row?.overdue ?? true,
    comment: row?.comment ?? true,
    mention: row?.mention ?? true,
    digest: row?.digest ?? true,
  };
}

const MAX_ATTEMPTS = 5;
const RETRY_BACKOFF_MS = 5 * 60 * 1000;

/** Claim a dedupe key for delivery. Reclaims FAILED rows after backoff. */
async function claim(
  db: Db,
  input: {
    companyId: number;
    userId: number;
    taskId: number | null;
    kind: string;
    dedupeKey: string;
  },
): Promise<boolean> {
  try {
    await db.emailAlert.create({ data: { ...input, status: "PENDING" } });
    return true;
  } catch (error) {
    if (
      !(
        typeof error === "object" &&
        error &&
        "code" in error &&
        error.code === "P2002"
      )
    )
      throw error;
    const existing = await db.emailAlert.findUnique({
      where: { dedupeKey: input.dedupeKey },
    });
    if (
      !existing ||
      existing.status === "SENT" ||
      existing.status === "PENDING"
    )
      return false;
    if (existing.attempts >= MAX_ATTEMPTS) return false;
    const cutoff = new Date(
      Date.now() - RETRY_BACKOFF_MS * Math.max(1, existing.attempts),
    );
    if (existing.lastAttemptAt && existing.lastAttemptAt > cutoff) return false;
    const updated = await db.emailAlert.updateMany({
      where: { id: existing.id, status: "FAILED", attempts: existing.attempts },
      data: { status: "PENDING" },
    });
    return updated.count === 1;
  }
}

async function deliver(
  db: Db,
  key: {
    companyId: number;
    userId: number;
    taskId: number | null;
    kind: string;
    dedupeKey: string;
  },
  send: () => Promise<void>,
): Promise<boolean> {
  if (!(await claim(db, key))) return false;
  try {
    await send();
    await db.emailAlert.update({
      where: { dedupeKey: key.dedupeKey },
      data: {
        status: "SENT",
        lastAttemptAt: new Date(),
        lastError: null,
        attempts: { increment: 1 },
      },
    });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(
      `Email alert ${key.kind} failed for user ${key.userId}:`,
      error,
    );
    await db.emailAlert
      .update({
        where: { dedupeKey: key.dedupeKey },
        data: {
          status: "FAILED",
          lastError: message.slice(0, 500),
          lastAttemptAt: new Date(),
          attempts: { increment: 1 },
        },
      })
      .catch(() => undefined);
    return false;
  }
}

const MENTION_RE = /@([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

/**
 * Comment + mention alerts. Recipients are always current assignees.
 * Mentioned assignees get the mention alert; other assignees get the comment alert.
 */
export async function notifyTaskComment(
  db: Db,
  commentId: number,
): Promise<void> {
  const comment = await db.comment.findUnique({
    where: { id: commentId },
    select: {
      id: true,
      itemId: true,
      itemType: true,
      userId: true,
      body: true,
    },
  });
  if (!comment || comment.itemType !== "task") return;

  const task = await db.task.findUnique({
    where: { id: comment.itemId },
    select: {
      id: true,
      title: true,
      project: {
        select: {
          name: true,
          group: { select: { companyId: true } },
          members: { select: { userId: true } },
        },
      },
      assignees: {
        select: { user: { select: { id: true, email: true, fullName: true } } },
      },
    },
  });
  if (!task) return;

  const companyId = task.project.group.companyId;
  const assignees: Assignee[] = task.assignees.map((a) => a.user);
  if (assignees.length === 0) return;

  const actor = await db.user.findUnique({
    where: { id: comment.userId },
    select: { fullName: true },
  });
  const mentionedEmails = new Set(
    [...comment.body.matchAll(MENTION_RE)].map((m) => m[1]!.toLowerCase()),
  );
  const mentionedUsers = mentionedEmails.size
    ? await db.user.findMany({
        where: {
          OR: [...mentionedEmails].map((email) => ({
            email: { equals: email, mode: "insensitive" as const },
          })),
        },
        select: { id: true, email: true, fullName: true },
      })
    : [];

  for (const user of mentionedUsers) {
    if (user.id === comment.userId) continue;
    if (
      !(await canSeeTaskProject(db, companyId, user.id, task.project.members))
    )
      continue;
    const prefs = await preferences(db, user.id, companyId);
    if (!prefs.mention) continue;
    // The daily diary carries today's mentions when enabled.
    if (prefs.digest) continue;
    await deliver(
      db,
      {
        companyId,
        userId: user.id,
        taskId: task.id,
        kind: "mention",
        dedupeKey: `mention:${commentId}:${user.id}`,
      },
      () =>
        sendTaskMentionEmail({
          to: user.email,
          recipientName: user.fullName,
          taskTitle: task.title,
          projectName: task.project.name,
          taskId: task.id,
          actorName: actor?.fullName,
          detail: comment.body,
        }),
    );
  }

  for (const user of assignees) {
    if (user.id === comment.userId) continue;
    if (
      !(await canSeeTaskProject(db, companyId, user.id, task.project.members))
    )
      continue;
    if (mentionedEmails.has(user.email.toLowerCase())) continue;
    const prefs = await preferences(db, user.id, companyId);
    if (!prefs.comment) continue;
    await deliver(
      db,
      {
        companyId,
        userId: user.id,
        taskId: task.id,
        kind: "comment",
        dedupeKey: `comment:${commentId}:${user.id}`,
      },
      () =>
        sendTaskCommentEmail({
          to: user.email,
          recipientName: user.fullName,
          taskTitle: task.title,
          projectName: task.project.name,
          taskId: task.id,
          actorName: actor?.fullName,
          detail: comment.body,
        }),
    );
  }
}

export type DueAlertRun = { dueSoon: number; overdue: number; scanned: number };

/** Due-soon and overdue alerts. Recipients are current assignees; dedupe prevents repeats. */
export async function runDueAlerts(
  db: Db,
  now = new Date(),
): Promise<DueAlertRun> {
  const soonCutoff = new Date(now.getTime() + DUE_SOON_WINDOW_MS);
  let dueSoon = 0;
  let overdue = 0;
  let scanned = 0;
  let cursorId: number | undefined;

  while (true) {
    const tasks = await db.task.findMany({
      where: {
        status: OPEN_TASK_STATUS_FILTER,
        // Archived tasks, archived lists and archived projects are not chased.
        archivedAt: null,
        list: { archived: false },
        project: { archivedAt: null },
        dueAt: { not: null, lte: soonCutoff },
        assignees: { some: {} },
      },
      select: {
        id: true,
        title: true,
        dueAt: true,
        project: {
          select: {
            name: true,
            group: { select: { companyId: true } },
            members: { select: { userId: true } },
          },
        },
        assignees: {
          select: {
            user: { select: { id: true, email: true, fullName: true } },
          },
        },
      },
      orderBy: { id: "asc" },
      take: 200,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    });
    if (tasks.length === 0) break;
    scanned += tasks.length;

    for (const task of tasks) {
      if (!task.dueAt) continue;
      const companyId = task.project.group.companyId;
      const overdueNow = task.dueAt.getTime() < now.getTime();
      const kind = overdueNow ? "overdue" : "due-soon";
      const dueKey = task.dueAt.toISOString();

      for (const { user } of task.assignees) {
        if (
          !(await canSeeTaskProject(
            db,
            companyId,
            user.id,
            task.project.members,
          ))
        )
          continue;
        const prefs = await preferences(db, user.id, companyId);
        // When the daily diary is on, it carries due-soon/overdue instead of per-task mail.
        if (prefs.digest) continue;
        if (overdueNow ? !prefs.overdue : !prefs.dueSoon) continue;

        const sent = await deliver(
          db,
          {
            companyId,
            userId: user.id,
            taskId: task.id,
            kind,
            dedupeKey: `${kind}:${task.id}:${user.id}:${dueKey}`,
          },
          () =>
            overdueNow
              ? sendTaskOverdueEmail({
                  to: user.email,
                  recipientName: user.fullName,
                  taskTitle: task.title,
                  projectName: task.project.name,
                  taskId: task.id,
                  dueAt: task.dueAt,
                })
              : sendTaskDueSoonEmail({
                  to: user.email,
                  recipientName: user.fullName,
                  taskTitle: task.title,
                  projectName: task.project.name,
                  taskId: task.id,
                  dueAt: task.dueAt,
                }),
        );
        if (sent) {
          if (overdueNow) overdue++;
          else dueSoon++;
        }
      }
    }

    cursorId = tasks[tasks.length - 1]!.id;
    if (tasks.length < 200) break;
  }

  return { dueSoon, overdue, scanned };
}

export type DailyDigestRun = { sent: number; skipped: number; scanned: number };

/**
 * Daily diary: one email per member per company per calendar day (UTC) with
 * overdue, due-soon and the rest of their assigned open tasks. Deduped by date.
 * "Open" means any workflow status except CLOSED, not archived, and in an
 * active task list and project. Custom statuses are labels and never close a task;
 * deleted tasks are hard-deleted through the audited path and cannot appear.
 */
export async function runDailyDigests(
  db: Db,
  now = new Date(),
): Promise<DailyDigestRun> {
  const date = now.toISOString().slice(0, 10);
  const soonCutoff = new Date(now.getTime() + DUE_SOON_WINDOW_MS);
  const members = await db.userCompanyRole.findMany({
    select: {
      userId: true,
      companyId: true,
      user: { select: { email: true, fullName: true } },
      company: { select: { name: true } },
    },
  });

  let sent = 0;
  let skipped = 0;
  let scanned = 0;

  for (const member of members) {
    const seeAll = await canSeeAllProjects(db, member.userId, member.companyId);
    const prefs = await preferences(db, member.userId, member.companyId);
    if (!prefs.digest) {
      skipped += 1;
      continue;
    }

    const mentionSince = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const [tasks, mentions] = await Promise.all([
      db.task.findMany({
        where: {
          archivedAt: null,
          status: OPEN_TASK_STATUS_FILTER,
          assignees: { some: { userId: member.userId } },
          project: {
            ...projectVisibilityWhere(member.companyId, member.userId, seeAll),
            archivedAt: null,
          },
          list: { archived: false },
        },
        select: {
          id: true,
          title: true,
          dueAt: true,
          project: { select: { name: true } },
        },
        orderBy: { dueAt: "asc" },
        take: 200,
      }),
      prefs.mention
        ? db.comment.findMany({
            where: {
              project: projectVisibilityWhere(
                member.companyId,
                member.userId,
                seeAll,
              ),
              itemType: "task",
              userId: { not: member.userId },
              createdAt: { gte: mentionSince, lte: now },
              body: {
                contains: `@${member.user.email}`,
                mode: "insensitive",
              },
            },
            select: {
              id: true,
              itemId: true,
              body: true,
              user: { select: { fullName: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 20,
          })
        : Promise.resolve([]),
    ]);
    const mentionTasks = mentions.length
      ? await db.task.findMany({
          where: {
            id: { in: [...new Set(mentions.map((comment) => comment.itemId))] },
            project: projectVisibilityWhere(
              member.companyId,
              member.userId,
              seeAll,
            ),
          },
          select: {
            id: true,
            title: true,
            project: { select: { name: true } },
          },
        })
      : [];
    const mentionTaskById = new Map(
      mentionTasks.map((task) => [task.id, task]),
    );
    const mentionRows = mentions.flatMap((comment) => {
      const task = mentionTaskById.get(comment.itemId);
      if (!task) return [];
      return [
        {
          taskId: task.id,
          taskTitle: task.title,
          projectName: task.project.name,
          actorName: comment.user.fullName ?? "Someone",
          body: comment.body.slice(0, 300),
        },
      ];
    });
    scanned += tasks.length;
    if (tasks.length === 0 && mentionRows.length === 0) {
      skipped += 1;
      continue;
    }

    const overdue: {
      title: string;
      projectName: string;
      dueAt: Date | null;
    }[] = [];
    const dueSoon: {
      title: string;
      projectName: string;
      dueAt: Date | null;
    }[] = [];
    const assigned: {
      title: string;
      projectName: string;
      dueAt: Date | null;
    }[] = [];
    for (const task of tasks) {
      const row = {
        title: task.title,
        projectName: task.project.name,
        dueAt: task.dueAt,
      };
      if (task.dueAt && task.dueAt.getTime() < now.getTime()) overdue.push(row);
      else if (task.dueAt && task.dueAt.getTime() <= soonCutoff.getTime())
        dueSoon.push(row);
      else assigned.push(row);
    }

    const ok = await deliver(
      db,
      {
        companyId: member.companyId,
        userId: member.userId,
        taskId: null,
        kind: "daily-digest",
        dedupeKey: `daily-digest:${member.companyId}:${member.userId}:${date}`,
      },
      () =>
        sendDailyDigestEmail({
          to: member.user.email,
          recipientName: member.user.fullName ?? member.user.email,
          companyName: member.company.name,
          overdue: overdue.slice(0, 20),
          dueSoon: dueSoon.slice(0, 20),
          assigned: assigned.slice(0, 20),
          mentions: mentionRows.slice(0, 20),
          total: tasks.length,
          date,
        }),
    );
    if (ok) sent += 1;
    else skipped += 1;
  }

  return { sent, skipped, scanned };
}
