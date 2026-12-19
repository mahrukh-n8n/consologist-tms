import type { PrismaClient } from "@/generated/prisma/client";
import { z } from "zod";

export const MAX_PROFILE_NAME_LENGTH = 200;
export const profileNameSchema = z.strictObject({
  fullName: z
    .string()
    .trim()
    .min(1, "Enter your name.")
    .max(MAX_PROFILE_NAME_LENGTH, "Use 200 characters or fewer."),
});

export async function updateOwnName(
  db: PrismaClient,
  userId: number,
  companyId: number,
  input: unknown,
) {
  const { fullName } = profileNameSchema.parse(input);
  return db.user.update({
    where: { id: userId, userCompanyRoles: { some: { companyId } } },
    data: { fullName },
    select: { id: true, fullName: true },
  });
}
