import { describe, expect, it, vi } from "vitest";
import { gkUpdateTaskStatus } from "./tasks";
import { TaskStatus } from "@/generated/prisma/enums";

function txFor(
  current: TaskStatus,
  progress = 0,
  completedAt: Date | null = null,
) {
  const create = vi.fn().mockResolvedValue({});
  const update = vi.fn().mockImplementation(({ data }) => ({ id: 7, ...data }));
  return {
    tx: {
      userCompanyRole: {
        findUnique: vi.fn().mockResolvedValue({ role: "ADMIN" }),
      },
      task: {
        findFirst: vi
          .fn()
          .mockResolvedValue({
            id: 7,
            projectId: 3,
            status: current,
            progress,
            completedAt,
          }),
        update,
      },
      auditLog: { create },
    } as never,
    update,
    create,
  };
}

describe("task status gatekeeper", () => {
  it("completes a task and writes audit", async () => {
    const { tx, update, create } = txFor(TaskStatus.IN_PROGRESS);
    const result = await gkUpdateTaskStatus(tx, 1, 9, {
      taskId: 7,
      status: TaskStatus.COMPLETED,
    });
    expect(result).toMatchObject({
      status: TaskStatus.COMPLETED,
      progress: 100,
    });
    expect(update).toHaveBeenCalled();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          oldValues: { status: TaskStatus.IN_PROGRESS },
        }),
      }),
    );
  });

  it("closes reviewed work without losing its completion date", async () => {
    const completedAt = new Date("2026-11-20T08:00:00Z");
    const { tx } = txFor(TaskStatus.COMPLETED, 100, completedAt);
    const result = await gkUpdateTaskStatus(tx, 1, 9, {
      taskId: 7,
      status: TaskStatus.CLOSED,
    });
    expect(result).toMatchObject({
      status: TaskStatus.CLOSED,
      progress: 100,
      completedAt,
    });
  });

  it("stamps a completion date when closing unfinished work without completing progress", async () => {
    const { tx } = txFor(TaskStatus.IN_PROGRESS, 30);
    const result = await gkUpdateTaskStatus(tx, 1, 9, {
      taskId: 7,
      status: TaskStatus.CLOSED,
    });
    expect(result).toMatchObject({ status: TaskStatus.CLOSED, progress: 30 });
    expect(result.completedAt).toBeInstanceOf(Date);
  });

  it("keeps an existing completion date on a second close", async () => {
    const completedAt = new Date("2026-11-20T08:00:00Z");
    const { tx } = txFor(TaskStatus.CLOSED, 30, completedAt);
    const result = await gkUpdateTaskStatus(tx, 1, 9, {
      taskId: 7,
      status: TaskStatus.CLOSED,
    });
    expect(result.completedAt).toBe(completedAt);
  });

  it.each([
    TaskStatus.NO_PROGRESS,
    TaskStatus.IN_PROGRESS,
    TaskStatus.COMPLETED,
  ])("reopens closed work as %s", async (status) => {
    const { tx } = txFor(TaskStatus.CLOSED, 100, new Date());
    const result = await gkUpdateTaskStatus(tx, 1, 9, { taskId: 7, status });
    expect(result.status).toBe(status);
    if (status !== TaskStatus.COMPLETED) expect(result.completedAt).toBeNull();
  });

  it("rejects a missing task", async () => {
    const { tx } = txFor(TaskStatus.NO_PROGRESS);
    (
      tx as unknown as { task: { findFirst: ReturnType<typeof vi.fn> } }
    ).task.findFirst.mockResolvedValue(null);
    await expect(
      gkUpdateTaskStatus(tx, 1, 9, { taskId: 7, status: TaskStatus.COMPLETED }),
    ).rejects.toThrow(/not found/i);
  });
});
