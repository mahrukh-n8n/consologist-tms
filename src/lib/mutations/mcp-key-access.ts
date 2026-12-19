import type { PrismaClient } from "@/generated/prisma/client";
import { recordPermissionChange } from "@/modules/auth-rbac/services/audit-service";
import { PermissionAuditActionType } from "@/modules/auth-rbac/types";

/** Apply a requested state once and audit only actual transitions. */
export async function setKeyWriteAccess(
  db: PrismaClient,
  userId: number,
  companyId: number,
  keyId: number,
  enabled: boolean,
): Promise<void> {
  if (
    !Number.isSafeInteger(keyId) ||
    keyId <= 0 ||
    typeof enabled !== "boolean"
  ) {
    throw new Error("Invalid key or write setting.");
  }
  const activeKey = { id: keyId, userId, companyId, revokedAt: null };
  await db.$transaction(async (tx) => {
    const changed = await tx.mcpApiKey.updateMany({
      where: { ...activeKey, writesEnabled: !enabled },
      data: { writesEnabled: enabled },
    });
    if (!changed.count) {
      const existing = await tx.mcpApiKey.findUnique({
        where: activeKey,
        select: { id: true },
      });
      if (!existing) {
        throw new Error("Active API key not found.");
      }
      return;
    }
    await recordPermissionChange(tx, {
      companyId,
      actorId: userId,
      targetUserId: userId,
      actionType: PermissionAuditActionType.MCP_WRITES,
      beforeState: { keyId, enabled: !enabled },
      afterState: { keyId, enabled },
    });
  });
}
