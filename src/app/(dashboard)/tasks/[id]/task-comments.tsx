"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { MarkdownView } from "@/components/documents/markdown-view";
import { commentThreadEntries } from "@/lib/comments/threads";
import { CommentForm, type CommentMember } from "./comment-form";
import { DeleteCommentForm } from "./task-actions";

export type TaskCommentItem = {
  id: number;
  replyToId: number | null;
  body: string;
  authorName: string;
  createdAt: string;
};

export function TaskComments({
  taskId,
  comments,
  members,
  onChanged,
}: {
  taskId: number;
  comments: TaskCommentItem[];
  members: CommentMember[];
  onChanged?: () => void;
}) {
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const entries = commentThreadEntries(comments);

  return (
    <div className="space-y-3">
      <CommentForm
        taskId={taskId}
        members={members}
        onAdded={onChanged}
      />
      {comments.length === 0 ? (
        <p className="rounded-xl border-2 border-dashed border-ink p-5 text-center text-sm text-muted-foreground">
          No comments yet. Start the thread.
        </p>
      ) : (
        entries.map(({ comment, depth, parentAuthor }) => (
          <div
            key={comment.id}
            className="rounded-xl border-2 border-ink bg-card p-3 shadow-[2px_2px_0_var(--ink)]"
            style={{ marginLeft: `${Math.min(depth, 6) * 16}px` }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-extrabold">
                {comment.authorName}
                {depth > 0 ? (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    replying to {parentAuthor}
                  </span>
                ) : null}
              </p>
              <p className="text-xs text-muted-foreground">
                {comment.createdAt.slice(0, 16).replace("T", " ")}
              </p>
            </div>
            <MarkdownView
              markdown={comment.body}
              className="mt-1 text-sm text-muted-foreground"
            />
            <div className="mt-2 flex flex-wrap items-start gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setReplyTo((current) =>
                    current === comment.id ? null : comment.id,
                  )
                }
              >
                Reply
              </Button>
              <DeleteCommentForm
                commentId={comment.id}
                taskId={taskId}
                onDeleted={onChanged}
              />
            </div>
            {replyTo === comment.id ? (
              <div className="mt-3 border-t border-border pt-3">
                <CommentForm
                  taskId={taskId}
                  members={members}
                  replyToId={comment.id}
                  replyToAuthor={comment.authorName}
                  onAdded={() => {
                    setReplyTo(null);
                    onChanged?.();
                  }}
                  onCancel={() => setReplyTo(null)}
                />
              </div>
            ) : null}
          </div>
        ))
      )}
    </div>
  );
}
