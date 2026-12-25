import { describe, expect, it, vi } from "vitest";
import { PDFDocument, StandardFonts, rgb } from "@cantoo/pdf-lib";
import { gkDeleteToolRun, gkRunPdfTool } from "./tools";

async function makePdf(pages = 2): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([300, 400]);
    page.drawText(`Page ${i + 1}`, { x: 20, y: 20, size: 12, font, color: rgb(0, 0, 0) });
  }
  return Buffer.from(await doc.save());
}

function pdfFile(name: string, bytes: Buffer) {
  return { name, mimeType: "application/pdf", bytes };
}

describe("gkRunPdfTool", () => {
  it("stores a successful run and its output bytes atomically", async () => {
    const source = await makePdf(3);
    const created = {
      id: 41,
      toolKey: "rotate-pages",
      status: "SUCCESS",
      params: { pages: "1", angle: 90 },
      inputFiles: [{ role: "PDF file", name: "f.pdf", size: source.length, mimeType: "application/pdf" }],
      errorMessage: null,
      outputCount: 1,
      totalOutputSize: 100,
      createdById: 5,
      createdAt: new Date("2026-03-01T10:00:00Z"),
      completedAt: new Date("2026-03-01T10:00:00Z"),
      createdBy: { fullName: "Tester" },
      outputs: [
        {
          id: 11,
          fileName: "f-rotated.pdf",
          mimeType: "application/pdf",
          size: 100,
          createdAt: new Date("2026-03-01T10:00:00Z"),
        },
      ],
    };
    const create = vi.fn(async (_args: { data: Record<string, unknown> }) => created);
    const db = {
      toolRun: { create },
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(db),
    };

    const run = await gkRunPdfTool(db as never, 8, 5, {
      toolKey: "rotate-pages",
      params: { pages: "1", angle: "90" },
      files: { source: [pdfFile("f.pdf", source)] },
    });

    expect(run.id).toBe(41);
    expect(run.toolName).toBe("Rotate pages");
    expect(run.outputs[0]).toMatchObject({ id: 11, fileName: "f-rotated.pdf" });
    expect(create).toHaveBeenCalledOnce();
    const data = create.mock.calls[0]![0].data as {
      status: string;
      outputs: { create: { data: Buffer; fileName: string }[] };
    };
    expect(data.status).toBe("SUCCESS");
    expect(data.outputs.create).toHaveLength(1);
    expect(data.outputs.create[0]!.data).toBeInstanceOf(Uint8Array);
    expect(Buffer.from(data.outputs.create[0]!.data).subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("records a failed run without outputs, then rethrows the error", async () => {
    const source = await makePdf(1);
    const create = vi.fn(async (_args: { data: Record<string, unknown> }) => ({ id: 42 }));
    const db = {
      toolRun: { create },
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(db),
    };

    await expect(
      gkRunPdfTool(db as never, 8, 5, {
        toolKey: "remove-images",
        params: { pages: "all" },
        files: { source: [pdfFile("plain.pdf", source)] },
      }),
    ).rejects.toThrow(/No removable raster images/);

    expect(create).toHaveBeenCalledOnce();
    const data = create.mock.calls[0]![0].data as {
      status: string;
      errorMessage: string;
      outputCount: number;
    };
    expect(data.status).toBe("FAILED");
    expect(data.outputCount).toBe(0);
    expect(data.errorMessage).toMatch(/No removable raster images/);
  });

  it("rejects invalid params before recording a run", async () => {
    const source = await makePdf(1);
    const create = vi.fn(async (_args: { data: Record<string, unknown> }) => ({ id: 1 }));
    const db = {
      toolRun: { create },
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(db),
    };

    await expect(
      gkRunPdfTool(db as never, 8, 5, {
        toolKey: "rotate-pages",
        params: { angle: "45" },
        files: { source: [pdfFile("f.pdf", source)] },
      }),
    ).rejects.toThrow(/unsupported value|Rotation must be 90/);
    expect(create).not.toHaveBeenCalled();
  });
});

describe("gkDeleteToolRun", () => {
  it("creates an audited metadata snapshot and deletes the run", async () => {
    const auditCreate = vi.fn(async (_args: { data: Record<string, unknown> }) => ({ id: 77 }));
    const runDelete = vi.fn(async () => ({}));
    const findFirst = vi.fn(async () => ({
      id: 9,
      toolKey: "merge-pdfs",
      status: "SUCCESS",
      params: { a: "1" },
      inputFiles: [{ role: "PDF files", name: "a.pdf", size: 10, mimeType: "application/pdf" }],
      errorMessage: null,
      outputCount: 1,
      totalOutputSize: 20,
      createdById: 5,
      createdAt: new Date("2026-03-01T10:00:00Z"),
      completedAt: new Date("2026-03-01T10:00:01Z"),
      outputs: [
        { id: 3, fileName: "merged.pdf", mimeType: "application/pdf", size: 20, createdAt: new Date("2026-03-01T10:00:01Z") },
      ],
    }));
    const db = {
      toolRun: { findFirst, delete: runDelete },
      deletionAudit: { create: auditCreate },
      $transaction: async (
        callback: (tx: unknown) => Promise<unknown>,
        options?: unknown,
      ) => {
        expect(options).toEqual({ isolationLevel: "Serializable" });
        return callback(db);
      },
    };

    const result = await gkDeleteToolRun(db as never, 8, 5, { runId: 9, reason: "Cleanup" });
    expect(result).toEqual({ deleted: true, deletionAuditId: 77 });
    expect(auditCreate).toHaveBeenCalledOnce();
    const snapshot = auditCreate.mock.calls[0]![0].data.snapshot as {
      run: { id: number };
      outputs: Record<string, unknown>[];
    };
    expect(auditCreate.mock.calls[0]![0].data).toMatchObject({
      companyId: 8,
      actorId: 5,
      entityType: "ToolRun",
      entityId: 9,
      reason: "Cleanup",
    });
    expect(snapshot.run.id).toBe(9);
    expect(snapshot.outputs[0]).not.toHaveProperty("data");
    expect(runDelete).toHaveBeenCalledWith({ where: { id: 9 } });
  });

  it("rejects missing runs and blank reasons", async () => {
    const db = {
      toolRun: { findFirst: vi.fn(async () => null), delete: vi.fn() },
      deletionAudit: { create: vi.fn() },
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(db),
    };
    await expect(gkDeleteToolRun(db as never, 8, 5, { runId: 4, reason: "  " })).rejects.toThrow();
    await expect(gkDeleteToolRun(db as never, 8, 5, { runId: 4, reason: "Cleanup" })).rejects.toThrow(/not found/);
  });
});
