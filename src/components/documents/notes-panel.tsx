"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpToLine,
  ChevronUp,
  ChevronDown,
  CheckCheck,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { VoiceNoteRecorder } from "./voice-note-recorder";
import type { DocumentAttachmentMeta as Note } from "@/lib/documents/attachment";
import type { DiagramAnchor, Passage } from "@/lib/documents/schema";
import type { threadEntries } from "@/lib/documents/threads";

function timeAgo(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days < 7 ? `${days}d ago` : new Date(iso).toLocaleDateString();
}

// Fullscreen portals remount the rail. Keep drafts on the chart instead.
export function useNoteDrafts() {
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [replyText, setReplyText] = useState("");
  return { text, setText, replyTo, setReplyTo, replyText, setReplyText };
}
export type NoteDrafts = ReturnType<typeof useNoteDrafts>;
export type ChartScope = {
  diagramKey: string;
  expanded: boolean;
  close: () => void;
  exit: () => void;
  drafts: NoteDrafts;
  rootIds: number[];
};

type Props = {
  chart?: ChartScope;
  drafts: NoteDrafts;
  entries: ReturnType<typeof threadEntries>;
  allEntries: ReturnType<typeof threadEntries>;
  notesById: Map<number, Note>;
  rootNoteId: (id: number) => number;
  activeIds: number[];
  unread: Set<number>;
  markingRead: boolean;
  markAllNotesRead: () => void;
  selection: Passage | null;
  clearSelection: () => void;
  canManage: boolean;
  pending: boolean;
  moving: Note | null;
  reanchorControls: React.ReactNode;
  editing: boolean;
  diagramAnchorAvailable: (anchor: DiagramAnchor) => boolean;
  hasRange: (id: number) => boolean;
  selectNote: (note: Note, reveal: boolean) => void;
  highlight: (id: number) => void;
  beginReanchor: (note: Note) => void;
  remove: (note: Note) => void;
  unanchoredRoots: Set<number>;
  showUnanchored: boolean;
  filter: (unanchored: boolean) => void;
  addItem: (
    item: File | string,
    passage: Passage | null,
    voice?: boolean,
    replyToId?: number,
  ) => void;
  latestId?: number;
};

export function NotesPanel({
  chart,
  drafts,
  entries,
  allEntries,
  notesById,
  rootNoteId,
  activeIds,
  unread,
  markingRead,
  markAllNotesRead,
  selection,
  clearSelection,
  canManage,
  pending,
  moving,
  reanchorControls,
  editing,
  diagramAnchorAvailable,
  hasRange,
  selectNote,
  highlight,
  beginReanchor,
  remove,
  unanchoredRoots,
  showUnanchored,
  filter,
  addItem,
  latestId,
}: Props) {
  const { text, setText, replyTo, setReplyTo, replyText, setReplyText } =
    drafts;
  const list = useRef<HTMLDivElement>(null);
  const [scope, setScope] = useState<"chart" | "all" | "unanchored">("chart");
  const [cursor, setCursor] = useState<number>();
  const [jump, setJump] = useState<{ id: number }>();
  const focused = chart && selection?.diagram;
  const unanchored = chart ? scope === "unanchored" : showUnanchored;
  const displayedNotes =
    !chart || moving || scope === "chart"
      ? entries
      : unanchored
        ? allEntries.filter(({ note }) =>
            unanchoredRoots.has(rootNoteId(note.id)),
          )
        : allEntries;
  const current = displayedNotes.find(({ note }) => note.id === cursor)?.note;
  const fresh = displayedNotes.filter(({ note }) => unread.has(note.id));
  const index = fresh.findIndex(({ note }) => note.id === cursor);
  const activeId = activeIds.length === 1 ? activeIds[0] : undefined;
  const previousLatest = useRef(latestId);
  const previousJump = useRef(jump);
  const [previousSelection, setPreviousSelection] = useState(selection);
  if (selection !== previousSelection) {
    setPreviousSelection(selection);
    setCursor(undefined);
    if (selection?.diagram) setScope("chart");
  }
  useEffect(() => {
    const panel = list.current;
    const added =
      latestId !== previousLatest.current &&
      (latestId ?? 0) > (previousLatest.current ?? 0);
    const explicit = jump !== previousJump.current;
    previousJump.current = jump;
    previousLatest.current = latestId;
    if (!panel) return;
    const id = explicit ? jump?.id : added ? latestId : activeId;
    const target = panel.querySelector<HTMLElement>(`[data-entry-id="${id}"]`);
    if (target)
      panel.scrollTop +=
        target.getBoundingClientRect().top -
        panel.getBoundingClientRect().top -
        8;
    else if (!added) panel.scrollTop = 0;
  }, [jump, activeId, latestId, selection, scope, unanchored]);

  function navigate(step: -1 | 0 | 1) {
    const at = !step
      ? 0
      : index < 0
        ? step < 0
          ? fresh.length - 1
          : 0
        : (index + step + fresh.length) % fresh.length;
    const note = fresh[at]?.note;
    if (!note) return;
    setCursor(note.id);
    setJump({ id: note.id });
    if (chart) highlight(rootNoteId(note.id));
    else selectNote(note, false);
  }
  function view(note: Note, reveal: boolean) {
    setCursor(note.id);
    const local =
      chart &&
      notesById.get(rootNoteId(note.id))?.passage?.diagram?.diagramKey ===
        chart.diagramKey;
    if (chart && !reveal) return highlight(rootNoteId(note.id));
    if (chart?.expanded) {
      if (!local) chart.exit();
      else if (window.matchMedia("(max-width: 767px)").matches) chart.close();
    }
    selectNote(note, reveal);
  }
  const unsaved =
    selection?.diagram && !diagramAnchorAvailable(selection.diagram);
  const blocked = pending || !!unsaved || (selection?.quote.length ?? 0) > 8000;
  return (
    <>
      <div className="max-h-[45%] shrink-0 overflow-auto border-b border-border bg-background px-2 py-1">
        {chart && (
          <div className="flex items-center justify-between">
            <strong>Diagram notes</strong>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Close notes"
              title="Close notes"
              onClick={chart.close}
            >
              <X />
            </Button>
          </div>
        )}
        <div
          role="group"
          aria-label="Note actions"
          className="flex flex-wrap items-center gap-1"
        >
          <span aria-live="polite" className="mr-auto text-xs font-semibold">
            {index >= 0 ? `${index + 1}/` : ""}
            {fresh.length} new
          </span>
          {(
            [
              [0, "Jump to first new", ArrowUpToLine],
              [-1, "Previous new note", ChevronUp],
              [1, "Next new note", ChevronDown],
            ] as const
          ).map(([step, label, Icon]) => (
            <Button
              key={label}
              type="button"
              size="icon-sm"
              variant="outline"
              title={label}
              aria-label={label}
              disabled={!fresh.length}
              onClick={() => navigate(step)}
            >
              <Icon />
            </Button>
          ))}
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            title="Mark all document notes read"
            aria-label="Mark all read"
            disabled={!unread.size || markingRead}
            onClick={markAllNotesRead}
          >
            <CheckCheck />
          </Button>
          {canManage && (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              title="Delete selected note"
              aria-label="Delete selected note"
              disabled={!current || pending || moving?.id === current?.id}
              onClick={() => current && remove(current)}
            >
              <Trash2 />
            </Button>
          )}
        </div>
        {chart && (chart.expanded || focused) && reanchorControls}
        {!moving && (
          <div className="flex flex-wrap items-center gap-1 text-xs">
            {chart && (focused || scope !== "chart") && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setScope("chart");
                  clearSelection();
                }}
              >
                All notes
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant={unanchored ? "default" : "ghost"}
              aria-pressed={unanchored}
              disabled={!unanchoredRoots.size && !unanchored}
              onClick={() =>
                chart
                  ? setScope(unanchored ? "chart" : "unanchored")
                  : filter(!unanchored)
              }
            >
              {unanchored ? "Unanchored only" : "Show unanchored"} (
              {unanchoredRoots.size})
            </Button>
            {(chart || entries.length !== allEntries.length || unanchored) && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => (chart ? setScope("all") : filter(false))}
              >
                Show all notes
              </Button>
            )}
          </div>
        )}
      </div>
      <div
        ref={list}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3 [overflow-wrap:anywhere]"
      >
        {canManage && (
          <div hidden={!!moving} className="space-y-2">
            {selection && (!editing || selection.diagram) ? (
              <div className="space-y-1">
                <p className="text-xs font-semibold">
                  {selection.diagram
                    ? `Selected diagram ${selection.diagram.entityType}`
                    : "Selected passage"}
                </p>
                <blockquote className="max-h-20 overflow-auto border-l-2 border-primary pl-2 text-sm">
                  {selection.diagram?.label ?? selection.quote}
                </blockquote>
                <Button size="sm" variant="ghost" onClick={clearSelection}>
                  Use whole document
                </Button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Note on the whole document. Select a passage or a diagram entity
                in the reader to link your note.
              </p>
            )}
            {selection && selection.quote.length > 8000 && (
              <p className="text-sm">
                Select up to 8,000 characters, or use the whole document.
              </p>
            )}
            {unsaved && (
              <p>Save this diagram before adding a note to this item.</p>
            )}
            <Textarea
              aria-label={
                chart && selection?.diagram
                  ? `Note on ${selection.diagram.label}`
                  : chart
                    ? "Diagram text note"
                    : "Text note"
              }
              placeholder="Write a note…"
              maxLength={4000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={blocked || !text.trim()}
                onClick={() => addItem(text, selection)}
              >
                {chart ? "Add note" : "Add text note"}
              </Button>
              <VoiceNoteRecorder
                onRecorded={(file) => addItem(file, selection, true)}
                disabled={blocked}
              />
            </div>
          </div>
        )}
        {!displayedNotes.length && (
          <p className="text-sm text-muted-foreground">
            {unanchored
              ? "No unanchored notes. Every thread here is linked to a passage."
              : "No notes here yet."}
          </p>
        )}
        {displayedNotes.map(({ note, depth, parentAuthor }) => {
          const rootId = rootNoteId(note.id);
          const root = notesById.get(rootId);
          const isNew = unread.has(note.id);
          const isActive = current
            ? current.id === note.id
            : activeIds.includes(rootId);
          const anchorDiagram = note.passage?.diagram;
          const rootDiagram = root?.passage?.diagram;
          return (
            <article
              key={note.id}
              data-entry-id={note.id}
              data-note-id={chart ? undefined : note.id}
              data-thread-note={chart ? note.id : undefined}
              aria-current={current?.id === note.id || undefined}
              onClick={(event) => {
                if (
                  (event.target as HTMLElement).closest(
                    "button, a, audio, input, textarea",
                  )
                )
                  return;
                if (window.getSelection()?.toString()) return;
                view(note, false);
              }}
              style={
                depth
                  ? {
                      marginInlineStart: `${Math.min(depth, 3) * 0.75}rem`,
                    }
                  : undefined
              }
              className={`space-y-2 rounded-lg border p-3 text-sm ${isNew ? "border-pink-300 bg-pink-50/60" : "border-border"} ${isActive ? "ring-2 ring-pink-300" : ""}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  {depth > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Reply to {parentAuthor}
                    </p>
                  )}
                  <strong>
                    {note.kind === "AUDIO" ? "Voice note" : "Text note"}
                  </strong>
                  {isNew ? (
                    <span className="chip chip-pink ml-1.5 !text-[10px]">
                      New
                    </span>
                  ) : null}
                  <p className="break-words text-xs text-muted-foreground">
                    By {note.authorName} · {timeAgo(note.createdAt)}
                  </p>
                </div>
                {canManage && (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    disabled={pending || moving?.id === note.id}
                    aria-label={`Delete note ${note.id}`}
                    onClick={() => remove(note)}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
              {anchorDiagram ? (
                <>
                  <blockquote className="max-h-24 overflow-auto border-l-2 border-primary pl-2">
                    {anchorDiagram.label}
                  </blockquote>
                  <p className="text-xs text-muted-foreground">
                    {anchorDiagram.entityType} in diagram
                  </p>
                  {diagramAnchorAvailable(anchorDiagram) ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={editing && !rootDiagram}
                      onClick={() => view(note, true)}
                    >
                      Show on chart
                    </Button>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Original diagram entity could not be located.
                    </p>
                  )}
                </>
              ) : note.passage ? (
                <>
                  <blockquote className="max-h-24 overflow-auto border-l-2 border-primary pl-2">
                    {note.passage.quote}
                  </blockquote>
                  {hasRange(note.id) ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={editing && !rootDiagram}
                      onClick={() => view(note, true)}
                    >
                      Show passage
                    </Button>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Original passage could not be located.
                    </p>
                  )}
                </>
              ) : (
                !depth && (
                  <p className="text-xs text-muted-foreground">
                    Whole document
                  </p>
                )
              )}
              {!note.passage && depth > 0 && root?.passage ? (
                rootDiagram ? (
                  diagramAnchorAvailable(rootDiagram) ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={editing && !rootDiagram}
                      onClick={() => view(note, true)}
                    >
                      Show parent chart entity
                    </Button>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Original diagram entity could not be located.
                    </p>
                  )
                ) : hasRange(rootId) ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={editing && !rootDiagram}
                    onClick={() => view(note, true)}
                  >
                    Show parent passage
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Original passage could not be located.
                  </p>
                )
              ) : null}
              {note.kind === "AUDIO" ? (
                <audio
                  controls
                  preload="none"
                  className="w-full"
                  src={`/api/documents/attachments/${note.id}`}
                />
              ) : (
                <p className="whitespace-pre-wrap break-words">
                  {note.noteText}
                </p>
              )}
              {canManage && !moving && note.replyToId == null && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => beginReanchor(note)}
                >
                  Re-anchor
                </Button>
              )}
              {canManage &&
                (replyTo === note.id ? (
                  <div className="space-y-2">
                    <Textarea
                      aria-label={`Reply to ${note.authorName}`}
                      placeholder="Write a reply…"
                      maxLength={4000}
                      autoFocus
                      value={replyText}
                      disabled={pending}
                      onChange={(event) => setReplyText(event.target.value)}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        disabled={pending || !replyText.trim()}
                        onClick={() => addItem(replyText, null, false, note.id)}
                      >
                        Send reply
                      </Button>
                      <VoiceNoteRecorder
                        disabled={pending}
                        onRecorded={(file) =>
                          addItem(file, null, true, note.id)
                        }
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() => {
                          setReplyTo(null);
                          setReplyText("");
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => {
                      setReplyTo(note.id);
                      setReplyText("");
                    }}
                  >
                    Reply
                  </Button>
                ))}
            </article>
          );
        })}
      </div>
    </>
  );
}