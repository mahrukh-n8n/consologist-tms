import Link from "next/link";
import { CircleHelp } from "lucide-react";
import { requireCompany } from "@/lib/company/require-company";
import { prisma } from "@/lib/db";
import { requirePageAccess } from "@/modules/auth-rbac/middleware/page-access";
import { PDF_TOOLS, toolsByCategory } from "@/lib/tools/pdf/catalog";
import { listToolRuns, type ToolRunView } from "@/lib/tools/pdf/query";
import { PdfToolsClient } from "./pdf-tools-client";

export default async function ToolsPage() {
  const { user, company } = await requireCompany();
  await requirePageAccess(user.id, company.id, "tools");

  const entries = await Promise.all(
    PDF_TOOLS.map(async (tool) => {
      const { runs } = await listToolRuns(prisma, company.id, {
        toolKey: tool.key,
        limit: 20,
      });
      return [tool.key, runs] as const;
    }),
  );
  const historyByTool: Record<string, ToolRunView[]> = Object.fromEntries(entries);

  return (
    <div className="section-gap min-w-0 [overflow-wrap:anywhere]">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow text-primary">Utilities</p>
          <h1 className="page-title">PDF Tools</h1>
          <p className="page-subtitle mt-2">
            Edit PDFs, combine documents, manage pages, add text, images and
            watermarks. Every run is saved in the tool history with its output
            files.
          </p>
        </div>
        <Link
          href="/htmldocs/tools.html"
          aria-label="PDF Tools help"
          title="PDF Tools help"
        >
          <CircleHelp className="size-5" />
        </Link>
      </header>

      <PdfToolsClient groups={toolsByCategory()} historyByTool={historyByTool} />
    </div>
  );
}
