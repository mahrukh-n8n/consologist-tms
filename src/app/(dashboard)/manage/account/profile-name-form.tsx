"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { notify } from "@/lib/notifications/client";
import { updateProfileNameAction } from "./actions";

export function ProfileNameForm({
  name,
  maxLength,
}: {
  name: string;
  maxLength: number;
}) {
  const [draft, setDraft] = useState(name);
  const [pending, startTransition] = useTransition();

  function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(async () => {
      try {
        const result = await updateProfileNameAction(data);
        if (result.success) {
          setDraft(result.fullName);
          notify.success("Name saved", undefined, "profile-name");
        } else {
          notify.error("Could not save name", result.error, "profile-name");
        }
      } catch {
        notify.error(
          "Could not save name",
          "Check your connection and try again.",
          "profile-name",
        );
      }
    });
  }

  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={saveName}>
      <div className="w-full space-y-1 sm:max-w-sm">
        <Label htmlFor="profile-name">Full name</Label>
        <Input
          id="profile-name"
          name="fullName"
          autoComplete="name"
          required
          maxLength={maxLength}
          value={draft}
          disabled={pending}
          onChange={(event) => setDraft(event.target.value)}
          onInvalid={(event) =>
            notify.error(
              "Could not save name",
              event.currentTarget.validationMessage,
              "profile-name",
            )
          }
        />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save name"}
      </Button>
    </form>
  );
}
