import { TaskStatus } from "@/generated/prisma/enums";

export const OPEN_TASK_STATUS_FILTER = { not: TaskStatus.CLOSED };

export const TASK_STATUS_OPTIONS = [
  {
    value: TaskStatus.NO_PROGRESS,
    label: "No Progress",
    tone: "paper" as const,
  },
  {
    value: TaskStatus.IN_PROGRESS,
    label: "In Progress",
    tone: "cyan" as const,
  },
  { value: TaskStatus.COMPLETED, label: "Completed", tone: "lime" as const },
  { value: TaskStatus.CLOSED, label: "Closed", tone: "purple" as const },
];
