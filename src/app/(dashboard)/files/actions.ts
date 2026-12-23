"use server";
import { revalidatePath } from "next/cache";
import { requireCompany } from "@/lib/company/require-company";
import { prisma } from "@/lib/db";
import { requireProjectWriteGate } from "@/lib/projects/page-write";
import { assertProjectWrite } from "@/lib/projects/access";
import { MAX_UPLOAD_BYTES, uploadWorkspaceFile } from "@/lib/files/service";

export type ActionState = { success: boolean; error?: string };
export async function uploadFileAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, company } = await requireCompany();
  try {
    const projectId = Number(formData.get("projectId"));
    const file = formData.get("file");
    if (!Number.isInteger(projectId) || projectId <= 0) return { success: false, error: "Choose a project." };
    if (!(file instanceof File) || file.size === 0) return { success: false, error: "Choose a file." };
    if (file.size > MAX_UPLOAD_BYTES) return { success: false, error: "Files are limited to 10 MB." };
    const bytes = Buffer.from(await file.arrayBuffer());
    const gate = await requireProjectWriteGate(user.id, company.id, "files");
    if (gate.needsApproval) {
      await assertProjectWrite(prisma, company.id, user.id, projectId);
      await prisma.pendingApproval.create({
        data: {
          companyId: company.id,
          entityType: "files.upload",
          pageKey: "files",
          payload: {
            projectId,
            name: file.name,
            mimeType: file.type || "application/octet-stream",
            base64: bytes.toString("base64"),
          },
          submittedBy: user.id,
        },
      });
      return { success: true };
    }
    await uploadWorkspaceFile(prisma, company.id, user.id, {
      projectId,
      name: file.name,
      mimeType: file.type || "application/octet-stream",
      bytes,
    });
    revalidatePath("/files");
    return { success: true };
  } catch (error) { return { success: false, error: error instanceof Error ? error.message : "Upload failed." }; }
}
