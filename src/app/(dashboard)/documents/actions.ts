"use server";

import { revalidatePath } from "next/cache";
import { requireCompany } from "@/lib/company/require-company";
import { prisma } from "@/lib/db";
import { requirePageAccess } from "@/modules/auth-rbac/middleware/page-access";
import {
  requireProjectPageWrite,
  requireProjectWriteGate,
} from "@/lib/projects/page-write";
import {
  attachmentSchema,
  MAX_ATTACHMENT_BYTES,
  textNoteSchema,
  reanchorNoteSchema,
  createDocumentSchema,
  deleteAttachmentSchema,
  deleteDocumentSchema,
  repairDocumentSchema,
  updateDocumentSchema,
} from "@/lib/documents/schema";
import {
  deleteDocumentWithAudit,
  gkAddDocumentAttachment,
  gkReanchorDocumentNote,
  gkCreateDocument,
  gkDeleteDocumentAttachment,
  gkRepairDocumentMarkdown,
  gkSetDocumentArchived,
  gkUpdateDocument,
} from "@/lib/mutations/documents";
import { getDocument } from "@/lib/documents/query";
import {
  getDocumentNoteSeenAt,
  markDocumentNotesSeen,
  unreadNoteIds,
} from "@/lib/documents/reads";
import { assertProjectWrite, getProjectAccess } from "@/lib/projects/access";

import type { DocumentAttachmentMeta } from "@/lib/documents/attachment";

export type DocumentState = {
  success: boolean;
  error?: string;
  version?: number;
  contentMarkdown?: string;
  repairs?: number;
};
export type AttachmentState = {
  success: boolean;
  error?: string;
  attachment?: DocumentAttachmentMeta;
  awaitingApproval?: boolean;
};

export async function createDocumentAction(
  _prev: DocumentState,
  formData: FormData,
): Promise<DocumentState> {
  const { user, company } = await requireCompany();
  try {
    const gate = await requireProjectWriteGate(user.id, company.id, "documents");
    const parsed = createDocumentSchema.safeParse({
      projectId: formData.get("projectId"),
      title: formData.get("title"),
    });
    if (!parsed.success)
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Invalid document.",
      };
    if (gate.needsApproval) {
      await assertProjectWrite(
        prisma,
        company.id,
        user.id,
        parsed.data.projectId,
      );
      await prisma.pendingApproval.create({
        data: {
          companyId: company.id,
          entityType: "ProjectDocument",
          pageKey: "documents",
          payload: parsed.data,
          submittedBy: user.id,
        },
      });
      return { success: true };
    }
    await gkCreateDocument(prisma, company.id, user.id, parsed.data);
    revalidatePath("/documents");
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Document creation failed.",
    };
  }
}

export async function updateDocumentAction(
  _prev: DocumentState,
  formData: FormData,
): Promise<DocumentState> {
  const { user, company } = await requireCompany();
  try {
    await requireProjectPageWrite(user.id, company.id, "documents");
    const parsed = updateDocumentSchema.safeParse({
      documentId: formData.get("documentId"),
      title: formData.get("title"),
      contentMarkdown: formData.get("contentMarkdown"),
      version: formData.get("version"),
    });
    if (!parsed.success)
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Invalid document.",
      };
    const updated = await gkUpdateDocument(
      prisma,
      company.id,
      user.id,
      parsed.data,
    );
    revalidatePath("/documents");
    return { success: true, version: updated.version };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Save failed.",
    };
  }
}

export async function repairDocumentAction(
  _prev: DocumentState,
  formData: FormData,
): Promise<DocumentState> {
  const { user, company } = await requireCompany();
  try {
    await requireProjectPageWrite(user.id, company.id, "documents");
    const parsed = repairDocumentSchema.safeParse({
      documentId: formData.get("documentId"),
      version: formData.get("version"),
    });
    if (!parsed.success)
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Invalid document.",
      };
    const updated = await gkRepairDocumentMarkdown(
      prisma,
      company.id,
      user.id,
      parsed.data,
    );
    revalidatePath("/documents");
    return {
      success: true,
      version: updated.version,
      contentMarkdown: updated.contentMarkdown,
      repairs: updated.repairs,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Repair failed.",
    };
  }
}

export async function setDocumentArchivedAction(
  documentId: number,
  archived: boolean,
): Promise<DocumentState> {
  const { user, company } = await requireCompany();
  try {
    await requireProjectPageWrite(user.id, company.id, "documents");
    await gkSetDocumentArchived(prisma, company.id, user.id, {
      documentId,
      archived,
    });
    revalidatePath("/documents");
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Document update failed.",
    };
  }
}

export async function deleteDocumentAction(
  _prev: DocumentState,
  formData: FormData,
): Promise<DocumentState> {
  const { user, company } = await requireCompany();
  try {
    await requireProjectPageWrite(user.id, company.id, "documents");
    const parsed = deleteDocumentSchema.safeParse({
      documentId: formData.get("documentId"),
      reason: formData.get("reason"),
    });
    if (!parsed.success)
      return { success: false, error: "A deletion reason is required." };
    await deleteDocumentWithAudit(prisma, {
      companyId: company.id,
      actorId: user.id,
      documentId: parsed.data.documentId,
      reason: parsed.data.reason,
    });
    revalidatePath("/documents");
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Delete failed.",
    };
  }
}

async function readDocumentItem(formData: FormData) {
  const documentId = formData.get("documentId");
  const replyToId = formData.get("replyToId") ?? undefined;
  const selection = formData.get("passage");
  const passage =
    typeof selection === "string" ? JSON.parse(selection) : undefined;
  if (formData.has("text"))
    return textNoteSchema.parse({
      documentId,
      text: formData.get("text"),
      passage,
      replyToId,
    });

  const file = formData.get("file");
  if (!(file instanceof File) || !file.size)
    throw new Error("Choose a file to attach.");
  if (file.size > MAX_ATTACHMENT_BYTES)
    throw new Error("Attachments are limited to 5 MB.");
  const audioNote =
    file.type.startsWith("audio/") && formData.get("voice") !== "0";
  return attachmentSchema.parse({
    documentId,
    passage,
    replyToId,
    kind: audioNote
      ? "AUDIO"
      : file.type.startsWith("image/")
        ? "IMAGE"
        : "FILE",
    fileName: file.name || "voice-note.webm",
    mimeType: file.type || "application/octet-stream",
    base64: Buffer.from(await file.arrayBuffer()).toString("base64"),
  });
}

export async function uploadAttachmentAction(
  _prev: AttachmentState,
  formData: FormData,
): Promise<AttachmentState> {
  const { user, company } = await requireCompany();
  try {
    const gate = await requireProjectWriteGate(user.id, company.id, "documents");
    const input = await readDocumentItem(formData);
    if (gate.needsApproval) {
      const doc = await prisma.projectDocument.findFirst({
        where: {
          id: input.documentId,
          project: { group: { companyId: company.id } },
        },
        select: { projectId: true },
      });
      if (!doc) throw new Error("Document not found.");
      await assertProjectWrite(prisma, company.id, user.id, doc.projectId);
      await prisma.pendingApproval.create({
        data: {
          companyId: company.id,
          pageKey: "documents",
          submittedBy: user.id,
          payload: input,
          entityType:
            "text" in input
              ? "documents.add_text_note"
              : "documents.add_attachment",
        },
      });
      return { success: true, awaitingApproval: true };
    }
    const attachment = await gkAddDocumentAttachment(
      prisma,
      company.id,
      user.id,
      input,
    );
    revalidatePath("/documents");
    return { success: true, attachment };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Could not add item.",
    };
  }
}

export async function reanchorDocumentNoteAction(rawInput: unknown): Promise<AttachmentState> {
  const { user, company } = await requireCompany();
  try {
    await requireProjectPageWrite(user.id, company.id, "documents");
    const parsed = reanchorNoteSchema.safeParse(rawInput);
    if (!parsed.success) return { success: false, error: "Invalid note or passage." };
    const attachment = await gkReanchorDocumentNote(prisma, company.id, user.id, parsed.data);
    revalidatePath("/documents");
    return { success: true, attachment };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Could not re-anchor note.",
    };
  }
}

export async function deleteAttachmentAction(
  _prev: AttachmentState,
  formData: FormData,
): Promise<AttachmentState> {
  const { user, company } = await requireCompany();
  try {
    await requireProjectPageWrite(user.id, company.id, "documents");
    const parsed = deleteAttachmentSchema.safeParse({
      attachmentId: formData.get("attachmentId"),
      reason: formData.get("reason") ?? undefined,
    });
    if (!parsed.success)
      return { success: false, error: "Invalid attachment." };
    await gkDeleteDocumentAttachment(
      prisma,
      company.id,
      user.id,
      parsed.data.attachmentId,
      parsed.data.reason,
    );
    revalidatePath("/documents");
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Delete failed.",
    };
  }
}

export async function refreshDocumentAction(documentId: number) {
  const { user, company } = await requireCompany();
  await requirePageAccess(user.id, company.id, "documents");
  const doc = await getDocument(prisma, company.id, documentId);
  if (!doc) return null;
  const access = await getProjectAccess(
    prisma,
    company.id,
    user.id,
    doc.projectId,
  );
  if (!access) return null;
  const notesSeenAt = await getDocumentNoteSeenAt(prisma, documentId, user.id);
  const notes = doc.attachments.filter(
    (item) => item.kind === "TEXT" || item.kind === "AUDIO",
  );
  return {
    ...doc,
    projectWritable: access === "WRITE",
    currentUserId: user.id,
    notesSeenAt,
    unreadNoteIds: unreadNoteIds(notes, notesSeenAt, user.id),
  };
}

/** Mark this user's notes as seen. View state only; not an approval-gated mutation. */
export async function markDocumentNotesSeenAction(
  documentId: number,
): Promise<{ success: boolean; seenAt?: string; error?: string }> {
  const { user, company } = await requireCompany();
  try {
    if (!Number.isInteger(documentId) || documentId <= 0)
      return { success: false, error: "Invalid document." };
    const seenAt = await markDocumentNotesSeen(
      prisma,
      company.id,
      user.id,
      documentId,
    );
    return { success: true, seenAt };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Could not mark notes as seen.",
    };
  }
}
