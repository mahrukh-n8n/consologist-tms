"use server";

import { revalidatePath } from "next/cache";
import { requireCompany } from "@/lib/company/require-company";
import { prisma } from "@/lib/db";
import {
  requirePageWrite,
  requireWriteGate,
} from "@/modules/auth-rbac/middleware/page-access";
import {
  DELETE_DEFAULT_REASON,
  gkDeleteToolRun,
  gkRunPdfTool,
} from "@/lib/mutations/tools";
import {
  parseToolFiles,
  parseToolParams,
  requireToolDefinition,
  toolKeySchema,
  toolRunIdSchema,
} from "@/lib/tools/pdf/schema";
import type { ToolFileMap } from "@/lib/tools/pdf/operations";

export type ToolActionState = {
  success: boolean;
  error?: string;
  awaitingApproval?: boolean;
  runId?: number;
  outputs?: { id: number; fileName: string; size: number }[];
};


export async function runPdfToolAction(
  _prev: ToolActionState,
  formData: FormData,
): Promise<ToolActionState> {
  const { user, company } = await requireCompany();
  try {
    const toolKey = toolKeySchema.parse(formData.get("toolKey"));
    const definition = requireToolDefinition(toolKey);
    const params = parseToolParams(toolKey, formData);

    let totalBytes = 0;
    const files: ToolFileMap = {};
    for (const spec of definition.inputs) {
      const rawFiles = formData
        .getAll(`input.${spec.name}`)
        .filter((entry): entry is File => entry instanceof File && entry.size > 0);
      const converted: { name: string; mimeType: string; bytes: Buffer }[] = [];
      for (const file of rawFiles) {
        totalBytes += file.size;
        if (file.size > 20 * 1024 * 1024) {
          return { success: false, error: `"${file.name}" exceeds the 20 MB per-file limit.` };
        }
        if (totalBytes > 40 * 1024 * 1024) {
          return { success: false, error: "The combined selected files exceed the 40 MB limit." };
        }
        converted.push({
          name: file.name,
          mimeType: file.type || "application/octet-stream",
          bytes: Buffer.from(await file.arrayBuffer()),
        });
      }
      files[spec.name] = converted;
    }
    const validatedFiles = parseToolFiles(toolKey, files);

    const gate = await requireWriteGate(user.id, company.id, "tools");
    if (gate.needsApproval) {
      await prisma.pendingApproval.create({
        data: {
          companyId: company.id,
          entityType: "tools.pdf_run",
          pageKey: "tools",
          payload: {
            toolKey,
            params,
            files: Object.fromEntries(
              Object.entries(validatedFiles).map(([name, list]) => [
                name,
                list.map((file) => ({
                  name: file.name,
                  mimeType: file.mimeType,
                  base64: file.bytes.toString("base64"),
                })),
              ]),
            ),
          },
          submittedBy: user.id,
        },
      });
      return { success: true, awaitingApproval: true };
    }

    const run = await gkRunPdfTool(prisma, company.id, user.id, {
      toolKey,
      params,
      files: validatedFiles,
    });
    revalidatePath("/tools");
    return {
      success: true,
      runId: run.id,
      outputs: run.outputs.map((o) => ({ id: o.id, fileName: o.fileName, size: o.size })),
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "The PDF operation failed.",
    };
  }
}

export async function deleteToolRunAction(
  _prev: ToolActionState,
  formData: FormData,
): Promise<ToolActionState> {
  const { user, company } = await requireCompany();
  try {
    await requirePageWrite(user.id, company.id, "tools");
    const runId = toolRunIdSchema.parse(formData.get("runId"));
    const reasonRaw = formData.get("reason");
    const reason =
      typeof reasonRaw === "string" && reasonRaw.trim()
        ? reasonRaw.trim()
        : DELETE_DEFAULT_REASON;
    await gkDeleteToolRun(prisma, company.id, user.id, { runId, reason });
    revalidatePath("/tools");
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Could not delete the run.",
    };
  }
}
