import { describe, expect, it } from "vitest";
import { listTasksSchema } from "./schema";
import { buildTaskWhere } from "./query";

function where(filters: Record<string, unknown>) {
  return buildTaskWhere(3, listTasksSchema.parse(filters));
}

describe("closed task visibility", () => {
  it("includes completed work and hides only closed work by default", () => {
    expect(where({}).status).toEqual({ not: "CLOSED" });
    expect(where({ status: "COMPLETED" }).status).toBe("COMPLETED");
  });

  it("shows closed work on request and keeps the archive filter independent", () => {
    expect(where({ includeClosed: true })).toMatchObject({
      status: undefined,
      archivedAt: null,
    });
    expect(where({ status: "CLOSED" }).status).toBe("CLOSED");
    expect(where({ archived: true })).toMatchObject({
      status: undefined,
      archivedAt: { not: null },
    });
  });

  it("combines overdue with the selected workflow status", () => {
    expect(where({ due: "overdue", status: "IN_PROGRESS" })).toMatchObject({
      status: "IN_PROGRESS",
      AND: { status: { not: "CLOSED" } },
    });
  });
});
