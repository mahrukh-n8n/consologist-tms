import type { PrismaClient } from "@/generated/prisma/client";
import { PDF_TOOL_BY_KEY } from "./catalog";

export const TOOL_RUN_PAGE_SIZE = 50;

export const toolRunOutputSelect = {
  id: true,
  fileName: true,
  mimeType: true,
  size: true,
  createdAt: true,
} as const;

export function presentToolRun(
  run: {
    id: number;
    toolKey: string;
    status: string;
    params: unknown;
    inputFiles: unknown;
    errorMessage: string | null;
    outputCount: number;
    totalOutputSize: number;
    createdById: number;
    createdAt: Date;
    completedAt: Date | null;
    createdBy?: { fullName: string } | null;
    outputs?: {
      id: number;
      fileName: string;
      mimeType: string;
      size: number;
      createdAt: Date;
    }[];
  },
) {
  const definition = PDF_TOOL_BY_KEY.get(run.toolKey);
  return {
    id: run.id,
    toolKey: run.toolKey,
    toolName: definition?.name ?? run.toolKey,
    category: definition?.category ?? "Other",
    status: run.status,
    params: (run.params ?? {}) as Record<string, string | number | boolean>,
    inputFiles: (run.inputFiles ?? []) as {
      role: string;
      name: string;
      size: number;
      mimeType: string;
    }[],
    errorMessage: run.errorMessage,
    outputCount: run.outputCount,
    totalOutputSize: run.totalOutputSize,
    createdById: run.createdById,
    createdByName: run.createdBy?.fullName ?? null,
    createdAt: run.createdAt.toISOString(),
    completedAt: run.completedAt?.toISOString() ?? null,
    outputs: (run.outputs ?? []).map((output) => ({
      id: output.id,
      fileName: output.fileName,
      mimeType: output.mimeType,
      size: output.size,
      createdAt: output.createdAt.toISOString(),
    })),
  };
}

export type ToolRunView = ReturnType<typeof presentToolRun>;

export async function listToolRuns(
  db: PrismaClient,
  companyId: number,
  input: { toolKey?: string; afterId?: number; limit?: number } = {},
) {
  const limit = Math.min(Math.max(input.limit ?? TOOL_RUN_PAGE_SIZE, 1), 100);
  const runs = await db.toolRun.findMany({
    where: {
      companyId,
      ...(input.toolKey ? { toolKey: input.toolKey } : {}),
      ...(input.afterId ? { id: { lt: input.afterId } } : {}),
    },
    include: {
      createdBy: { select: { fullName: true } },
      outputs: { select: toolRunOutputSelect, orderBy: { id: "asc" } },
    },
    orderBy: { id: "desc" },
    take: limit,
  });
  const presented = runs.map(presentToolRun);
  const nextAfterId =
    runs.length === limit ? runs[runs.length - 1]?.id ?? null : null;
  return { runs: presented, nextAfterId };
}

export async function getToolRun(
  db: PrismaClient,
  companyId: number,
  runId: number,
) {
  const run = await db.toolRun.findFirst({
    where: { id: runId, companyId },
    include: {
      createdBy: { select: { fullName: true } },
      outputs: { select: toolRunOutputSelect, orderBy: { id: "asc" } },
    },
  });
  return run ? presentToolRun(run) : null;
}

export async function readToolOutput(
  db: PrismaClient,
  companyId: number,
  outputId: number,
) {
  const output = await db.toolOutput.findFirst({
    where: { id: outputId, run: { companyId } },
    select: {
      id: true,
      fileName: true,
      mimeType: true,
      size: true,
      data: true,
      runId: true,
    },
  });
  return output;
}
