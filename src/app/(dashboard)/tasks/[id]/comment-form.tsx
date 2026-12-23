"use client";

import { useActionState, useEffect, useId, useRef } from "react";
import { MessageSquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { notify } from "@/lib/notifications/client";
import { addTaskCommentAction } from "../actions";

type State = { success: boolean; error?: string };
export type CommentMember = {
  id: number;
  fullName: string;
  email: string;
};

export function CommentForm({
  taskId,
  members = [],
  replyToId,
  replyToAuthor,
  onAdded,
  onCancel,
}: {
  taskId: number;
  members?: CommentMember[];
  replyToId?: number;
  replyToAuthor?: string;
  onAdded?: () => void;
  onCancel?: () => void;
}) {
  const [state, action, pending] = useActionState<State, FormData>(
    addTaskCommentAction,
    { success: false },
  );
  const ref = useRef<HTMLFormElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const label = replyToAuthor
    ? `Reply to ${replyToAuthor}`
    : "Add a comment";

  useEffect(() => {
    if (state.error) notify.error("Comment not added", state.error, "task-comment");
    if (state.success) {
      notify.success(
        replyToId ? "Reply added" : "Comment added",
        "Assignees and tagged people were notified.",
        "task-comment",
      );
      ref.current?.reset();
      onAdded?.();
    }
  }, [state, onAdded, replyToId]);

  function appendMention(email: string) {
    if (!email) return;
    const element = textarea.current;
    if (!element) return;
    const insertion = `@${email} `;
    const start = element.selectionStart ?? element.value.length;
    const end = element.selectionEnd ?? start;
    element.value = `${element.value.slice(0, start)}${insertion}${element.value.slice(end)}`;
    element.focus();
    const position = start + insertion.length;
    element.setSelectionRange(position, position);
  }

  return (
    <form ref={ref} action={action} className="space-y-2">
      <input type="hidden" name="taskId" value={taskId} />
      {replyToId ? (
        <input type="hidden" name="replyToId" value={replyToId} />
      ) : null}
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        ref={textarea}
        id={id}
        name="body"
        defaultValue=""
        placeholder={
          replyToAuthor
            ? `Reply to ${replyToAuthor}…`
            : "Write a comment. Tag a project member to alert them."
        }
        required
        className={replyToId ? "min-h-16" : "min-h-24"}
      />
      {members.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor={`${id}-mention`} className="text-xs">
            Tag a person
          </Label>
          <select
            id={`${id}-mention`}
            className="block-input max-w-full py-1.5 text-sm"
            value=""
            onChange={(event) => {
              appendMention(event.target.value);
              event.currentTarget.value = "";
            }}
            disabled={pending}
          >
            <option value="">Choose a project member…</option>
            {members.map((member) => (
              <option key={member.id} value={member.email}>
                {member.fullName} ({member.email})
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          <MessageSquarePlus className="size-4" />
          {pending
            ? replyToId
              ? "Sending…"
              : "Adding…"
            : replyToId
              ? "Send reply"
              : "Add comment"}
        </Button>
        {onCancel ? (
          <Button
            type="button"
            variant="ghost"
            disabled={pending}
            onClick={onCancel}
          >
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
