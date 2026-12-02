"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FileText, ListTree, MessageSquare, Pencil, Paperclip, Save, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { notify } from "@/lib/notifications/client";
import {
  deleteAttachmentAction,
  refreshDocumentAction,
  updateDocumentAction,
  uploadAttachmentAction,
} from "@/app/(dashboard)/documents/actions";
import { DeleteDocumentButton } from "./document-actions";
import { threadEntries } from "@/lib/documents/threads";
import { DocumentReader } from "./document-reader";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { documentText, locatePassage, makePassage } from "@/lib/documents/passages";
import type { DocumentAttachmentMeta } from "@/lib/documents/attachment";
import type { Passage } from "@/lib/documents/schema";
import { DocumentOutline, useDocumentOutline } from "./outline";
import { VoiceNoteRecorder } from "./voice-note-recorder";

const MarkdownEditor = dynamic(() => import("./editor"), {
  ssr: false,
  loading: () => <div className="p-8 text-sm text-muted-foreground">Loading editor…</div>,
});

export type DocumentData = {
  id: number;
  projectName: string;
  projectWritable: boolean;
  title: string;
  contentMarkdown: string;
  version: number;
  attachments: DocumentAttachmentMeta[];
};

export function DocumentButton({ id, title, canManage, asTitle = false }: { id: number; title: string; canManage: boolean; asTitle?: boolean }) {
  const [document, setDocument] = useState<DocumentData | null>(null);
  const [pending, startTransition] = useTransition();

  function open() {
    startTransition(async () => {
      try {
        const doc = await refreshDocumentAction(id);
        if (!doc) throw new Error("Document not found.");
        setDocument({
          id: doc.id, title: doc.title, projectName: doc.project.name, contentMarkdown: doc.contentMarkdown, version: doc.version,
          attachments: doc.attachments, projectWritable: doc.projectWritable,
        });
      } catch (error) {
        notify.error("Document could not be opened", error instanceof Error ? error.message : "Try again.", `doc-open-${id}`);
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
          className="break-words text-left font-bold underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none disabled:opacity-60"
        >
          {title}
        </button>
      ) : (
        <Button variant="outline" size="sm" onClick={open} disabled={pending} aria-label={`Open document ${title}`}>
          <FileText />{pending ? "Opening…" : "Open"}
        </Button>
      )}
      {document && <DocumentDrawer document={document} canManage={canManage && document.projectWritable} onClose={() => setDocument(null)} />}
    </>
  );
}

function DocumentDrawer({ document, canManage, onClose }: { document: DocumentData; canManage: boolean; onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState(document.title);
  const [markdown, setMarkdown] = useState(document.contentMarkdown);
  const [version, setVersion] = useState(document.version);
  const [attachments, setAttachments] = useState(document.attachments);
  const [panel, setPanel] = useState<"Outline" | "Notes" | "Attachments" | null>(null);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState({ title: document.title, markdown: document.contentMarkdown });
  const [selection, setSelection] = useState<Passage | null>(null);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [replyText, setReplyText] = useState("");
  const [removal, setRemoval] = useState<{ id: number; name: string } | null>(null);
  const [reason, setReason] = useState("");
  const [focused, setFocused] = useState<number[]>([]);
  const reader = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [pending, startTransition] = useTransition();
  const editorHost = useRef<HTMLDivElement>(null);
  const headings = useDocumentOutline(editorHost, panel === "Outline");
  const notes = useMemo(() => attachments.filter(item => item.kind === "AUDIO" || item.kind === "TEXT"), [attachments]);
  const files = attachments.filter(item => item.kind !== "AUDIO" && item.kind !== "TEXT");
  const plain = useMemo(() => documentText(saved.markdown), [saved.markdown]);
  const ranges = useMemo(() => notes.flatMap(note => {
    if (!note.passage) return [];
    const start = locatePassage(plain, note.passage, version);
    return start === null ? [] : [{ id: note.id, start, end: start + note.passage.quote.length }];
  }), [notes, plain, version]);

  useEffect(() => {
    if (editing || !canManage) return;
    const capture = () => {
      const host = reader.current;
      const selected = window.getSelection();
      if (!host || !selected?.rangeCount) return;
      const range = selected.getRangeAt(0);
      if (!host.contains(range.commonAncestorContainer)) return;
      const quote = range.toString();
      if (!quote.trim()) { setSelection(null); return; }
      const prefix = range.cloneRange();
      prefix.selectNodeContents(host);
      prefix.setEnd(range.startContainer, range.startOffset);
      const start = prefix.toString().length;
      setSelection(makePassage(plain, start, start + quote.length, version));
    };
    window.document.addEventListener("selectionchange", capture);
    return () => window.document.removeEventListener("selectionchange", capture);
  }, [canManage, editing, plain, version]);

  function openNotes(ids: number[] = []) {
    setFocused(ids);
    setPanel("Notes");
  }

  function clearSelection() {
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) { if (panel) setPanel(null); else onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, panel]);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) return;
    const data = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await updateDocumentAction({ success: false }, data);
      if (!result.success) {
        notify.error("Document not saved", result.error, `doc-save-${document.id}`);
        return;
      }
      if (result.version) setVersion(result.version);
      setSaved({ title, markdown });
      setEditing(false);
      notify.success("Document saved", `Version ${result.version ?? version + 1}`, `doc-save-${document.id}`);
      router.refresh();
    });
  }

  function addItem(item: File | string, passage: Passage | null, voice = false, replyToId?: number) {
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
        notify.error("Could not add item", "Check your connection and try again.", `doc-attach-${document.id}`);
        return;
      }
      if (result.awaitingApproval) {
        if (replyToId !== undefined) { setReplyTo(null); setReplyText(""); }
        notify.info("Submitted for approval");
        return;
      }
      if (!result.success || !result.attachment) {
        notify.error("Could not add item", result.error, `doc-attach-${document.id}`);
        return;
      }
      const added = result.attachment;
      setAttachments(previous => [...previous, added]);
      if (added.replyToId != null) {
        setReplyTo(null);
        setReplyText("");
        notify.success("Reply added", undefined, `doc-attach-${document.id}`);
        return;
      }
      if (added.kind === "TEXT" || added.kind === "AUDIO") {
        if (added.kind === "TEXT") setText("");
        clearSelection();
        openNotes([added.id]);
      }
      notify.success(added.kind === "TEXT" || added.kind === "AUDIO" ? "Note added" : "Attachment added", undefined, `doc-attach-${document.id}`);
    });
  }

  function removeAttachment() {
    if (!removal || !reason.trim()) return;
    const { id: attachmentId, name: fileName } = removal;
    const data = new FormData();
    data.set("attachmentId", String(attachmentId));
    data.set("reason", reason);
    startTransition(async () => {
      const result = await deleteAttachmentAction({ success: false }, data);
      if (!result.success) {
        notify.error("Attachment not deleted", result.error, `doc-attach-${document.id}`);
        return;
      }
      setAttachments((previous) => previous.filter((item) => item.id !== attachmentId));
      setFocused(ids => ids.filter(id => id !== attachmentId));
      setRemoval(null);
      setReason("");
      notify.success(fileName === "Note" ? "Note deleted" : "Attachment deleted", fileName, `doc-attach-${document.id}`);
    });
  }

  const displayedNotes = useMemo(() => threadEntries(notes, focused), [notes, focused]);
  function togglePanel(next: "Outline" | "Notes" | "Attachments") {
    setFocused([]);
    setPanel(panel === next ? null : next);
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background" role="dialog" aria-modal="true" aria-label={`Document ${saved.title}`}>
      <header className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        {editing ? <Input value={title} onChange={e => setTitle(e.target.value)} aria-label="Document title" compact className="min-w-36 flex-1 font-bold" />
          : <h2 className="min-w-36 flex-1 break-words font-heading font-bold">{saved.title}</h2>}
        {canManage && !editing && <Button size="sm" variant="outline" onClick={() => { clearSelection(); setEditing(true); setPanel(null); }}><Pencil />Edit</Button>}
        <Button size="sm" variant="outline" aria-expanded={panel === "Outline"} onClick={() => togglePanel("Outline")}><ListTree />Outline</Button>
        <Button size="sm" variant="outline" aria-expanded={panel === "Notes"} onClick={() => togglePanel("Notes")}><MessageSquare />Notes ({notes.length})</Button>
        <Button size="sm" variant="outline" aria-expanded={panel === "Attachments"} onClick={() => togglePanel("Attachments")}><Paperclip />Attachments ({files.length})</Button>
        {selection && !editing && panel !== "Notes" && <Button size="sm" onClick={() => openNotes()}>Add note to selection</Button>}
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close document"><X /></Button>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div ref={editorHost} className="min-h-0 flex-1 overflow-auto">
            {editing ? <MarkdownEditor markdown={markdown} onChange={setMarkdown} minHeight={420} />
              : <DocumentReader host={reader} markdown={saved.markdown} ranges={ranges} onHighlight={openNotes} />}
          </div>
          {editing && <footer className="flex flex-wrap items-center gap-2 border-t border-border p-3">
            <form id={`save-document-${document.id}`} onSubmit={save}>
            <input type="hidden" name="documentId" value={document.id} />
            <input type="hidden" name="title" value={title} />
            <input type="hidden" name="contentMarkdown" value={markdown} />
            <input type="hidden" name="version" value={version} />
            </form>
            <span className="mr-auto text-xs text-muted-foreground">{document.projectName} · v{version}</span>
            <DeleteDocumentButton document={document} onDeleted={onClose} />
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => { setTitle(saved.title); setMarkdown(saved.markdown); setEditing(false); }}>Cancel edits</Button>
            <Button type="submit" form={`save-document-${document.id}`} size="sm" disabled={pending}><Save />{pending ? "Saving…" : "Save"}</Button>
          </footer>}
        </div>
        {panel && <aside aria-label={panel} className="absolute inset-y-0 right-0 z-10 flex w-full max-w-sm flex-col border-l border-border bg-background md:static md:w-80 md:shrink-0">
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <h3 className="font-heading font-bold">{panel}</h3>
            <Button size="icon-sm" variant="ghost" aria-label={`Close ${panel}`} onClick={() => setPanel(null)}><X /></Button>
          </div>
          <div className="space-y-4 overflow-y-auto p-3">
            {panel === "Outline" && <DocumentOutline headings={headings} collapsed={collapsed} onCollapseChange={setCollapsed}
              onJump={el => { el.scrollIntoView({ block: "start" }); if (window.matchMedia("(max-width: 767px)").matches) setPanel(null); }} />}
            {panel === "Notes" && <>
              {canManage && <div className="space-y-2">
                {selection && !editing ? <div className="space-y-1">
                  <p className="text-xs font-semibold">Selected passage</p>
                  <blockquote className="max-h-20 overflow-auto border-l-2 border-primary pl-2 text-sm">{selection.quote}</blockquote>
                  <Button size="sm" variant="ghost" onClick={clearSelection}>Use whole document</Button>
                </div> : <p className="text-xs text-muted-foreground">Note on the whole document. Select a passage in the reader to link your note.</p>}
                {selection && selection.quote.length > 8000 && <p className="text-sm">Select up to 8,000 characters, or use the whole document.</p>}
                <Textarea aria-label="Text note" placeholder="Write a note…" maxLength={4000} value={text} onChange={e => setText(e.target.value)} />
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={pending || !text.trim() || (selection?.quote.length ?? 0) > 8000} onClick={() => addItem(text, selection)}>Add text note</Button>
                  <VoiceNoteRecorder onRecorded={file => addItem(file, selection, true)} disabled={pending || (selection?.quote.length ?? 0) > 8000} />
                </div>
              </div>}
              {focused.length > 0 && <Button size="sm" variant="outline" onClick={() => setFocused([])}>Show all notes</Button>}
              {!displayedNotes.length && <p className="text-sm text-muted-foreground">No notes here yet.</p>}
              {displayedNotes.map(({ note, depth, parentAuthor }) => <article key={note.id} data-note-id={note.id}
                style={depth ? { marginInlineStart: `${Math.min(depth, 3) * 0.75}rem` } : undefined} className="space-y-2 rounded-lg border border-border p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    {depth > 0 && <p className="text-xs text-muted-foreground">Reply to {parentAuthor}</p>}
                    <strong>{note.kind === "AUDIO" ? "Voice note" : "Text note"}</strong>
                    <p className="break-words text-xs text-muted-foreground">By {note.authorName}</p>
                  </div>
                  {canManage && <Button size="icon-sm" variant="ghost" disabled={pending} aria-label={`Delete note ${note.id}`} onClick={() => { setRemoval({ id: note.id, name: "Note" }); setReason(""); }}><Trash2 /></Button>}
                </div>
                {note.passage ? <>
                  <blockquote className="max-h-24 overflow-auto border-l-2 border-primary pl-2">{note.passage.quote}</blockquote>
                  {ranges.some(r => r.id === note.id) ? <Button size="sm" variant="ghost" disabled={editing} onClick={() => {
                    reader.current?.querySelector(`mark[data-note-ids~="${note.id}"]`)?.scrollIntoView({ block: "center" });
                    if (window.matchMedia("(max-width: 767px)").matches) setPanel(null);
                  }}>Show passage</Button> : <p className="text-xs text-muted-foreground">Original passage could not be located.</p>}
                </> : !depth && <p className="text-xs text-muted-foreground">Whole document</p>}
                {note.kind === "AUDIO" ? <audio controls preload="none" className="w-full" src={`/api/documents/attachments/${note.id}`} /> : <p className="whitespace-pre-wrap break-words">{note.noteText}</p>}
                {canManage && (replyTo === note.id ? <div className="space-y-2">
                  <Textarea aria-label={`Reply to ${note.authorName}`} placeholder="Write a reply…" maxLength={4000}
                    autoFocus value={replyText} disabled={pending} onChange={event => setReplyText(event.target.value)} />
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" disabled={pending || !replyText.trim()} onClick={() => addItem(replyText, null, false, note.id)}>Send reply</Button>
                    <VoiceNoteRecorder disabled={pending} onRecorded={file => addItem(file, null, true, note.id)} />
                    <Button size="sm" variant="ghost" disabled={pending} onClick={() => { setReplyTo(null); setReplyText(""); }}>Cancel</Button>
                  </div>
                </div> : <Button size="sm" variant="outline" disabled={pending} onClick={() => {
                  setReplyTo(note.id);
                  setReplyText("");
                }}>Reply</Button>)}
              </article>)}
            </>}
            {panel === "Attachments" && <>
              {canManage && <label className="block space-y-1 text-sm font-semibold">Attach a file
                <Input type="file" disabled={pending} onChange={event => { const file = event.target.files?.[0]; if (file) addItem(file, null); event.target.value = ""; }} /></label>}
              {!files.length && <p className="text-sm text-muted-foreground">No attachments.</p>}
              {files.map(file => <div key={file.id} className="flex items-center gap-2 rounded-lg border border-border p-2 text-sm">
                <a className="min-w-0 flex-1 break-words underline" href={`/api/documents/attachments/${file.id}`} target="_blank" rel="noreferrer">{file.fileName}</a>
                {canManage && <Button size="icon-sm" variant="ghost" disabled={pending} aria-label={`Delete ${file.fileName}`} onClick={() => { setRemoval({ id: file.id, name: file.fileName }); setReason(""); }}><Trash2 /></Button>}
              </div>)}
            </>}
          </div>
        </aside>}
      </div>
      <Dialog open={!!removal} onOpenChange={open => { if (!open && !pending) setRemoval(null); }}>
        <DialogContent>
          <DialogTitle>Delete {removal?.name}?</DialogTitle>
          <DialogDescription>Enter a reason to permanently remove this item.</DialogDescription>
          <Input aria-label="Deletion reason" value={reason} maxLength={500} onChange={e => setReason(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => setRemoval(null)}>Cancel</Button>
            <Button variant="destructive" disabled={pending || !reason.trim()} onClick={removeAttachment}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
