"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  CircleHelp,
  ExternalLink,
  ListChecks,
  Trash2,
} from "lucide-react";
import { presentTask, type TaskWithRelations } from "@/lib/tasks/query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { notify } from "@/lib/notifications/client";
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
import type { TaskProjectOption } from "./task-editor";
import { bulkDeleteTasksAction, bulkTaskAction } from "./actions";

export type TaskGroup = {
  listId: number;
  listName: string;
  projectName: string;
  tasks: TaskWithRelations[];
};

function toInline(
  task: TaskWithRelations,
  parentTitles: Record<string, string>,
  depth: number,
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
    parentTitle:
      row.parentId && depth === 0
        ? parentTitles[String(row.parentId)]
        : undefined,
    subtaskCount: row.subtaskCount,
    depth,
  };
}

/**
 * Order a group as a tree: each parent is immediately followed by its subtasks,
 * indented by depth. Children whose parent lives in another list stay top-level
 * and show the parent title instead.
 */
function buildRows(
  tasks: TaskWithRelations[],
): { task: TaskWithRelations; depth: number }[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const children = new Map<number, TaskWithRelations[]>();
  const roots: TaskWithRelations[] = [];
  for (const task of tasks) {
    if (task.parentId && task.parentId !== task.id && byId.has(task.parentId)) {
      const bucket = children.get(task.parentId) ?? [];
      bucket.push(task);
      children.set(task.parentId, bucket);
    } else {
      roots.push(task);
    }
  }

  const rows: { task: TaskWithRelations; depth: number }[] = [];
  const seen = new Set<number>();
  const walk = (task: TaskWithRelations, depth: number) => {
    if (seen.has(task.id)) return;
    seen.add(task.id);
    rows.push({ task, depth });
    for (const child of children.get(task.id) ?? []) walk(child, depth + 1);
  };
  for (const root of roots) walk(root, 0);
  for (const task of tasks) if (!seen.has(task.id)) walk(task, 0);
  return rows;
}

export function TaskListView({
  groups,
  includeClosed,
  projects,
  parentTitles,
}: {
  groups: TaskGroup[];
  includeClosed: boolean;
  projects: TaskProjectOption[];
  parentTitles: Record<string, string>;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [dragId, setDragId] = useState<number | null>(null);
  const [moveListId, setMoveListId] = useState("");
  const [moveParentId, setMoveParentId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const toggle = (id: number) => {
    setMoveParentId("");
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  async function runBulk(payload: Record<string, unknown>, label: string) {
    setBusy(true);
    try {
      const data = new FormData();
      data.set("payload", JSON.stringify(payload));
      const result = await bulkTaskAction({ success: false }, data);
      if (result.error)
        notify.error(`${label} failed`, result.error, "task-bulk");
      else {
        notify.success(
          label,
          `${result.updated ?? 0} task(s) updated.`,
          "task-bulk",
        );
        setSelected(new Set());
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function deleteSelected() {
    if (selected.size === 0) return;
    setBusy(true);
    try {
      const data = new FormData();
      data.set("taskIds", JSON.stringify([...selected]));
      data.set("reason", reason);
      const result = await bulkDeleteTasksAction({ success: false }, data);
      if (result.error)
        notify.error("Delete failed", result.error, "task-bulk-delete");
      else {
        notify.success(
          "Tasks deleted",
          `${result.updated ?? 0} task(s) deleted with an audit snapshot.`,
          "task-bulk-delete",
        );
        setSelected(new Set());
        setReason("");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  function dragStart(event: React.DragEvent, taskId: number) {
    setDragId(taskId);
    event.dataTransfer.setData("text/plain", String(taskId));
    event.dataTransfer.effectAllowed = "move";
  }

  function dropOnList(event: React.DragEvent, listId: number) {
    event.preventDefault();
    const taskId = Number(event.dataTransfer.getData("text/plain")) || dragId;
    setDragId(null);
    if (!taskId) return;
    void runBulk({ taskIds: [taskId], action: "move", listId }, "Task moved");
  }

  function dropOnTask(event: React.DragEvent, parentId: number) {
    event.preventDefault();
    event.stopPropagation();
    const taskId = Number(event.dataTransfer.getData("text/plain")) || dragId;
    setDragId(null);
    if (!taskId || taskId === parentId) return;
    void runBulk(
      { taskIds: [taskId], action: "move", parentId },
      "Subtask moved",
    );
  }

  const selectedIds = [...selected];
  const destinations = projects.flatMap((project) =>
    project.lists.map((list) => ({
      value: String(list.id),
      label: `${project.name} / ${list.name}`,
      projectId: project.id,
    })),
  );
  const target = destinations.find((option) => option.value === moveListId);
  const crossesProject =
    target &&
    groups.some((group) =>
      group.tasks.some(
        (task) => selected.has(task.id) && task.projectId !== target.projectId,
      ),
    );

  return (
    <div className="space-y-4">
      {selectedIds.length > 0 ? (
        <div id="task-selection" tabIndex={-1} className="block-card grid scroll-mt-24 grid-cols-2 items-center gap-2 p-3 sm:flex sm:flex-wrap max-sm:[&>button]:px-1">
          <span className="chip chip-purple justify-self-start">
            {selectedIds.length} selected
          </span>
          <Button
            size="sm"
            className="justify-self-end"
            variant="ghost"
            onClick={() => setSelected(new Set())}
          >
            Clear
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              runBulk(
                { taskIds: selectedIds, action: "archive" },
                "Tasks archived",
              )
            }
          >
            <Archive className="size-3.5" /> Archive
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              runBulk(
                { taskIds: selectedIds, action: "unarchive" },
                "Tasks restored",
              )
            }
          >
            <ArchiveRestore className="size-3.5" /> Unarchive
          </Button>
          <div className="col-span-full flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <SearchableSelect
              compact
              className="min-w-0 basis-full sm:w-44 sm:flex-none"
              placeholder="Destination project / list"
              id="bulk-move-list"
              value={moveListId}
              onChange={setMoveListId}
              options={destinations}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !moveListId}
              onClick={() =>
                runBulk(
                  {
                    taskIds: selectedIds,
                    action: "move",
                    listId: Number(moveListId),
                  },
                  "Tasks moved",
                )
              }
            >
              Move
            </Button>
            <Link
              href="/htmldocs/index.html#task-moves"
              aria-label="Help moving tasks"
              title="Help moving tasks"
            >
              <CircleHelp className="size-4" />
            </Link>
          </div>
          {crossesProject && (
            <p className="col-span-full basis-full text-xs text-muted-foreground">
              Subtasks move too. Only destination project members stay assigned.
            </p>
          )}
          {selectedIds.length === 1 && (
            <div className="col-span-full flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <SearchableSelect
                compact
                className="min-w-0 basis-full sm:w-44 sm:flex-none"
                id="bulk-move-parent"
                placeholder="Parent on this page"
                value={moveParentId}
                onChange={setMoveParentId}
                options={groups.flatMap((group) => group.tasks
                  .filter((task) => !selected.has(task.id))
                  .map((task) => ({
                    value: String(task.id),
                    label: `#${task.id} ${task.title} · ${group.projectName} / ${group.listName}`,
                  })))}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !moveParentId || selected.has(Number(moveParentId))}
                onClick={() => runBulk(
                  { taskIds: selectedIds, action: "move", parentId: Number(moveParentId) },
                  "Subtask moved",
                )}
              >
                Set parent
              </Button>
            </div>
          )}
          <Button
            size="sm"
            variant="outline"
            className="col-span-full"
            disabled={busy}
            onClick={() =>
              runBulk(
                { taskIds: selectedIds, action: "move", parentId: null },
                "Parent cleared",
              )
            }
          >
            Detach parent
          </Button>
          <div className="col-span-full flex w-full items-center gap-2 sm:w-auto">
            <Input
              compact
              className="min-w-0 flex-1 sm:w-36 sm:flex-none"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Delete reason"
              aria-label="Delete reason"
            />
            <Button
              size="sm"
              variant="destructive"
              disabled={busy || !reason.trim()}
              onClick={deleteSelected}
            >
              <Trash2 className="size-3.5" /> Delete
            </Button>
          </div>
        </div>
      ) : null}

      {groups.map((group) => {
        const members =
          projects.find((project) => project.name === group.projectName)
            ?.members ?? [];
        const rows = buildRows(group.tasks);
        return (
          <section
            key={group.listId}
            className="space-y-2 rounded-xl"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => dropOnList(event, group.listId)}
          >
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="eyebrow text-muted-foreground">
                  {group.projectName}
                </p>
                <h3 className="flex items-center gap-2 font-heading text-lg font-extrabold uppercase">
                  <ListChecks className="size-4 text-primary" />{" "}
                  {group.listName}
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Select tasks to move them<span className="hidden lg:inline">, or drop one here</span>. Select one task
                  to set its parent.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="chip chip-paper">
                  {group.tasks.length} tasks
                </span>
                <Link
                  href={`/tasks?listId=${group.listId}${includeClosed ? "&includeClosed=1" : ""}`}
                  className="text-[11px] font-bold uppercase text-primary underline"
                >
                  Open list
                </Link>
              </div>
            </div>

            {group.tasks.length === 0 ? null : (
              <>
                {/* Mobile cards */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:hidden">
                  {rows.map(({ task, depth }) => {
                    const inline = toInline(task, parentTitles, depth);
                    return (
                      <article
                        key={task.id}
                        className="block-card space-y-2 p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
                            <input
                              type="checkbox"
                              checked={selected.has(task.id)}
                              onChange={() => toggle(task.id)}
                              aria-label={`Select ${task.title}`}
                            />
                            Select
                          </label>
                          {selected.has(task.id) && (
                            <a href="#task-selection" className="inline-flex min-h-11 items-center text-sm font-bold underline">
                              Actions ({selectedIds.length})
                            </a>
                          )}
                        </div>
                        <InlineTitle task={inline} scope="m" />
                        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2 text-xs [&>div]:space-y-1">
                          <div>
                            <p className="eyebrow text-muted-foreground">
                              Status
                            </p>
                            <InlineStatus task={inline} scope="m" />
                          </div>
                          <div>
                            <p className="eyebrow text-muted-foreground">
                              Priority
                            </p>
                            <InlinePriority task={inline} scope="m" />
                          </div>
                          <div>
                            <p className="eyebrow text-muted-foreground">Due</p>
                            <InlineDue task={inline} scope="m" />
                          </div>
                          <div>
                            <p className="eyebrow text-muted-foreground">
                              Assignees
                            </p>
                            <InlineAssignees task={inline} members={members} scope="m" />
                          </div>
                          <div>
                            <p className="eyebrow text-muted-foreground">
                              Quadrant
                            </p>
                            <InlineQuadrant task={inline} scope="m" />
                          </div>
                        </div>
                        <div>
                          <p className="eyebrow mb-1 text-muted-foreground">
                            Tags
                          </p>
                          <InlineTags task={inline} scope="m" />
                        </div>
                      </article>
                    );
                  })}
                </div>

                {/* Desktop table */}
                <div className="block-card hidden overflow-x-auto lg:block">
                  <table className="block-table min-w-[68rem]">
                    <thead>
                      <tr>
                        <th className="w-8" />
                        <th>Task</th>
                        <th>Status</th>
                        <th>Assignees</th>
                        <th>Tags</th>
                        <th>Quadrant</th>
                        <th>Priority</th>
                        <th>Due</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(({ task, depth }) => {
                        const inline = toInline(task, parentTitles, depth);
                        return (
                          <tr
                            key={task.id}
                            draggable
                            onDragStart={(event) => dragStart(event, task.id)}
                            onDragOver={(event) => event.preventDefault()}
                            onDrop={(event) => dropOnTask(event, task.id)}
                            className={
                              dragId === task.id ? "opacity-50" : undefined
                            }
                          >
                            <td>
                              <input
                                type="checkbox"
                                checked={selected.has(task.id)}
                                onChange={() => toggle(task.id)}
                                aria-label={`Select ${task.title}`}
                              />
                            </td>
                            <td className="min-w-56">
                              <InlineTitle task={inline} href={false} />
                            </td>
                            <td>
                              <InlineStatus task={inline} />
                            </td>
                            <td>
                              <InlineAssignees
                                task={inline}
                                members={members}
                              />
                            </td>
                            <td>
                              <InlineTags task={inline} />
                            </td>
                            <td>
                              <InlineQuadrant task={inline} />
                            </td>
                            <td>
                              <InlinePriority task={inline} />
                            </td>
                            <td>
                              <InlineDue task={inline} />
                            </td>
                            <td>
                              <a
                                href={`/tasks/${task.id}`}
                                aria-label={`Open ${task.title}`}
                                className="text-muted-foreground hover:text-foreground"
                              >
                                <ExternalLink className="size-3.5" />
                              </a>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
