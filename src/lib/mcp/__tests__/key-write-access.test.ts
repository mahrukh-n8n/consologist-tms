import { expect, it, vi } from "vitest";
import { z } from "zod";
import { createPermissionChecker } from "../callbacks";
import { createMcpServer } from "@/modules/mcp/services/create-mcp-server";
import { createMcpToolRegistry } from "@/modules/mcp/registry/tool-registry";
import { dataResult } from "@/modules/mcp/utils/serialize";

vi.hoisted(() => {
  process.env.JWT_SECRET = "test-only-key-access-signing-secret";
});

vi.mock("@/modules/auth-rbac/middleware/page-access", () => ({
  requirePageAccess: vi.fn(),
  requireWriteGate: async () => ({ needsApproval: false }),
  getPageApprovalRequired: async () => false,
}));

it("isolates two keys for one user and honors changes on the next call in an open session", async () => {
  const grants = new Map([
    [11, true],
    [12, false],
  ]);
  const db = {
    mcpApiKey: {
      findUnique: async ({ where }: { where: { id: number } }) => {
        expect(where).toEqual({
          id: where.id,
          userId: 1,
          companyId: 2,
          revokedAt: null,
        });
        return grants.has(where.id)
          ? { writesEnabled: grants.get(where.id) }
          : null;
      },
    },
    userCompanyRole: { findUnique: async () => ({ role: "ADMIN" }) },
  };
  const registry = createMcpToolRegistry();
  const handler = vi.fn(async () => dataResult({}));
  for (const accessLevel of ["READ", "WRITE"] as const) {
    registry.register({
      name: `test.${accessLevel.toLowerCase()}`,
      accessLevel,
      requiredPageKey: "settings",
      inputSchema: z.object({}),
      description: accessLevel,
      handler,
    });
  }
  registry.freeze();
  function session(keyId: number) {
    return createMcpServer(
      { userId: 1, companyId: 2, requestId: "key-access" },
      registry,
      {
        db: db as never,
        apiKeyValidator: vi.fn(),
        auditWriter: vi.fn(),
        approvalRouter: vi.fn(),
        permissionChecker: createPermissionChecker(db as never, keyId),
      },
    );
  }
  const writer = session(11);
  const reader = session(12);
  const write = { name: "test.write", arguments: {} };
  expect((await reader.handleListTools()).tools.map((t) => t.name)).toEqual([
    "test.read",
  ]);
  expect((await writer.handleListTools()).tools.map((t) => t.name)).toContain(
    "test.write",
  );
  expect((await reader.handleCallTool(write)).errorCode).toBe("WRITE_DISABLED");
  await writer.handleCallTool(write);
  expect(handler).toHaveBeenCalledTimes(1);
  grants.set(11, false);
  expect((await writer.handleCallTool(write)).errorCode).toBe("WRITE_DISABLED");
  grants.set(12, true);
  await reader.handleCallTool(write);
  expect(handler).toHaveBeenCalledTimes(2);
});
