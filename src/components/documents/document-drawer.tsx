"use client";

import dynamic from "next/dynamic";
import {
  useEffect,
  useSyncExternalStore,
  useMemo,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  FileText,
  ListTree,
  MessageSquare,
  Pencil,
  Paperclip,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { notify } from "@/lib/notifications/client";
import {
  deleteAttachmentAction,
  markDocumentNotesSeenAction,
  reanchorDocumentNoteAction,
  refreshDocumentAction,
  repairDocumentAction,
  updateDocumentAction,
  uploadAttachmentAction,
} from "@/app/(dashboard)/documents/actions";
import { DeleteDocumentButton } from "./document-actions";
import {
  threadEntries,
  threadRootIds,
  unanchoredThreadRootIds,
} from "@/lib/documents/threads";
import { DocumentReader } from "./document-reader";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  documentDiagrams,
  documentText,
  locatePassage,
  makeDiagramPassage,
  makePassage,
} from "@/lib/documents/passages";
import type { DocumentAttachmentMeta } from "@/lib/documents/attachment";
import type { DiagramAnchor, Passage } from "@/lib/documents/schema";
import { DiagramNotesProvider, type DiagramNotesContextValue } from "./diagram-notes-context";
import { createDiagramDrafts } from "./diagram-drafts";
import { DocumentOutline, useDocumentOutline } from "./outline";
import { NotesPanel, useNoteDrafts, type ChartScope, type NoteDrafts } from "./notes-panel";

const MarkdownEditor = dynamic(() => import("./editor"), {
  ssr: false,
  loading: () => (
    <div className="p-8 text-sm text-muted-foreground">Loading editor…</div>
  ),
});

export type DocumentData = {
  id: number;
  projectName: string;
  projectWritable: boolean;
  title: string;
  contentMarkdown: string;
  hasUnsupportedMarkup: boolean;
  version: number;
  attachments: DocumentAttachmentMeta[];
  currentUserId: number;
  notesSeenAt: string | null;
  unreadNoteIds: number[];
};

export function DocumentButton({
  id,
  title,
  canManage,
  asTitle = false,
}: {
  id: number;
  title: string;
  canManage: boolean;
  asTitle?: boolean;
}) {
  const [document, setDocument] = useState<DocumentData | null>(null);
  const [pending, startTransition] = useTransition();

  function open() {
    startTransition(async () => {
      try {
        const doc = await refreshDocumentAction(id);
        if (!doc) throw new Error("Document not found.");
        setDocument({
          id: doc.id,
          title: doc.title,
          projectName: doc.project.name,
          contentMarkdown: doc.contentMarkdown,
          version: doc.version,
          hasUnsupportedMarkup: doc.hasUnsupportedMarkup,
          attachments: doc.attachments,
          projectWritable: doc.projectWritable,
          currentUserId: doc.currentUserId,
          notesSeenAt: doc.notesSeenAt,
          unreadNoteIds: doc.unreadNoteIds,
        });
      } catch (error) {
        notify.error(
          "Document could not be opened",
          error instanceof Error ? error.message : "Try again.",
          `doc-open-${id}`,
        );
      }
    });
  }

  return (
    <>
      {asTitle ? (
        <button
          type="button"
          onClick={open}
          disabled={pending}
          aria-label={`Open document ${title}`}
          className="max-w-full whitespace-normal text-left font-bold [overflow-wrap:anywhere] underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none disabled:opacity-60"
        >
          {title}
        </button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={open}
          disabled={pending}
          aria-label={`Open document ${title}`}
        >
          <FileText />
          {pending ? "Opening…" : "Open"}
        </Button>
      )}
      {document && (
        <DocumentDrawer
          document={document}
          canManage={canManage && document.projectWritable}
          onClose={() => setDocument(null)}
        />
      )}
    </>
  );
}

function DocumentDrawer({
  document,
  canManage,
  onClose,
}: {
  document: DocumentData;
  canManage: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(document.title);
  const [markdown, setMarkdown] = useState(document.contentMarkdown);
  const [version, setVersion] = useState(document.version);
  const [markupIssues, setMarkupIssues] = useState(
    document.hasUnsupportedMarkup,
  );
  const [repairing, setRepairing] = useState(false);
  const [attachments, setAttachments] = useState(document.attachments);
  const [panel, setPanel] = useState<
    "Outline" | "Notes" | "Attachments" | null
  >(null);
  const [editing, setEditing] = useState(false);
  const [drafts] = useState(createDiagramDrafts);
  const chartsDirty = useSyncExternalStore(drafts.subscribe, drafts.dirty, drafts.dirty);
  const [savingCharts, setSavingCharts] = useState(false);
  const [saved, setSaved] = useState({
    title: document.title,
    markdown: document.contentMarkdown,
  });
  const [draftSelection, setDraftSelection] = useState<Passage | null>(null);
  const [focusRequest, setFocusRequest] = useState<DiagramAnchor | null>(null);
  const [moving, setMoving] = useState<DocumentAttachmentMeta | null>(null);
  const [destination, setDestination] = useState<Passage | null>(null);
  const [moveError, setMoveError] = useState("");
  const selection = moving ? destination : draftSelection;
  const setSelection = moving ? setDestination : setDraftSelection;
  const documentDrafts = useNoteDrafts();
  const [removal, setRemoval] = useState<{ id: number; name: string } | null>(
    null,
  );
  const [reason, setReason] = useState("");
  const [focused, setFocused] = useState<number[]>([]);
  const [activeIds, setActiveIds] = useState<number[]>([]);
  const [showUnanchored, setShowUnanchored] = useState(false);
  const [unread, setUnread] = useState<Set<number>>(
    () => new Set(document.unreadNoteIds),
  );
  const [markingRead, setMarkingRead] = useState(false);
  const reader = useRef<HTMLDivElement>(null);
  const notesDismissed = useRef(false);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [pending, startTransition] = useTransition();
  const editorHost = useRef<HTMLDivElement>(null);
  const headings = useDocumentOutline(editorHost, panel === "Outline");
  const notes = useMemo(
    () =>
      attachments.filter(
        (item) => item.kind === "AUDIO" || item.kind === "TEXT",
      ),
    [attachments],
  );
  const files = attachments.filter(
    (item) => item.kind !== "AUDIO" && item.kind !== "TEXT",
  );
  const plain = useMemo(() => documentText(saved.markdown), [saved.markdown]);
  const diagramEntities = useMemo(
    () =>
      new Set(
        documentDiagrams(saved.markdown).flatMap((diagram) => [
          ...diagram.nodes.map((node) => `${diagram.key}:node:${node.id}`),
          ...diagram.groups.map((group) => `${diagram.key}:group:${group.id}`),
          ...diagram.edges.map((edge) => `${diagram.key}:edge:${edge.id}`),
        ]),
      ),
    [saved.markdown],
  );
  const diagramAnchorAvailable = (anchor: NonNullable<Passage["diagram"]>) =>
    diagramEntities.has(
      `${anchor.diagramKey}:${anchor.entityType}:${anchor.entityId}`,
    );
  const diagramNotes = useMemo(
    () =>
      notes.flatMap((note) =>
        note.passage?.diagram
          ? [{ id: note.id, anchor: note.passage.diagram, note }]
          : [],
      ),
    [notes],
  );
  const ranges = useMemo(
    () =>
      notes.flatMap((note) => {
        if (!note.passage || note.passage.diagram) return [];
        const start = locatePassage(plain, note.passage, version);
        return start === null
          ? []
          : [{ id: note.id, start, end: start + note.passage.quote.length }];
      }),
    [notes, plain, version],
  );

  const notesById = useMemo(
    () => new Map(notes.map((note) => [note.id, note])),
    [notes],
  );
  /** Replies share their parent's passage, so highlight and scroll the root note. */
  const rootIds = useMemo(() => threadRootIds(notes), [notes]);
  const unanchoredRoots = useMemo(
    () => unanchoredThreadRootIds(notes),
    [notes],
  );
  function rootNoteId(noteId: number): number {
    return rootIds.get(noteId) ?? noteId;
  }

  useEffect(() => {
    if (editing || !canManage) return;
    const capture = () => {
      const host = reader.current;
      const selected = window.getSelection();
      if (!host || !selected?.rangeCount) return;
      const range = selected.getRangeAt(0);
      if (!host.contains(range.commonAncestorContainer)) return;
      const diagramFor = (node: Node) =>
        (node instanceof Element ? node : node.parentElement)?.closest(
          "[data-document-diagram]",
        );
      if (
        diagramFor(range.startContainer) ||
        diagramFor(range.endContainer) ||
        range.cloneContents().querySelector("[data-document-diagram]")
      ) {
        setSelection((current) => current?.diagram ? current : null);
        return;
      }
      const quote = range.toString();
      if (!quote.trim()) {
        setSelection(null);
        return;
      }
      const prefix = range.cloneRange();
      prefix.selectNodeContents(host);
      prefix.setEnd(range.startContainer, range.startOffset);
      // Diagram controls and labels are not part of the passage text index.
      const preceding = prefix.cloneContents();
      preceding
        .querySelectorAll("[data-document-diagram]")
        .forEach((diagram) => diagram.remove());
      const start = preceding.textContent?.length ?? 0;
      setSelection(makePassage(plain, start, start + quote.length, version));
    };
    window.document.addEventListener("selectionchange", capture);
    return () =>
      window.document.removeEventListener("selectionchange", capture);
  }, [canManage, editing, plain, version, setSelection]);

  function openNotes(ids: number[] = []) {
    setFocused(ids);
    setActiveIds(ids);
    setShowUnanchored(false);
    setPanel("Notes");
  }

  /** Highlight the selected note's passage in pink and bring it into view. */
  function selectNote(note: DocumentAttachmentMeta, reveal: boolean) {
    const rootId = rootNoteId(note.id);
    const root = notesById.get(rootId);
    setActiveIds([rootId]);
    const diagramAnchor = root?.passage?.diagram;
    if (reveal && diagramAnchor) {
      if (!moving) setDraftSelection(makeDiagramPassage(diagramAnchor, version));
      setFocusRequest({ ...diagramAnchor });
    }
    const diagram =
      diagramAnchor &&
      window.document.querySelector<HTMLElement>(
        `[data-diagram-key="${diagramAnchor.diagramKey}"]`,
      );
    if (diagram)
      diagram.scrollIntoView({ block: "center", behavior: "smooth" });
    else
      reader.current
        ?.querySelector<HTMLElement>(`mark[data-note-ids~="${rootId}"]`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    if (reveal && window.matchMedia("(max-width: 767px)").matches)
      setPanel(null);
  }

  async function markAllNotesRead() {
    if (markingRead || unread.size === 0) return;
    setMarkingRead(true);
    try {
      const result = await markDocumentNotesSeenAction(document.id);
      if (!result.success) {
        notify.error(
          "Notes not marked read",
          result.error ?? "Try again.",
          `doc-notes-read-${document.id}`,
        );
        return;
      }
      setUnread(new Set());
      notify.success(
        "All notes marked read",
        undefined,
        `doc-notes-read-${document.id}`,
      );
    } catch {
      notify.error(
        "Notes not marked read",
        "Check your connection and try again.",
        `doc-notes-read-${document.id}`,
      );
    } finally {
      setMarkingRead(false);
    }
  }

  function clearSelection() {
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (panel) {
        setPanel(null);
        setActiveIds([]);
        setShowUnanchored(false);
      } else if (!chartsDirty) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, panel, chartsDirty]);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || drafts.dirty()) return;
    persist(new FormData(event.currentTarget), markdown);
  }

  function saveCharts() {
    if (!canManage || editing || pending || savingCharts || repairing || !drafts.dirty() ||
        title !== saved.title || markdown !== saved.markdown) return;
    try {
      const next = drafts.apply(saved.markdown);
      const diagrams = documentDiagrams(next);
      for (const {anchor} of diagramNotes) {
        if (!diagramAnchorAvailable(anchor)) continue;
        const matches = diagrams.filter(chart => chart.key === anchor.diagramKey &&
          chart[`${anchor.entityType}s`].some(item => item.id === anchor.entityId));
        if (matches.length !== 1)
          throw new Error("This would break a diagram note. Re-anchor the note first.");
      }
      const data = new FormData();
      data.set("documentId", String(document.id));
      data.set("version", String(version));
      data.set("title", saved.title);
      data.set("contentMarkdown", next);
      setSavingCharts(true);
      persist(data, next);
    } catch (error) {
      notify.error("Diagrams not saved", error instanceof Error ? error.message : "Check the diagram.", `doc-save-${document.id}`);
    }
  }

  function persist(data: FormData, next: string) {
    if (!canManage || pending) return;
    startTransition(async () => {
      const result = await updateDocumentAction({ success: false }, data).catch(() => ({
        success: false as const, error: "Could not save. Try again.",
      }));
      setSavingCharts(false);
      if (!result.success) {
        notify.error(
          "Document not saved",
          result.error,
          `doc-save-${document.id}`,
        );
        return;
      }
      setVersion(result.version ?? version + 1);
      setSaved({ title, markdown: next });
      setMarkdown(next);
      drafts.clear();
      setMarkupIssues(false);
      setEditing(false);
      notify.success(
        "Document saved",
        `Version ${result.version ?? version + 1}`,
        `doc-save-${document.id}`,
      );
      router.refresh();
    });
  }

  function repairMarkup() {
    if (!canManage || repairing || drafts.dirty()) return;
    setRepairing(true);
    const data = new FormData();
    data.set("documentId", String(document.id));
    data.set("version", String(version));
    startTransition(async () => {
      try {
        const result = await repairDocumentAction({ success: false }, data);
        if (!result.success) {
          notify.error(
            "Document not repaired",
            result.error ?? "Try again.",
            `doc-repair-${document.id}`,
          );
          return;
        }
        if (result.contentMarkdown !== undefined) {
          setMarkdown(result.contentMarkdown);
          setSaved((previous) => ({
            ...previous,
            markdown: result.contentMarkdown!,
          }));
        }
        setVersion(result.version ?? version + 1);
        setMarkupIssues(false);
        setEditing(false);
        notify.success(
          "Document repaired",
          result.version ? `Version ${result.version}` : undefined,
          `doc-repair-${document.id}`,
        );
        router.refresh();
      } catch {
        notify.error(
          "Document not repaired",
          "Check your connection and try again.",
          `doc-repair-${document.id}`,
        );
      } finally {
        setRepairing(false);
      }
    });
  }

  function addItem(
    item: File | string,
    passage: Passage | null,
    voice = false,
    replyToId?: number,
    draft: NoteDrafts = documentDrafts,
  ) {
    const { setReplyTo, setReplyText, setText } = draft;
    const data = new FormData();
    data.set("documentId", String(document.id));
    if (typeof item === "string") data.set("text", item);
    else data.set("file", item);
    if (typeof item !== "string") data.set("voice", voice ? "1" : "0");
    if (replyToId !== undefined) data.set("replyToId", String(replyToId));
    if (passage) data.set("passage", JSON.stringify(passage));
    startTransition(async () => {
      let result;
      try {
        result = await uploadAttachmentAction({ success: false }, data);
      } catch {
        notify.error(
          "Could not add item",
          "Check your connection and try again.",
          `doc-attach-${document.id}`,
        );
        return;
      }
      if (result.awaitingApproval) {
        if (replyToId !== undefined) {
          setReplyTo(null);
          setReplyText("");
        }
        notify.info("Submitted for approval");
        return;
      }
      if (!result.success || !result.attachment) {
        notify.error(
          "Could not add item",
          result.error,
          `doc-attach-${document.id}`,
        );
        return;
      }
      const added = result.attachment;
      setAttachments((previous) => [...previous, added]);
      if (added.replyToId != null) {
        setReplyTo(null);
        setReplyText("");
        notify.success("Reply added", undefined, `doc-attach-${document.id}`);
        return;
      }
      if (added.kind === "TEXT" || added.kind === "AUDIO") {
        if (added.kind === "TEXT") setText("");
        if (!passage?.diagram) clearSelection();
        if (draft === documentDrafts) openNotes([added.id]);
        else setActiveIds([added.id]);
      }
      notify.success(
        added.kind === "TEXT" || added.kind === "AUDIO"
          ? "Note added"
          : "Attachment added",
        undefined,
        `doc-attach-${document.id}`,
      );
    });
  }

  const deletingNote = !!removal && notesById.has(removal.id);
  function removeAttachment() {
    if (!removal || pending || (!deletingNote && !reason.trim())) return;
    const { id: attachmentId, name: fileName } = removal;
    const data = new FormData();
    data.set("attachmentId", String(attachmentId));
    if (!deletingNote) data.set("reason", reason);
    startTransition(async () => {
      const result = await deleteAttachmentAction({ success: false }, data);
      if (!result.success) {
        notify.error(
          "Attachment not deleted",
          result.error,
          `doc-attach-${document.id}`,
        );
        return;
      }
      setAttachments((previous) =>
        previous.filter((item) => item.id !== attachmentId),
      );
      setFocused((ids) => ids.filter((id) => id !== attachmentId));
      setActiveIds((ids) => ids.filter((id) => id !== attachmentId));
      setUnread((ids) => {
        const next = new Set(ids);
        next.delete(attachmentId);
        return next;
      });
      setRemoval(null);
      setReason("");
      notify.success(
        deletingNote ? "Note deleted" : "Attachment deleted",
        fileName,
        `doc-attach-${document.id}`,
      );
    });
  }

  function beginReanchor(root: DocumentAttachmentMeta) {
    if (!canManage || pending || moving || root.replyToId != null) return;
    window.getSelection()?.removeAllRanges();
    setDestination(null);
    setMoveError("");
    setMoving(root);
    if (window.matchMedia("(max-width: 767px)").matches) setPanel(null);
  }

  const destinationProblem = !destination
    ? editing ? "Select a saved diagram item." : "Select saved text or a diagram item."
    : destination.quote.length > 8000
      ? "Select at most 8,000 characters."
      : destination.diagram && (!diagramAnchorAvailable(destination.diagram) || markdown !== saved.markdown)
        ? "Save diagram changes before re-anchoring."
        : null;

  function confirmReanchor() {
    if (!canManage || !moving || !destination || destinationProblem || pending) return;
    setMoveError("");
    startTransition(async () => {
      try {
        const result = await reanchorDocumentNoteAction({
          documentId: document.id,
          attachmentId: moving.id,
          expectedPassage: moving.passage ?? null,
          passage: destination,
        });
        const updated = result.attachment;
        if (!result.success || !updated || updated.id !== moving.id) {
          setMoveError(result.error || "Could not re-anchor note.");
          return;
        }
        setAttachments((items) => items.map((item) => item.id === updated.id ? updated : item));
        setFocused([]);
        setShowUnanchored(false);
        setActiveIds([updated.id]);
        setMoving(null);
        window.getSelection()?.removeAllRanges();
        notify.success("Thread re-anchored", undefined, `doc-anchor-${updated.id}`);
      } catch (error) {
        setMoveError(error instanceof Error ? error.message : "Could not re-anchor note.");
      }
    });
  }

  const reanchorControls = moving && (
    <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted p-2 text-xs">
      <div className="min-w-0 flex-auto" aria-live="polite">
        <p className="truncate font-semibold">Re-anchor #{moving.id} · {moving.noteText || "Voice note"}</p>
        <p className="line-clamp-2 break-words">
          {destinationProblem ?? (destination?.diagram
            ? `${destination.diagram.entityType}: ${destination.diagram.label}`
            : destination?.quote)}
        </p>
        {moveError && <p role="alert" className="text-destructive">{moveError}</p>}
      </div>
      <Button type="button" size="sm" disabled={pending || !!destinationProblem} onClick={confirmReanchor}>
        Confirm re-anchor
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => {
        window.getSelection()?.removeAllRanges();
        setMoving(null);
      }}>Cancel re-anchor</Button>
    </div>
  );

  const displayedNotes = useMemo(() => {
    if (moving) return threadEntries(notes, [moving.id]);
    const entries = threadEntries(notes, focused);
    if (!showUnanchored) return entries;
    return entries.filter(({ note }) =>
      unanchoredRoots.has(rootIds.get(note.id) ?? note.id),
    );
  }, [notes, focused, showUnanchored, unanchoredRoots, rootIds, moving]);
  function togglePanel(next: "Outline" | "Notes" | "Attachments") {
    if (next === "Notes" || panel === "Notes") notesDismissed.current = panel === "Notes";
    setFocused([]);
    setActiveIds([]);
    setShowUnanchored(false);
    setPanel(panel === next ? null : next);
  }

  const allEntries = useMemo(() => threadEntries(notes, []), [notes]);
  function renderNotes(chart?: ChartScope) {
    const draft = chart?.drafts ?? documentDrafts;
    const target = !chart || selection?.diagram?.diagramKey === chart.diagramKey ? selection : null;
    const entries = chart && !moving
      ? (chart.rootIds.length ? threadEntries(notes, chart.rootIds) : [])
      : displayedNotes;
    return (
      <NotesPanel
        chart={chart} drafts={draft} entries={entries} allEntries={allEntries}
        notesById={notesById} rootNoteId={rootNoteId} activeIds={activeIds}
        unread={unread} markingRead={markingRead} markAllNotesRead={markAllNotesRead}
        selection={target} clearSelection={() => {
          clearSelection();
          setActiveIds([]);
          setFocused([]);
          setShowUnanchored(false);
        }}
        pending={pending} canManage={canManage} moving={moving} editing={editing}
        reanchorControls={reanchorControls} diagramAnchorAvailable={diagramAnchorAvailable}
        hasRange={id => ranges.some(r => r.id === id)} selectNote={selectNote}
        highlight={id => setActiveIds([id])} beginReanchor={beginReanchor}
        remove={note => {
          if (!canManage || pending || note.id === moving?.id) return;
          setRemoval({ id: note.id, name: "Note" });
          setReason("");
        }}
        unanchoredRoots={unanchoredRoots} showUnanchored={showUnanchored}
        filter={value => {
          setShowUnanchored(value);
          setFocused([]);
          setActiveIds([]);
        }}
        addItem={(item, passage, voice, parent) => addItem(item, passage, voice, parent, draft)}
        latestId={notes.at(-1)?.id}
      />
    );
  }

  const diagramContext: DiagramNotesContextValue = {
    renderNotes,
    chartDrafts: canManage && !editing && !repairing ? drafts : undefined,
    notes: diagramNotes,
    threadNotes: notes,
    activeNoteIds: activeIds,
    unreadNoteIds: [...unread],
    selectedAnchor: selection?.diagram ?? null,
    focusRequest,
    onFocusHandled: (request) => {
      setFocusRequest((current) => current === request ? null : current);
    },
    reanchorControls,
    onSelectEntity: (anchor, revealNotes = true) => {
      if (moving) {
        if (!pending) setDestination(anchor ? makeDiagramPassage(anchor, version) : null);
        return;
      }
      if (!anchor) {
        clearSelection();
        setFocused([]);
        setActiveIds([]);
        setShowUnanchored(false);
        return;
      }
      setSelection(makeDiagramPassage(anchor, version));
      const matching = diagramNotes.filter(
        (entry) =>
          entry.anchor.diagramKey === anchor.diagramKey &&
          entry.anchor.entityType === anchor.entityType &&
          entry.anchor.entityId === anchor.entityId,
      );
      setFocused(matching.map((entry) => entry.id));
      setActiveIds(matching.map((entry) => entry.id));
      setShowUnanchored(false);
      if (canManage && !editing && revealNotes && !notesDismissed.current) setPanel("Notes");
    },
  };

  return (
    <div
      className="document-drawer fixed inset-0 z-50 flex h-dvh flex-col bg-background"
      role="dialog"
      aria-modal="true"
      aria-label={`Document ${saved.title}`}
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        {editing ? (
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Document title"
            compact
            className="min-w-36 flex-1 font-bold"
          />
        ) : (
          <h2 className="max-h-[12dvh] min-w-36 flex-1 overflow-auto break-words font-heading font-bold">
            {saved.title}
          </h2>
        )}
        {canManage && !editing && !moving && !chartsDirty && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              clearSelection();
              setEditing(true);
              setPanel(null);
            }}
          >
            <Pencil />
            Edit
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          aria-expanded={panel === "Outline"}
          onClick={() => togglePanel("Outline")}
        >
          <ListTree />
          Outline
        </Button>
        <Button
          size="sm"
          variant="outline"
          aria-expanded={panel === "Notes"}
          onClick={() => togglePanel("Notes")}
        >
          <MessageSquare />
          Notes ({notes.length}
          {unread.size ? ` · ${unread.size} new` : ""})
        </Button>
        <Button
          size="sm"
          variant="outline"
          aria-expanded={panel === "Attachments"}
          onClick={() => togglePanel("Attachments")}
        >
          <Paperclip />
          Attachments ({files.length})
        </Button>
        {canManage && !moving && selection && !editing && panel !== "Notes" && (
          <Button size="sm" onClick={() => openNotes()}>
            Add note to selection
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          disabled={chartsDirty}
          aria-label="Close document"
        >
          <X />
        </Button>
      </header>
      {reanchorControls}

      <div className="relative flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {markupIssues ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950"
            >
              <span>
                This document contains raw HTML or angle-bracket links that the
                formatted editor cannot display.
              </span>
              {canManage && !editing ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={repairing || pending || chartsDirty}
                  onClick={repairMarkup}
                >
                  {repairing ? "Repairing…" : "Repair markup"}
                </Button>
              ) : canManage && editing ? (
                <span className="text-xs">
                  Cancel edits to repair this document.
                </span>
              ) : null}
            </div>
          ) : null}
          <div ref={editorHost} inert={savingCharts} className="min-h-0 flex-1 overflow-auto overscroll-contain">
            {editing ? (
              <DiagramNotesProvider value={diagramContext}>
              <MarkdownEditor
                markdown={markdown}
                onChange={setMarkdown}
                minHeight={420}
                enableDiagrams
              />
              </DiagramNotesProvider>
            ) : (
              <DocumentReader
                host={reader}
                markdown={saved.markdown}
                ranges={ranges}
                activeIds={activeIds}
                onHighlight={openNotes}
                diagramNotes={diagramContext}
              />
            )}
          </div>
          {chartsDirty && !editing && (
            <footer className="flex flex-wrap items-center gap-2 border-t border-border p-3">
              <span className="mr-auto text-xs text-muted-foreground">Unsaved diagram changes · v{version}</span>
              <Button variant="outline" size="sm" disabled={savingCharts} onClick={drafts.clear}>Cancel</Button>
              {canManage && <Button size="sm" disabled={pending || savingCharts || !!moving} onClick={saveCharts}>
                <Save />{savingCharts ? "Saving…" : "Save diagrams"}
              </Button>}
            </footer>
          )}
          {editing && (
            <footer className="flex flex-wrap items-center gap-2 border-t border-border p-3">
              <form id={`save-document-${document.id}`} onSubmit={save}>
                <input type="hidden" name="documentId" value={document.id} />
                <input type="hidden" name="title" value={title} />
                <input type="hidden" name="contentMarkdown" value={markdown} />
                <input type="hidden" name="version" value={version} />
              </form>
              <span className="mr-auto text-xs text-muted-foreground">
                {document.projectName} · v{version}
              </span>
              <DeleteDocumentButton document={document} onDeleted={onClose} />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  setTitle(saved.title);
                  setMarkdown(saved.markdown);
                  setEditing(false);
                }}
              >
                Cancel edits
              </Button>
              <Button
                type="submit"
                form={`save-document-${document.id}`}
                size="sm"
                disabled={pending}
              >
                <Save />
                {pending ? "Saving…" : "Save"}
              </Button>
            </footer>
          )}
        </div>
        {panel && (
          <aside
            aria-label={panel}
            className="absolute inset-y-0 right-0 z-40 flex w-full max-w-sm flex-col border-l border-border bg-background md:static md:w-80 md:shrink-0"
          >
            <div className="flex items-center justify-between border-b border-border px-3 py-2">
              <h3 className="font-heading font-bold">{panel}</h3>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Close ${panel}`}
                onClick={() => {
                  if (panel === "Notes") notesDismissed.current = true;
                  setPanel(null);
                  setActiveIds([]);
                  setShowUnanchored(false);
                }}
              >
                <X />
              </Button>
            </div>
            {panel === "Notes" ? renderNotes() : (
            <div className="space-y-4 overflow-y-auto p-3">
              {panel === "Outline" && (
                <DocumentOutline
                  headings={headings}
                  collapsed={collapsed}
                  onCollapseChange={setCollapsed}
                  onJump={(el) => {
                    el.scrollIntoView({ block: "start" });
                    if (window.matchMedia("(max-width: 767px)").matches)
                      setPanel(null);
                  }}
                />
              )}
              {panel === "Attachments" && (
                <>
                  {canManage && (
                    <label className="block space-y-1 text-sm font-semibold">
                      Attach a file
                      <Input
                        type="file"
                        disabled={pending}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (file) addItem(file, null);
                          event.target.value = "";
                        }}
                      />
                    </label>
                  )}
                  {!files.length && (
                    <p className="text-sm text-muted-foreground">
                      No attachments.
                    </p>
                  )}
                  {files.map((file) => (
                    <div
                      key={file.id}
                      className="flex items-center gap-2 rounded-lg border border-border p-2 text-sm"
                    >
                      <a
                        className="min-w-0 flex-1 break-words underline"
                        href={`/api/documents/attachments/${file.id}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {file.fileName}
                      </a>
                      {canManage && (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          disabled={pending}
                          aria-label={`Delete ${file.fileName}`}
                          onClick={() => {
                            setRemoval({ id: file.id, name: file.fileName });
                            setReason("");
                          }}
                        >
                          <Trash2 />
                        </Button>
                      )}
                    </div>
                  ))}
                </>
              )}
            </div>)}
          </aside>
        )}
      </div>
      <Dialog
        open={!!removal}
        onOpenChange={(open) => {
          if (!open && !pending) setRemoval(null);
        }}
      >
        <DialogContent data-note-removal="true" className="z-[120]">
          <DialogTitle>Delete {removal?.name}?</DialogTitle>
          <DialogDescription>
            {deletingNote ? `Permanently delete this note by ${notesById.get(removal.id)?.authorName}? This cannot be undone.` : "Enter a reason to permanently remove this item."}
          </DialogDescription>
          {!deletingNote && <Input
            aria-label="Deletion reason"
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
          />}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => setRemoval(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={pending || (!deletingNote && !reason.trim())}
              onClick={removeAttachment}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
