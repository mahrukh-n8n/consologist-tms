"use client";

import { useState } from "react";
import { Menu, X } from "lucide-react";
import {
  Dialog, DialogContent, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { SidebarNav, type NavSectionView } from "./sidebar-nav";

export function MobileNav({ sections, workspace, children }: {
  sections: NavSectionView[];
  workspace: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label="Open navigation"
          className="flex size-11 shrink-0 items-center justify-center rounded-xl border-2 border-ink bg-card shadow-[3px_3px_0_var(--ink)] lg:hidden"
        >
          <Menu className="size-5" />
        </button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="left-0 top-0 flex h-dvh max-h-dvh w-[min(22rem,94vw)] max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-y-0 border-l-0 bg-card p-0 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]"
      >
        <DialogTitle className="sr-only">Navigation</DialogTitle>
        <div className="flex shrink-0 items-center justify-between border-b-2 border-ink bg-primary px-4 py-2 text-primary-foreground">
          <div>
            <p className="eyebrow opacity-80">Consologist</p>
            <p className="font-heading text-xl font-extrabold uppercase">TMS</p>
          </div>
          <button type="button" aria-label="Close navigation" onClick={() => setOpen(false)} className="grid size-11 place-items-center rounded-lg border-2 border-ink bg-card text-ink">
            <X className="size-4" />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)] wrap-anywhere">
          <div className="border-b-2 border-ink bg-muted px-4 py-3 text-sm font-bold">{workspace}</div>
          <SidebarNav sections={sections} onNavigate={() => setOpen(false)} />
          <div className="space-y-3 border-t p-4">{children}</div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
