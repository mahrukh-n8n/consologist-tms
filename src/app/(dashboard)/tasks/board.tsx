"use client";

import { TASK_STATUS_OPTIONS } from "@/lib/tasks/status";
import {
  InlineAssignees,
  InlineDue,
  InlinePriority,
  InlineQuadrant,
  InlineStatus,
  InlineTags,
  InlineTitle,
  type InlineTask,
} from "./task-inline";
import { presentTask, type TaskWithRelations } from "@/lib/tasks/query";
import type { TaskProjectOption } from "./task-editor";

const COLUMN_BORDERS = {
  NO_PROGRESS: "border-t-slate-400",
  IN_PROGRESS: "border-t-amber-400",
  COMPLETED: "border-t-emerald-400",
  CLOSED: "border-t-purple-400",
};

function toInline(
  task: TaskWithRelations,
  parentTitles: Record<string, string>,
): InlineTask {
  const row = presentTask(task);
  return {
    id: row.id,
    projectId: task.projectId,
    listId: task.listId,
    title: row.title,
    status: row.status,
    priority: row.priority,
    quadrant: row.quadrant,
    dueAt: row.dueAt,
    progress: task.progress,
    customStatusId: task.customStatusId ?? null,
    assigneeIds: row.assignees.map((assignee) => assignee.id),
    tags: row.tags.map((tag) => tag.title),
    parentId: row.parentId,
    parentTitle: row.parentId ? parentTitles[String(row.parentId)] : undefined,
    subtaskCount: row.subtaskCount,
  };
}

export function TaskBoard({
  tasks,
  projects,
  parentTitles,
  includeClosed,
}: {
  includeClosed: boolean;
  tasks: TaskWithRelations[];
  projects: TaskProjectOption[];
  parentTitles: Record<string, string>;
}) {
  const rows = tasks.map((task) => ({
    inline: toInline(task, parentTitles),
    task,
  }));
  return (
    <div
      className={
        includeClosed
          ? "grid gap-4 md:grid-cols-2 2xl:grid-cols-4"
          : "grid gap-4 lg:grid-cols-3"
      }
    >
      {TASK_STATUS_OPTIONS.filter(
        (column) => includeClosed || column.value !== "CLOSED",
      ).map((column) => {
        const items = rows.filter(
          (entry) => entry.inline.status === column.value,
        );
        return (
          <section
            key={column.value}
            className={`block-card border-t-4 ${COLUMN_BORDERS[column.value]} p-3`}
          >
            <header className="mb-3 flex items-center justify-between px-1">
              <h2 className="text-sm font-extrabold uppercase tracking-wide">
                {column.label}
              </h2>
              <span className="chip chip-paper">{items.length}</span>
            </header>
            <div className="space-y-2">
              {items.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  Nothing here.
                </p>
              ) : (
                items.map(({ inline, task }) => {
                  const members =
                    projects.find((project) => project.id === inline.projectId)
                      ?.members ?? [];
                  return (
                    <article
                      key={task.id}
                      className="space-y-2 rounded-xl border border-border bg-card p-3 shadow-sm"
                    >
                      <InlineTitle task={inline} />
                      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
                        <InlineStatus task={inline} />
                        <InlinePriority task={inline} />
                        <InlineDue task={inline} />
                        <InlineAssignees task={inline} members={members} />
                        <InlineQuadrant task={inline} />
                      </div>
                      <InlineTags task={inline} />
                    </article>
                  );
                })
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
