"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { UserPlus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { notify } from "@/lib/notifications/client";
import {
  addProjectMemberAction,
  removeProjectMemberAction,
  setProjectMemberAccessAction,
  type ProjectState,
} from "./actions";

type Member = {
  userId: number;
  name: string;
  email: string;
  role: string;
  isOwner: boolean;
  accessOverride: string;
};
type Candidate = { id: number; name: string; email: string };

const ACCESS_OPTIONS = [
  { value: "INHERIT", label: "Inherit workspace role" },
  { value: "READ_ONLY", label: "Read only" },
  { value: "COMMENT", label: "Comment only" },
  { value: "READ_WRITE", label: "Read & write" },
];

function MemberAccess({
  projectId,
  member,
}: {
  projectId: number;
  member: Member;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState<ProjectState, FormData>(
    setProjectMemberAccessAction,
    { success: false },
  );
  const [value, setValue] = useState(member.accessOverride);

  useEffect(() => {
    if (state.error)
      notify.error(
        "Access not changed",
        state.error,
        `member-access-${projectId}-${member.userId}`,
      );
    if (state.success) {
      notify.success(
        "Project access updated",
        member.name,
        `member-access-${projectId}-${member.userId}`,
      );
      router.refresh();
    }
  }, [state, projectId, member.userId, member.name, router]);

  if (member.isOwner) {
    return (
      <span className="text-[11px] font-bold uppercase text-muted-foreground">
        Full access (owner)
      </span>
    );
  }

  return (
    <form action={action} className="min-w-0 max-sm:w-full sm:w-48">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="userId" value={member.userId} />
      <select
        id={`member-access-${projectId}-${member.userId}`}
        aria-label={`Project access for ${member.name}`}
        name="accessOverride"
        className="w-full rounded-lg border-2 border-ink bg-card px-2 py-2 text-base max-lg:min-h-11 sm:text-sm"
        value={state.error && !pending ? member.accessOverride : value}
        onChange={(event) => {
          setValue(event.currentTarget.value);
          event.currentTarget.form?.requestSubmit();
        }}
        disabled={pending}
      >
        {ACCESS_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </form>
  );
}

export function ProjectMembers({
  projectId,
  projectName,
  members,
  addable,
}: {
  projectId: number;
  projectName: string;
  members: Member[];
  addable: Candidate[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selectedUserId, setUserId] = useState(
    addable[0] ? String(addable[0].id) : "",
  );
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const candidates = addable.filter((candidate) =>
    `${candidate.name} ${candidate.email}`.toLowerCase().includes(query),
  );
  const userId = candidates.some(
    (candidate) => String(candidate.id) === selectedUserId,
  )
    ? selectedUserId
    : candidates[0]
      ? String(candidates[0].id)
      : "";
  const [addState, addAction, adding] = useActionState<ProjectState, FormData>(
    addProjectMemberAction,
    { success: false },
  );
  const [removeState, removeAction, removing] = useActionState<
    ProjectState,
    FormData
  >(removeProjectMemberAction, { success: false });

  useEffect(() => {
    if (addState.error)
      notify.error(
        "Member not added",
        addState.error,
        `project-member-add-${projectId}`,
      );
    if (addState.success) {
      notify.success(
        "Member added",
        projectName,
        `project-member-add-${projectId}`,
      );
      router.refresh();
    }
  }, [addState, projectId, projectName, router]);

  useEffect(() => {
    if (removeState.error)
      notify.error(
        "Member not removed",
        removeState.error,
        `project-member-remove-${projectId}`,
      );
    if (removeState.success) {
      notify.success(
        "Member removed",
        projectName,
        `project-member-remove-${projectId}`,
      );
      router.refresh();
    }
  }, [removeState, projectId, projectName, router]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={`Manage members of ${projectName}`}
          className="inline-flex items-center gap-1 underline max-lg:min-h-11"
        >
          <Users className="size-3.5" /> Members ({members.length})
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-cols-1 overflow-y-auto overscroll-contain [overflow-wrap:anywhere] max-sm:p-4">
        <DialogHeader className="pr-7">
          <DialogTitle>{projectName} — members</DialogTitle>
          <DialogDescription>
            Workspace role is inherited unless a project override is set. Read
            only can view, comment only can also comment, read &amp; write can
            change tasks, documents and files.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            {members.length === 0 ? (
              <p className="text-sm text-muted-foreground">No members yet.</p>
            ) : (
              members.map((member) => (
                <div
                  key={member.userId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-ink bg-card px-3 py-2 text-sm shadow-[2px_2px_0_var(--ink)]"
                >
                  <span className="min-w-0 basis-full sm:flex-1">
                    <span className="block font-bold sm:truncate">
                      {member.name}
                    </span>
                    <span className="block text-xs text-muted-foreground sm:truncate">
                      {member.email} · {member.role.toLowerCase()}
                    </span>
                  </span>
                  <MemberAccess projectId={projectId} member={member} />
                  {member.isOwner ? (
                    <span className="chip chip-purple shrink-0">Owner</span>
                  ) : (
                    <form action={removeAction}>
                      <input type="hidden" name="projectId" value={projectId} />
                      <input
                        type="hidden"
                        name="userId"
                        value={member.userId}
                      />
                      <Button
                        type="submit"
                        variant="ghost"
                        size="sm"
                        disabled={removing}
                        className="max-lg:min-h-11"
                        aria-label={`Remove ${member.name}`}
                      >
                        Remove
                      </Button>
                    </form>
                  )}
                </div>
              ))
            )}
          </div>

          {addable.length > 0 ? (
            <form
              action={addAction}
              className="space-y-2 border-t-2 border-ink pt-3"
            >
              <input type="hidden" name="projectId" value={projectId} />
              <input type="hidden" name="userId" value={userId} />
              <label htmlFor={`add-member-${projectId}`} className="block text-xs font-extrabold uppercase">
                Add workspace member
              </label>
              {addable.length > 1 || search ? (
                <Input
                  type="search"
                  aria-label="Filter workspace members"
                  placeholder="Filter by name or email"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.preventDefault();
                  }}
                />
              ) : null}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <select
                  id={`add-member-${projectId}`}
                  className="min-w-0 rounded-lg border-2 border-ink bg-card px-2 py-2 text-base max-lg:min-h-11 sm:flex-1 sm:text-sm"
                  value={userId}
                  disabled={adding || !userId}
                  onChange={(event) => setUserId(event.target.value)}
                >
                  {!userId && <option value="">No matches</option>}
                  {candidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.name} · {candidate.email}
                    </option>
                  ))}
                </select>
                <Button type="submit" size="sm" className="max-lg:min-h-11" disabled={adding || !userId}>
                  <UserPlus className="mr-1.5 size-4" />{" "}
                  {adding ? "Adding…" : "Add"}
                </Button>
              </div>
            </form>
          ) : (
            <p className="border-t-2 border-ink pt-3 text-xs text-muted-foreground">
              Everyone in this workspace is already a member. Invite new people
              from Manage System → Users.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
