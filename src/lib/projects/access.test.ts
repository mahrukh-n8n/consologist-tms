import { describe, expect, it } from "vitest";
import { getProjectAccess, getProjectAccessMap } from "./access";

function dbFor(
  workspaceRole: string,
  member: {
    projectId?: number;
    role: string;
    accessOverride: string;
  } | null,
) {
  return {
    userCompanyRole: {
      findUnique: async () => ({ role: workspaceRole }),
    },
    projectMember: {
      findUnique: async () => member,
      findMany: async () =>
        member ? [{ projectId: 5, ...member }] : [],
    },
    project: {},
  } as never;
}

describe("project access override", () => {
  it("lets an explicit project READ_WRITE override a workspace READ_ONLY role", async () => {
    const db = dbFor("READ_ONLY", {
      role: "MEMBER",
      accessOverride: "READ_WRITE",
    });
    expect(await getProjectAccess(db, 1, 2, 5)).toBe("WRITE");
    expect((await getProjectAccessMap(db, 1, 2, [5])).get(5)).toBe("WRITE");
  });

  it("lets an explicit project READ_ONLY override a workspace WRITE role", async () => {
    const db = dbFor("WRITE", {
      role: "MEMBER",
      accessOverride: "READ_ONLY",
    });
    expect(await getProjectAccess(db, 1, 2, 5)).toBe("READ");
  });

  it("inherits the workspace role when the project override is INHERIT", async () => {
    const db = dbFor("READ_ONLY", {
      role: "MEMBER",
      accessOverride: "INHERIT",
    });
    expect(await getProjectAccess(db, 1, 2, 5)).toBe("READ");
  });
});
