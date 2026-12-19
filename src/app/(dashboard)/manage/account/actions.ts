"use server";

import { ZodError } from "zod";
import { updateOwnName } from "@/lib/mutations/profile";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { requireCompany } from "@/lib/company/require-company";
import { prisma } from "@/lib/db";
import { requirePageWrite } from "@/modules/auth-rbac/middleware/page-access";
import { setKeyWriteAccess } from "@/lib/mutations/mcp-key-access";
import { updateAlertPreferences } from "@/lib/account/alert-preferences";

export async function updateProfileNameAction(formData: FormData) {
  const { user, company } = await requireCompany();
  try {
    const saved = await updateOwnName(prisma, user.id, company.id, {
      fullName: formData.get("fullName"),
    });
    revalidatePath("/", "layout");
    return { success: true as const, fullName: saved.fullName };
  } catch (error) {
    return {
      success: false as const,
      error:
        error instanceof ZodError
          ? error.issues[0]?.message
          : "Please try again.",
    };
  }
}

export type KeyState = { success: boolean; rawKey?: string; error?: string };

export async function createMcpKeyAction(
  _prev: KeyState,
  formData: FormData,
): Promise<KeyState> {
  const { user, company } = await requireCompany();
  try {
    await requirePageWrite(user.id, company.id, "manage-account");
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Not allowed.",
    };
  }

  const label = String(formData.get("label") ?? "").trim() || null;
  const rawKey = `fc_${randomBytes(24).toString("hex")}`;
  const keyHash = await bcrypt.hash(rawKey, 12);
  await prisma.mcpApiKey.create({
    data: {
      userId: user.id,
      companyId: company.id,
      keyHash,
      keyPrefix: rawKey.slice(-4),
      label,
    },
  });
  revalidatePath("/manage/account");
  return { success: true, rawKey };
}

export async function setMcpWritesAction(
  _prev: KeyState,
  formData: FormData,
): Promise<KeyState> {
  const { user, company } = await requireCompany();
  try {
    await requirePageWrite(user.id, company.id, "manage-account");
    const enabled = formData.get("enabled");
    if (enabled !== "true" && enabled !== "false")
      throw new Error("Invalid write setting.");
    await setKeyWriteAccess(
      prisma,
      user.id,
      company.id,
      Number(formData.get("id")),
      enabled === "true",
    );
    revalidatePath("/manage/account");
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Could not update key access.",
    };
  }
}

export async function revokeMcpKeyAction(formData: FormData): Promise<void> {
  const { user, company } = await requireCompany();
  await requirePageWrite(user.id, company.id, "manage-account");
  const id = Number(formData.get("id"));
  await prisma.mcpApiKey.updateMany({
    where: { id, userId: user.id, companyId: company.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  revalidatePath("/manage/account");
}

export async function updateAlertPrefsAction(
  formData: FormData,
): Promise<void> {
  const { user, company } = await requireCompany();
  await requirePageWrite(user.id, company.id, "manage-account");
  const value = (name: string) => formData.get(name) === "on";
  await updateAlertPreferences(prisma, {
    userId: user.id,
    companyId: company.id,
    dueSoon: value("dueSoon"),
    overdue: value("overdue"),
    comment: value("comment"),
    mention: value("mention"),
    digest: value("digest"),
  });
  revalidatePath("/manage/account");
}
