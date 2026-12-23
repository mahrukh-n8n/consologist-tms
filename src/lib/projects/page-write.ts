import {
  getPageApprovalRequired,
  requirePageAccess,
} from "@/modules/auth-rbac/middleware/page-access";
import { PermissionError } from "@/lib/auth/check-permission";

/**
 * Project-scoped page write gate.
 *
 * A project member with an explicit project access override may write in that
 * project even when the page-level permission is READ_ONLY. The page permission
 * still controls page visibility (NONE is rejected) and maker-checker approval.
 * The domain gatekeeper enforces the project-level write or comment access.
 */
export async function requireProjectPageWrite(
  userId: number,
  companyId: number,
  pageKey: string,
): Promise<void> {
  await requirePageAccess(userId, companyId, pageKey);
  const needsApproval = await getPageApprovalRequired(userId, companyId, pageKey);
  if (needsApproval) {
    throw new PermissionError(
      `Modifications require approval on page "${pageKey}". Only new entries can be created (via the approval workflow).`,
      "settings",
      "write",
    );
  }
}

export async function requireProjectWriteGate(
  userId: number,
  companyId: number,
  pageKey: string,
): Promise<{
  needsApproval: boolean;
  userId: number;
  companyId: number;
  pageKey: string;
}> {
  await requirePageAccess(userId, companyId, pageKey);
  const needsApproval = await getPageApprovalRequired(userId, companyId, pageKey);
  return { needsApproval, userId, companyId, pageKey };
}
