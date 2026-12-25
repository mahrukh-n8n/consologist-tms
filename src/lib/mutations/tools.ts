import type { PrismaClient } from "@/generated/prisma/client";
import { withPdfAdmission } from "@/lib/tools/pdf/admission";
import {
  explainOperationError,
  runPdfOperation,
  type ToolFileMap,
} from "@/lib/tools/pdf/operations";
import {
  getToolRun,
  presentToolRun,
  toolRunOutputSelect,
  type ToolRunView,
} from "@/lib/tools/pdf/query";
import {
  deleteToolRunSchema,
  parsePdfRun,
  runPdfToolSchema,
} from "@/lib/tools/pdf/schema";

type Db = PrismaClient;

export const DELETE_DEFAULT_REASON = "Deleted from PDF Tools history";

function toJson(value: unknown) {
  return JSON.parse(JSON.stringify(value)) as object;
}

/**
 * Single gatekeeper for running a PDF tool.
 * Validates the tool contract, runs the pdf-lib operation under admission control,
 * and stores the run history + output files atomically.
 * Failed operations are recorded as FAILED runs without output bytes, then thrown.
 */
export async function gkRunPdfTool(
  db: Db,
  companyId: number,
  userId: number,
  raw: { toolKey: unknown; params: unknown; files: ToolFileMap },
): Promise<ToolRunView> {
  runPdfToolSchema.passthrough().parse({ toolKey: raw.toolKey, params: raw.params });
  const parsed = parsePdfRun(raw);

  let outputs;
  try {
    outputs = await withPdfAdmission(() =>
      runPdfOperation(parsed.toolKey, parsed.params, parsed.files),
    );
  } catch (error) {
    const message = explainOperationError(parsed.toolKey, error);
    if (error instanceof Error && /PDF tools are busy/.test(error.message)) {
      throw error;
    }
    await db.toolRun.create({
      data: {
        companyId,
        toolKey: parsed.toolKey,
        status: "FAILED",
        params: toJson(parsed.params),
        inputFiles: toJson(parsed.inputSummary),
        errorMessage: message,
        outputCount: 0,
        totalOutputSize: 0,
        createdById: userId,
        completedAt: new Date(),
      },
    });
    throw new Error(message);
  }

  const totalOutputSize = outputs.reduce((sum, output) => sum + output.bytes.length, 0);
  const completedAt = new Date();
  const run = await db.$transaction(async (tx) => {
    const created = await tx.toolRun.create({
      data: {
        companyId,
        toolKey: parsed.toolKey,
        status: "SUCCESS",
        params: toJson(parsed.params),
        inputFiles: toJson(parsed.inputSummary),
        outputCount: outputs.length,
        totalOutputSize,
        createdById: userId,
        completedAt,
        outputs: {
          create: outputs.map((output) => ({
            fileName: output.fileName,
            mimeType: output.mimeType,
            size: output.bytes.length,
            data: Uint8Array.from(output.bytes),
          })),
        },
      },
      include: {
        createdBy: { select: { fullName: true } },
        outputs: { select: toolRunOutputSelect, orderBy: { id: "asc" } },
      },
    });
    return created;
  });
  return presentToolRun(run);
}

export async function gkGetPdfToolRun(
  db: Db,
  companyId: number,
  runId: number,
): Promise<ToolRunView | null> {
  return getToolRun(db, companyId, runId);
}

/**
 * Audited deletion of a tool run and its owned output files.
 * Snapshots run metadata and file metadata only (no binary bytes).
 */
export async function gkDeleteToolRun(
  db: Db,
  companyId: number,
  actorId: number,
  raw: { runId: unknown; reason?: unknown },
) {
  const input = deleteToolRunSchema.parse(raw);
  return db.$transaction(
    async (tx) => {
      const run = await tx.toolRun.findFirst({
        where: { id: input.runId, companyId },
        include: {
          outputs: {
            select: { id: true, fileName: true, mimeType: true, size: true, createdAt: true },
            orderBy: { id: "asc" },
          },
        },
      });
      if (!run) throw new Error("Tool run not found in this workspace.");
      const audit = await tx.deletionAudit.create({
        data: {
          companyId,
          actorId,
          entityType: "ToolRun",
          entityId: run.id,
          reason: input.reason,
          snapshot: toJson({
            run: {
              id: run.id,
              toolKey: run.toolKey,
              status: run.status,
              params: run.params,
              inputFiles: run.inputFiles,
              errorMessage: run.errorMessage,
              outputCount: run.outputCount,
              totalOutputSize: run.totalOutputSize,
              createdById: run.createdById,
              createdAt: run.createdAt,
              completedAt: run.completedAt,
            },
            outputs: run.outputs,
          }),
        },
      });
      await tx.toolRun.delete({ where: { id: run.id } });
      return { deleted: true, deletionAuditId: audit.id };
    },
    { isolationLevel: "Serializable" },
  );
}
