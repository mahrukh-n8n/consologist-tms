import bcrypt from "bcryptjs";
import type { PrismaClient } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import type {
  McpAccessLevel,
  McpApiKeyValidator,
  McpApprovalRouter,
  McpAuditWriter,
  McpPermissionChecker,
} from "@/modules/mcp/types";
import {
  getPageApprovalRequired,
  requirePageAccess,
  requireWriteGate,
} from "@/modules/auth-rbac/middleware/page-access";

export function createApiKeyValidator(db: PrismaClient): McpApiKeyValidator {
  return async (rawKey, companyId) => {
    if (!rawKey?.trim()) throw new Error("MCP_API_KEY is required.");

    const company = await db.company.findUnique({
      where: { id: companyId },
      select: { id: true },
    });
    if (!company) throw new Error(`Unknown workspace ${companyId}.`);

    const prefix = rawKey.length >= 4 ? rawKey.slice(-4) : rawKey;
    const keys = await db.mcpApiKey.findMany({
      where: { companyId, keyPrefix: prefix },
      select: { id: true, keyHash: true, userId: true, revokedAt: true },
    });

    for (const key of keys) {
      if (key.revokedAt) continue;
      if (await bcrypt.compare(rawKey, key.keyHash)) {
        await db.mcpApiKey.update({
          where: { id: key.id },
          data: { lastUsedAt: new Date() },
        });
        return { userId: key.userId, companyId, apiKeyId: key.id };
      }
    }
    throw new Error("Invalid MCP API key.");
  };
}

export function createPermissionChecker(
  db: PrismaClient,
  apiKeyId: number,
): McpPermissionChecker {
  return async (userId, companyId, pageKey, level: McpAccessLevel) => {
    if (level === "READ") {
      await requirePageAccess(userId, companyId, pageKey);
      return;
    }
    const key = await db.mcpApiKey.findUnique({
      where: { id: apiKeyId, userId, companyId, revokedAt: null },
      select: { writesEnabled: true },
    });
    if (!key?.writesEnabled) {
      throw new Error(
        "MCP writes are not enabled for this key. Check My Account.",
      );
    }
    if (level === "PROJECT_WRITE") {
      await requirePageAccess(userId, companyId, pageKey);
      const needsApproval = await getPageApprovalRequired(
        userId,
        companyId,
        pageKey,
      );
      return { needsApproval };
    }
    const gate = await requireWriteGate(userId, companyId, pageKey);
    return { needsApproval: gate.needsApproval };
  };
}

export const approvalRouter: McpApprovalRouter = async (
  userId,
  companyId,
  requiredPageKey,
  toolName,
  input,
) => {
  const pending = await prisma.pendingApproval.create({
    data: {
      companyId,
      entityType: toolName,
      pageKey: requiredPageKey,
      payload: input as object,
      submittedBy: userId,
    },
    select: { id: true },
  });
  return { pendingApprovalId: pending.id };
};

export const auditWriter: McpAuditWriter = async (entry) => {
  await prisma.auditLog.create({
    data: {
      companyId: entry.companyId,
      userId: entry.userId,
      tableName: "mcp_invocation",
      recordId: 0,
      action: entry.status,
      newValues: {
        toolName: entry.toolName,
        args: entry.args,
        durationMs: entry.durationMs,
        errorDetail: entry.errorDetail ?? null,
        resultDetail: entry.resultDetail ?? null,
        source: entry.source,
      },
    },
  });
};
