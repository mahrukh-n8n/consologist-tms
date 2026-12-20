"use client";

import { useState } from "react";
import { TASK_STATUS_OPTIONS } from "@/lib/tasks/status";
import { BlockSelect } from "@/components/ui/block-select";
import { updateTaskStatusAction } from "./actions";

export function TaskStatusForm({
  taskId,
  status,
}: {
  taskId: number;
  status: string;
}) {
  const [value, setValue] = useState(status);
  return (
    <form action={updateTaskStatusAction} className="flex flex-wrap items-center gap-1.5">
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="status" value={value} />
      <BlockSelect
        id={`status-${taskId}`}
        value={value}
        onChange={setValue}
        options={TASK_STATUS_OPTIONS}
        className="w-40"
      />
      <button
        type="submit"
        className="text-xs font-extrabold uppercase underline"
      >
        Save
      </button>
    </form>
  );
}
