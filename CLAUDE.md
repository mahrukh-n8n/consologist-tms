# CLAUDE.md

This file provides guidance to Claude Code when working in this app.

Read `~/coding/OUTPUT_STYLE.md` and follow it for all replies and progress updates.

## What this is

Consologist TMS (Task Management System) — Next.js App Router + React + Prisma/Postgres, built on the portable
modules and rules copied from `~/coding/accountant`. It reproduces the captured Freedcamp behavior. The reference capture and reconstruction scope live at
`/home/mahrukh/rea-analysis/freedcamp/FREEDCAMP-REVERSE-ENGINEERING.md` and
`/home/mahrukh/rea-analysis/freedcamp/RECONSTRUCTION-SCOPE.md` (reference-only; not part of the app).

## Domain-flow documentation (read before planning, implementing, reviewing or testing)

- `DOMAIN_FLOW.md` — requirements, boundaries, pages, entities, handoffs, terminal outcomes.
- `docs/domain/INDEX.md` — canonical reading lane and file ownership.
- `docs/domain/UTILITY_TRACEABILITY.md` — full inventory, purposes, consumers, branches, edge cases, evidence.
- `docs/domain/ENTITY_LIFECYCLES.md`, `API_TO_GUI_MAP.md`, `PAGE_CONNECTIONS.md`, `OPEN_GAPS.md`.

Keep required, proposed, accepted-design, statically traced, runtime-verified and unresolved statuses distinct.
A structural checker pass is not behavioral proof. Update the affected docs in the same change as any
route, action, tool, gatekeeper, lifecycle, permission or backup-source change.

## Commands

```bash
export PATH="$HOME/.local/opt/node-v24.22.1-linux-x64/bin:$PATH"
npm install
npx prisma generate
npm run dev          # Next dev server
npm run build        # production build
npm run lint
npm run typecheck        # scoped + bounded; see .claude/rules/typecheck.md
npm run mcp          # stdio MCP subprocess (needs MCP_API_KEY, MCP_COMPANY_ID)
```

Database:

```bash
npm run db:push      # push schema (development stage — no migrations yet)
npm run db:migrate   # only after the project is finalized
```

Docker (development stage; the stack pushes the schema, no migrations):

```bash
cp .env.docker.example .env.docker
docker compose --env-file .env.docker up -d --build
```

See `DOCKER-DEPLOYMENT.md` and `.claude/rules/deployment.md`. The stack runs postgres, a one-shot
`migrate` service, the app on host port 3200, and HTTP cron containers. Health: `/api/health`.
MCP over HTTP: `/api/mcp` (stdio is not shipped in the runtime image).

## Mandatory rules

Read `RULES.md` and the matching `.claude/rules/*.md` before touching that area.
The non-negotiables:

- Gatekeeper architecture: one mutation gateway per domain; GUI and MCP both call it.
- GUI rules: canonical shared components, `notify` feedback, nav from `nav-sections.ts`, scannable views with details-on-demand (`gui-design.md`).
- MCP parity: shared query filters, presenters and gatekeepers; no duplicated validation.
- Auth/RBAC: client/server barrel boundary; `requireWriteGate` for creates.
- Data safety: bounded pipelines, audited deletes, identity/date validation.

## UI system

Vibrant & Block-based: tokens in `src/app/globals.css`, Lexend Mega headings + Public Sans body.
Shared controls: `AssigneePicker`, `DateTimePicker`, `TagInput`, `BlockSelect`, `SearchableSelect`,
`NotifyForm`. Use the shared components; do not reintroduce native dropdowns or bare date inputs.

## Architecture

```
src/modules/auth-session   Portable JWT sessions, email tokens, invites
src/modules/auth-rbac      Portable page registry, templates, overrides, approval gates
src/modules/google-drive   Portable Drive auth, connection, upload, sharing
src/modules/mcp            Portable MCP server: registry, dispatch, stdio/HTTP transports
src/modules/backup         Portable encrypted backup/restore, data-source registry, storage
src/modules/auth-session/email  Portable Resend email (reset, invite, welcome, approvals)
src/lib/backup             App bridge: registers company-scoped backup sources
src/lib/auth               App bridge: session -> user, page definitions, permission matrix
src/lib/company            Active workspace resolution, starter workspace seeding
src/lib/mutations          Domain gatekeepers (the only DB writers)
src/lib/tasks              Task schema, shared WHERE builder and presenter
src/lib/mcp                App bridge: callbacks, tool registration, tools/{domain}
src/app/(auth)             Login, register
src/app/(dashboard)        Workspace shell, tasks, account, admin, placeholders
prisma/schema.prisma       Foundation + Freedcamp domain model
src/lib/notifications/email-alerts.ts  Assignee-only email alerts + dedupe
scripts/send-due-alerts.ts             Cron entry for due/overdue alerts
```

Key boundaries:

- `@/modules/auth-rbac/client` and `@/modules/auth-session/client` are the only safe
  imports for `"use client"` files. Root barrels pull in Prisma/pg.
- `src/modules/mcp/**` must never import `@/lib`, `@/app`, `@/components`, or `next/*`.
  Tool handlers live in `src/lib/mcp/tools/`.
- `Company` = Freedcamp workspace. Groups → projects → apps → items.
- Files use Google Drive (`CompanyGoogleDrive`), not S3.
- MCP keys start read-only. Each key has its own write setting, including keys owned by SUPER_ADMIN.

## MCP parity

Every business GUI function has an MCP tool that calls the same shared gatekeeper/service.
The exceptions are intentionally GUI-only: login/register/password reset, workspace creation,
MCP API-key creation/revocation (an agent must not mint its own credentials), and the per-user
document notes-seen marker (view state, written by the GUI; `documents.get` reads it).

## UI themes and task views

- Default theme: **Flat Design** (`data-theme="flat"`).
- Optional **Vibrant & Block-based** theme via the top-right Flat/Block toggle; persisted in `localStorage`.
- Tasks support list, board, table and Eisenhower-matrix views (`/tasks?view=…`), task-list creation, rename, archive and delete.
- Subtasks (`Task.parentId`), parent reassignment, list moves, drag-and-drop in the list view (drop on a list header = move list, drop on a task = make subtask), bulk archive/unarchive/move/delete, task archive (`Task.archivedAt`), archived tasks and archived task lists at `/tasks?archived=1`.
- Task statuses: `NO_PROGRESS`, `IN_PROGRESS`, `COMPLETED` (stamps `completedAt`), `CLOSED`. Closing preserves an existing `completedAt` and stamps it when absent, without forcing progress to 100.
- Hierarchy is visible everywhere: the list view nests subtasks under their parent with indentation (`buildRows`), parent rows carry a live subtask-count badge, and a subtask whose parent is outside the visible list shows `↳ parent title`. Board/table/matrix show the same badge and parent line; the task drawer and `/tasks/[id]` show a hierarchy block with the parent link and child list.
- Project access override: `ProjectMember.accessOverride` (INHERIT / READ_ONLY / COMMENT / READ_WRITE) refines the workspace role per project; enforced by `getProjectAccess`/`assertProjectWrite`/`assertProjectComment` in gatekeepers, GUI and MCP. Owners and workspace admins always have write.
- Members can be removed from a project (Members dialog, `projects.remove_member`) or from the workspace (Users page, `users.remove_member`; guards: not self, not a project owner, never the last super admin).
- Filters can be saved by name (`SavedSearch`, appKey `tasks`) and reapplied from the Filters panel.
- Eisenhower quadrant (`Task.quadrant`: DO_FIRST / SCHEDULE / DELEGATE / ELIMINATE) is a nullable classification independent of workflow status; editable inline in every view, filterable, and shown in the matrix view.
- The list view groups tasks under their task list (project + list heading, per-list counts, empty lists included).
- Table view has a persisted column picker; search and filters (project/list/status/priority/quadrant/assignee/due) carry across views.

## TypeScript checks

Use `npm run typecheck` (scoped `tsconfig.typecheck.json`, incremental, 4 GiB heap, 240 s timeout). Avoid bare `tsc --noEmit`; it scans `.next` and generated Prisma output. See `.claude/rules/typecheck.md`.

## Personal edition

No plan tiers, no feature gating, no billing. Every implemented feature is available to every workspace member; access is controlled only by RBAC.

## Documents and markdown

- `ProjectDocument` + `DocumentAttachment`; page `/documents`.
- Drawer: MDXEditor with Formatted/Markdown toggle, multi-level outline with per-heading and all-level collapse/expand, voice-note recording, attachments.
- Passage notes render yellow marks; selecting a note (or clicking its mark) turns that note's passage pink and scrolls it into view. Replies highlight their root note's passage.
- The Notes panel has a **Show unanchored (N)** filter listing threads whose root note has no passage (replies inherit the root's anchored state). Notes with no passage are whole-document notes and never highlight.
- `DocumentNoteRead` stores each user's notes-seen time. Notes by other people created after it show a New badge, a count on the Notes button, a "Jump to first new" action and an explicit **Mark all read** button; nothing is marked read automatically on open or close. This is GUI-only view state (not approval-gated, no MCP write tool); `documents.get` exposes `notesSeenAt` and `unreadNoteIds`. Backup source: `document-note-reads`.
- Diagrams: Insert diagram in Documents adds an editable React Flow canvas stored as a versioned `tms-diagram` Markdown block. The toolbar edits diagram title/canvas background, adds eleven node shapes with multiline labels, templates, text alignment/size, ten colors, edge routing/line style/arrows/color/animation, multi-select alignment/connect, duplicate, tidy down/right, snap grid, minimap and full screen. The reader/preview render it with full screen, and `documents.get` / `documents.update` expose the same content. Diagram validation runs at the shared document gatekeeper.
- Mermaid to React Flow: Insert Mermaid adds a `mermaid` block (or stored `tms-mermaid` JSON) with a source editor (line numbers, Auto-update toggle, Docs link, Snippets) beside a converted React Flow canvas. Supports Mermaid YAML frontmatter, `@{ shape: ... }` node metadata, shapes, `style`/`classDef`/`class` arbitrary hex/named colors, multiline labels and edge labels/styles. Toolbar: Themes, Direction (TB/LR/BT/RL), Auto layout, Fit/1:1, shape/fill/border/text color/alignment/size, align/distribute, duplicate, delete, lock/unlock, front/back, edge routing/style/arrows/color/animation, Export PNG and full screen; double-click focuses the label editor. Reader/preview render both `mermaid` and `tms-mermaid` blocks and respect theme. `documents.update` validates `tms-mermaid` state.
- Gatekeeper: `src/lib/mutations/documents.ts`; MCP: `documents.*`.
- Long description fields use `MarkdownField` / `MarkdownView`.

## Runtime evidence

See `docs/domain/RUNTIME_VERIFICATION.md` (Postgres, browser, MCP stdio, cron, Resend).
Google Drive OAuth is blocked until the callback URI is registered.

## Current slice

Implemented: auth (login/register/session, Google sign-in, forgot/reset password, invitations/accept),
email module (Resend), workspace shell + RBAC guards,
backup module (create/preview/restore/delete, DB + filesystem + Drive adapter),
tasks (statuses, multiple assignees, create-on-the-go tags, comments) with one gatekeeper,
MCP tools (shared gatekeepers): `tasks.list` / `tasks.create` / `tasks.update_status` / `tasks.comment`,
`backups.list` / `backups.create` / `backups.preview_restore` / `backups.restore` / `backups.delete`,
`users.list` / `users.invite` / `users.revoke_invitation`,
`account.get_alert_prefs` / `account.update_alert_prefs`,
email alerts (due soon, overdue, comment, mention, daily diary digest) for assignees + alert cron.
The digest and due alerts include only open tasks: not `CLOSED` (completed work remains open for review; custom
statuses are labels and never close a task), not archived, and in an active task list and project. Deleted
tasks are hard-deleted through the audited path and cannot appear. A member with the digest on receives the
diary instead of per-task due/overdue mail.
account page with MCP API keys and write toggle.

Next slices follow `../RECONSTRUCTION-SCOPE.md`: discussions, files (Drive), calendar,
time, settings/admin, search/filters, table view and documents.
