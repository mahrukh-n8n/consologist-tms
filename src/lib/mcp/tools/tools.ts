import type { McpToolDefinition } from "@/lib/mcp/types";
import { PDF_TOOLS } from "@/lib/tools/pdf/catalog";
import {
  listToolRuns,
  readToolOutput,
  TOOL_RUN_PAGE_SIZE,
} from "@/lib/tools/pdf/query";
import {
  decodeMcpFiles,
  deleteToolRunSchema,
  listToolRunsSchema,
  runPdfToolMcpSchema,
  toolOutputIdSchema,
  toolRunIdSchema,
} from "@/lib/tools/pdf/schema";
import {
  gkDeleteToolRun,
  gkGetPdfToolRun,
  gkRunPdfTool,
} from "@/lib/mutations/tools";
import { commitResult, dataResult } from "@/modules/mcp/utils/serialize";
import { z } from "zod";

const getRunSchema = z.object({ runId: toolRunIdSchema });
const readOutputSchema = z.object({ outputId: toolOutputIdSchema });

export const toolTools: McpToolDefinition[] = [
  {
    name: "tools.list_pdf_tools",
    description:
      "List every PDF tool with its category, file inputs and option fields. Use the returned field names for tools.run_pdf params.",
    inputSchema: z.object({}),
    requiredPageKey: "tools",
    accessLevel: "READ",
    async handler() {
      return dataResult({
        tools: PDF_TOOLS.map((tool) => ({
          key: tool.key,
          name: tool.name,
          category: tool.category,
          summary: tool.summary,
          description: tool.description,
          inputs: tool.inputs,
          fields: tool.fields,
        })),
      });
    },
  },
  {
    name: "tools.list_pdf_runs",
    description:
      "List PDF tool run history for the workspace, newest first. Filter by toolKey and page with afterId.",
    inputSchema: listToolRunsSchema,
    requiredPageKey: "tools",
    accessLevel: "READ",
    async handler(ctx, input) {
      const filters = listToolRunsSchema.parse(input);
      return dataResult(
        await listToolRuns(ctx.db, ctx.companyId, {
          toolKey: filters.toolKey,
          afterId: filters.afterId,
          limit: filters.limit ?? TOOL_RUN_PAGE_SIZE,
        }),
      );
    },
  },
  {
    name: "tools.get_pdf_run",
    description:
      "Read one PDF tool run with its parameters, input metadata, status and output file metadata.",
    inputSchema: getRunSchema,
    requiredPageKey: "tools",
    accessLevel: "READ",
    async handler(ctx, input) {
      const { runId } = getRunSchema.parse(input);
      const run = await gkGetPdfToolRun(ctx.db, ctx.companyId, runId);
      if (!run) throw new Error("Tool run not found in this workspace.");
      return dataResult(run);
    },
  },
  {
    name: "tools.run_pdf",
    description:
      "Run a PDF tool. Pass toolKey from tools.list_pdf_tools, params using its field names, and input files as base64 keyed by each input name (e.g. { source: [{ name, mimeType, base64 }] }). Max 20 MB per file, 40 MB total. Returns the stored run with output file ids for tools.read_pdf_output.",
    inputSchema: runPdfToolMcpSchema,
    requiredPageKey: "tools",
    accessLevel: "WRITE",
    async handler(ctx, input) {
      const parsed = runPdfToolMcpSchema.parse(input);
      const files = decodeMcpFiles(parsed.files);
      const run = await gkRunPdfTool(ctx.db, ctx.companyId, ctx.userId, {
        toolKey: parsed.toolKey,
        params: parsed.params,
        files,
      });
      return commitResult(run);
    },
  },
  {
    name: "tools.read_pdf_output",
    description:
      "Download a stored PDF tool output file as base64 (use tools.get_pdf_run to find output ids).",
    inputSchema: readOutputSchema,
    requiredPageKey: "tools",
    accessLevel: "READ",
    async handler(ctx, input) {
      const { outputId } = readOutputSchema.parse(input);
      const output = await readToolOutput(ctx.db, ctx.companyId, outputId);
      if (!output) throw new Error("Tool output not found in this workspace.");
      return dataResult({
        id: output.id,
        runId: output.runId,
        fileName: output.fileName,
        mimeType: output.mimeType,
        size: output.size,
        base64: Buffer.from(output.data).toString("base64"),
      });
    },
  },
  {
    name: "tools.delete_pdf_run",
    description:
      "Delete a PDF tool run and its output files. The deletion is audited with a metadata snapshot; a reason is required.",
    inputSchema: deleteToolRunSchema,
    requiredPageKey: "tools",
    accessLevel: "WRITE",
    async handler(ctx, input) {
      const parsed = deleteToolRunSchema.parse(input);
      const result = await gkDeleteToolRun(ctx.db, ctx.companyId, ctx.userId, parsed);
      return commitResult(result);
    },
  },
];
