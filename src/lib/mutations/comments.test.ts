import { describe, expect, it, vi } from "vitest";
import { gkCreateComment } from "./comments";

function txFor(parent: { id: number } | null) {
  const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
    id: 10,
    ...data,
    user: { fullName: "Tester" },
  }));
  const findFirst = vi.fn(async (args: { where: Record<string, unknown> }) => {
    if ("project" in args.where) return { id: 7, projectId: 3 };
    return parent;
  });
  return {
    tx: {
      task: { findFirst },
      comment: { findFirst, create },
      userCompanyRole: { findUnique: async () => ({ role: "WRITE" }) },
      projectMember: {
        findUnique: async () => ({ role: "MEMBER", accessOverride: "INHERIT" }),
      },
    } as never,
    create,
  };
}

describe("task comment gatekeeper", () => {
  it("creates a threaded reply on the same task", async () => {
    const { tx, create } = txFor({ id: 4 });
    await gkCreateComment(tx, 1, 9, {
      taskId: 7,
      body: "Reply",
      replyToId: 4,
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ replyToId: 4, itemType: "task", itemId: 7 }),
      }),
    );
  });

  it("rejects a reply target on another task or workspace", async () => {
    const { tx, create } = txFor(null);
    await expect(
      gkCreateComment(tx, 1, 9, { taskId: 7, body: "Reply", replyToId: 99 }),
    ).rejects.toThrow(/reply target/i);
    expect(create).not.toHaveBeenCalled();
  });
});
