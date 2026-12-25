import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth/require-auth";
import { getActiveCompany } from "@/lib/company/get-active-company";
import { prisma } from "@/lib/db";
import { readToolOutput } from "@/lib/tools/pdf/query";
import { requirePageAccess } from "@/modules/auth-rbac/middleware/page-access";

export const dynamic = "force-dynamic";

function safeFileName(name: string): string {
  return name.replace(/[\r\n"\\]/g, "_").slice(0, 200) || "output.pdf";
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { user } = await requireAuth();
  const company = await getActiveCompany(user.id);
  const id = Number((await context.params).id);
  if (!Number.isInteger(id) || id <= 0) return new Response("Not found", { status: 404 });

  await requirePageAccess(user.id, company.id, "tools");
  const output = await readToolOutput(prisma, company.id, id);
  if (!output) return new Response("Not found", { status: 404 });

  const download = request.nextUrl.searchParams.get("download") === "1";
  const fileName = safeFileName(output.fileName);
  return new Response(new Uint8Array(output.data), {
    headers: {
      "Content-Type": output.mimeType || "application/octet-stream",
      "Content-Length": String(output.size),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
