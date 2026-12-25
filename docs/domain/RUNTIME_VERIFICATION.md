# Runtime Verification — Consologist TMS

Date: 2026-11-20
Database: PostgreSQL `consologist_tms_verify` at `127.0.0.1:5434`
Runtime: Node 24.22.1, Next.js dev server, Chromium 153 (headless, REA CDP capture)
Auth accounts: `tms.owner@example.com` (SUPER_ADMIN), `tms.member@example.com` (WRITE)

## Migrations applied

1. `20261119000000_init`
2. `20261120000000_google_drive_preference` (`preferLocalStorage`)
3. `20261120010000_comment_project_relation` (`comments.project_id` FK)

## Browser-verified flows (real UI, real DB)

| Flow                                                 | Result                                                                                     | Evidence                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------- |
| Register user + workspace                            | ✅ dashboard with starter project                                                          | `/dashboard`                             |
| Login, logout, re-login                              | ✅ session cookie honored                                                                  | `/login`                                 |
| Workspace switcher                                   | ✅ rendered with membership                                                                | header                                   |
| Plan tiers                                           | ~~Removed~~ personal edition: no tiers, no billing, no gating                              | schema + UI                              |
| Create group + project                               | ✅ project with list/apps                                                                  | `/projects`                              |
| Invite user + accept invite                          | ✅ membership + WRITE template assigned                                                    | `/manage-system/users`, `/accept-invite` |
| RBAC template assignment                             | ✅ member moved WRITE → READ_ONLY                                                          | `/manage-system/permissions`             |
| Custom status creation                               | ✅ available to all members                                                                | `/manage-system/statuses`                |
| Task create with 2 assignees, tags, custom status    | ✅ all persisted                                                                           | `/tasks`                                 |
| Inline status change                                 | ✅ `AuditLog` STATUS_CHANGE row                                                            | `/tasks`                                 |
| Comment with `@mention`                              | ✅ comment stored; mention alert row                                                       | `/tasks/3`                               |
| Tag attach/detach                                    | ✅ join rows; detach button                                                                | `/tasks/3`                               |
| Approval flow                                        | ✅ member create → PENDING; owner approve → task created, APPROVED                         | `/manage-system/approvals`               |
| Task delete with reason                              | ✅ task removed + `DeletionAudit`                                                          | task detail                              |
| Comment delete with reason                           | ✅ comment removed + `DeletionAudit`                                                       | task detail                              |
| Tag rename/delete                                    | ✅ renamed `extra` → `extras`                                                              | `/manage-system/tags`                    |
| Backup create                                        | ✅ 37 sources, DB + filesystem, 2.9 KB                                                     | `/manage-system/backups`                 |
| Backup preview                                       | ✅ source/row counts, missing/extra sources                                                | `/manage-system/backups`                 |
| Backup restore (full)                                | ✅ task/list/assignee/tag/comment recreated with remapped IDs; safety backup created first | `/manage-system/backups`                 |
| Backup schedule save                                 | ✅ interval/retention persisted                                                            | `/manage-system/backups`                 |
| Scheduled backup cron                                | ✅ `backups:schedule` created backup #9, advanced `next_run_at`                            | script                                   |
| Notifications list + mark read                       | ✅ unread → 0                                                                              | `/notifications`                         |
| Discussions create/list                              | ✅ discussion row                                                                          | `/discussions`                           |
| Calendar create/list                                 | ✅ event row (UTC-normalized)                                                              | `/dashboard/calendar`                    |
| Time create/list                                     | ✅ 45m record, totals                                                                      | `/dashboard/time`                        |
| Chat send/list                                       | ✅ message row                                                                             | `/chat`                                  |
| Widgets / Daily recap / Manage / Audit / Drive pages | ✅ render with real data                                                                   | multiple                                 |

## MCP stdio verification (real subprocess, real DB)

- `initialize` ✅, `tools/list` ✅ (37 tools)
- READ: `tasks.list`, `backups.list`, `tags.list`, `permissions.list`, `files.list` ✅
- WRITE: `tasks.create` (multi-assignee + tags + custom status) ✅
- `tasks.update_status` ✅, `tasks.comment` ✅, `tasks.delete` ✅ (audit row)
- `tags.attach` ✅, `permissions.assign_template` ✅
- `discussions.create`, `calendar.create`, `time.create`, `chat.send`, `notifications.mark_read` ✅
- `users.invite` ✅
- `backups.create` ✅
- `files.upload` ✅ fails closed with "Google Drive is not connected"

## Email

- Resend accepted a real send to the configured account owner: `EMAIL_ACCEPTED`.
- Alerts to `example.com` were rejected by Resend, recorded as `FAILED` with attempts/error and retry state — correct fail-closed behavior.

## Google Drive

- Connect route reaches Google with the configured client ID and asks for Drive scope.
- **Blocked:** Google returns `redirect_uri_mismatch` because the accountant OAuth client does not have `http://localhost:3000/api/google-drive/callback` registered.
- Consequence: Drive connection, file upload success, and Drive backup destination remain unverified until the redirect URI is registered or a dedicated OAuth client is provided.

## Defects found and fixed during runtime testing

1. Missing `CompanyGoogleDrive.preferLocalStorage` (drive module expected it).
2. Backup child-source company filters assumed parent had `companyId`; fixed with nested group filters.
3. `Comment` lacked a Project relation; added FK.
4. Task `customStatusId` was not remapped on restore.
5. Backup dependencies missed `users` for sources remapping user IDs; restore failed with missing ID maps.
6. Application catalog and link fields were not remapped; added applications source + remaps.
7. MCP stdio exited before in-flight requests; now drains pending requests.
8. Duplicate form field IDs in repeated forms; now prefixed by action ID.
9. Restore form controls had no unique IDs; added per-backup IDs.

## Limits

- Single-node local Postgres; no multi-instance rate-limit test.
- Same-server restore only; cross-database restore with different IDs not rehearsed.
- No Drive OAuth completion, so no Drive upload/backup test.
- Original Freedcamp `/iapi` surface, CRM, invoices, passwords, SSO, white label, 2FA remain out of scope.

## Public domain and Cloudflare tunnel (2026-11-20)

| Item       | Value                                                                  |
| ---------- | ---------------------------------------------------------------------- |
| Public URL | `https://tms.consologist.com`                                          |
| Tunnel     | `tms-consologist` (`f5849aa5-d146-4833-b4f4-8737cfa9201d`)             |
| Config     | `~/.cloudflared/tms-config.yml`                                        |
| Origin     | `http://127.0.0.1:3000`                                                |
| DNS        | CNAME `tms.consologist.com` → tunnel                                   |
| App env    | `APP_URL=https://tms.consologist.com`, Drive callback on the same host |

Verified: `curl` returns 200 with Next.js headers; headless Chromium loads the login page from the public hostname and renders the expected controls.

Run after reboot:

```bash
cloudflared --config ~/.cloudflared/tms-config.yml tunnel run
```

Google Drive OAuth still needs `https://tms.consologist.com/api/google-drive/callback` registered in the Google OAuth client (GAP-R10).

## UI refactor — Vibrant & Block-based (2026-11-20)

- Design system: three-layer tokens in `src/app/globals.css`, fonts Lexend Mega + Public Sans, block borders/shadows, accessible palette (primary 7.10:1, lime 15.18:1, pink 4.52:1, cyan 8.67:1, orange 8.00:1, muted 6.81:1).
- New shared components: `AssigneePicker`, `DateTimePicker`, `TagInput`, `BlockSelect`, active `SidebarNav`, mobile drawer.
- Refactored: auth shell, dashboard shell/home, tasks page/form/list/detail, projects, discussions, calendar, time, files, chat, notifications, widgets, account, users, permissions, approvals, audit, statuses, tags, backups, drive, documents.
- Functional picker test: created `UI Picker Task` through the browser with 1 assignee, 2 tags, In Progress, High, custom status Blocked, due 2026-11-25; database confirmed each value.
- Mobile: 390×844 verified with no document horizontal overflow (`scrollWidth 390 = clientWidth 390`); mobile drawer opens with active highlighting.
- Screenshots: `/home/mahrukh/rea-analysis/freedcamp/ui-shots/` (desktop) and `ui-shots-mobile/` (390px).
- Verification: `tsc`, `eslint`, 9 unit tests, `next build` all pass.

### Selector changes

- `#assigneeIds` is now the picker trigger (was a native multi-select). `select_option` no longer applies; use the picker options (`role=option`).
- `#dueAt`, `#startAt`, `#endAt`, `#date` are date-picker triggers with hidden inputs of the same name.
- `#status`, `#priority`, `#customStatusId`, `#status-<taskId>` are `BlockSelect` triggers; their options expose `role=option`.
- IDs used by create forms, backups, comments, tags and permissions were preserved.

## Themes, task lists, board (2026-11-20)

| Check                | Result                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Default theme        | ✅ Flat Design (token set on load; no block flash)                                                                           |
| Theme switch         | ✅ top-right Flat / Block toggle; persists in `localStorage` (`tms-theme`)                                                   |
| Block theme retained | ✅ Vibrant & Block-based tokens/overrides                                                                                    |
| Create task list     | ✅ "Sprint Backlog" created under a project (DB row + toast)                                                                 |
| Rename/archive list  | ✅ actions wired; archive blocks non-empty lists                                                                             |
| Board view           | ✅ `/tasks?view=board` renders No Progress / In Progress / Completed columns                                                 |
| List view            | ✅ default `/tasks`, **grouped by task list** (project + list heading, count, Open list); filters via `projectId` / `listId` |
| MCP parity           | ✅ `task_lists.list/create/rename/archive`; approval handler for `TaskList`                                                  |
| Verification         | ✅ tsc, eslint, 9 tests, next build                                                                                          |

Evidence: `/home/mahrukh/rea-analysis/freedcamp/ui-theme/flat.png`, `block.png`, `list-settle.png`, `board-settle.png`.

## Documents (MDX editor, outline, voice) — 2026-11-20

| Check                       | Result                                                                                        |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| Project documents entity    | ✅ `ProjectDocument` + `DocumentAttachment` models, migration applied                         |
| Documents page              | ✅ `/documents`, create "Verification Doc" from UI                                            |
| Drawer                      | ✅ opens; MDXEditor loads; title/content save                                                 |
| Outline                     | ✅ headings detected (`Details`, `Deep section`); panel toggle and heading scroll wired       |
| Attachments                 | ✅ MCP attach `note.txt`; listed with size; download route `/api/documents/attachments/:id`   |
| Voice note                  | ✅ recorder/player UI wired; microphone capture not exercised in headless test                |
| Versioning                  | ✅ save bumped v2→v3; stale version rejected                                                  |
| Delete                      | ✅ MCP delete “Disposable Doc” created `DeletionAudit` `ProjectDocument`                      |
| MCP parity                  | ✅ `documents.list/get/create/update/delete/add_attachment/delete_attachment`                 |
| Markdown description fields | ✅ Task description, discussion body, project description, calendar description, task comment |
| Verification                | ✅ tsc, eslint, 9 tests, next build                                                           |

## Document note selection and unread replies — 2026-12-09

| Check              | Result                                                                                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Active passage     | ✅ selected note's `mark` gets `data-note-active`; pink style in `document-style.css`; replies highlight the root note's passage                                |
| Selection wiring   | ✅ clicking a note, its mark, "Show passage" or "Show parent passage" sets the active note and scrolls the passage into view                                    |
| Read marker        | ✅ explicit **Mark all read** button upserts `DocumentNoteRead` per document/user; `db push` applied locally                                                    |
| Unread computation | ✅ notes by other users after `lastSeenAt` are returned as `unreadNoteIds`; own notes excluded (verified against dev Postgres)                                  |
| New-reply UI       | ✅ New chip per unread note/reply, count on the Notes button, "Jump to first new" scrolls note + passage, Mark all read clears badges after the server confirms |
| Backup             | ✅ `document-note-reads` source registered; restore remaps document and user IDs                                                                                |
| Checks             | ✅ `npm run typecheck`, `npm run lint`, 5 document tests                                                                                                        |

## Personal edition (no tiers or billing)

The app is a personal tool: the `Plan` enum/column, feature gates, plan page and upgrade prompts were removed. Every member sees every implemented feature; RBAC still governs page access and approvals.

## Markdown/Formatted toggle, multi-level outline, task table (2026-11-20)

| Check                        | Result                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Markdown / Formatted toggle  | ✅ editor header toggle; source textarea shows raw markdown, formatted view restores editor                   |
| Toggle on description fields | ✅ same component used by task/discussion/project/calendar/comment fields                                     |
| Multi-level outline          | ✅ headings at every level (Verification → Details → Deep section → Deeper level) each get a collapse control |
| Collapse individual          | ✅ collapsing Deep section hides only its subtree; sibling headings remain                                    |
| Collapse / Expand all        | ✅ full tree collapses and restores                                                                           |
| Table view                   | ✅ `/tasks?view=table`; column picker saved in `localStorage`; Project column persisted after reload          |
| Search/filters               | ✅ search + project/list/status/priority/assignee/due filters; URL-persisted across List/Board/Table          |
| All task lists               | ✅ empty lists shown with “No tasks in this list yet.”                                                        |
| Personal edition             | ✅ plan enum/column, gates, plan page and upgrade prompts removed; no billing                                 |

## Task inline editing, preview folding, toolbar dropdown (2026-11-20)

| Check                       | Result                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| Edit from table             | ✅ pencil opens full editor; title changed and persisted                                    |
| Edit from list/board/detail | ✅ same `TaskEditButton` wired in every view                                                |
| Editable fields             | ✅ title, description, project, list, status, priority, due, custom status, assignees, tags |
| MCP parity                  | ✅ `tasks.update` with the same gatekeeper + approval handler                               |
| Heading dropdown            | ✅ Block type combobox shows Paragraph/Quote/Heading 1–6                                    |
| Preview mode                | ✅ formatted, collapsible preview with per-heading and all-level folding                    |
| Preview collapse            | ✅ collapsing Verification hides Details/Deep/Another; Expand all restores                  |

## Task editing all views + dropdown visibility (2026-11-20)

| Check               | Result                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------- |
| Edit button visible | ✅ list, board, table, task detail (“Edit” label / pencil)                                  |
| Detail edit         | ✅ `tasks/9` edited as its workspace owner                                                  |
| Assignee change     | ✅ picker option selected, `task_assignees` row created                                     |
| All task fields     | ✅ title, description, project, list, status, priority, due, custom status, assignees, tags |
| MCP parity          | ✅ `tasks.update`                                                                           |
| Block-type dropdown | ✅ visible above content (popup z-index 200); options Paragraph/Quote/Heading 1–6           |

## Inline task editing (2026-11-20)

| Check                  | Result                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------- |
| Detail Overview inline | ✅ all fields are inputs/selects with Save changes                                      |
| Editable fields        | title, project, list, status, priority, due, progress %, custom status, assignees, tags |
| Table row inline       | ✅ Edit expands an inline editor row; saved                                             |
| List / board           | ✅ same inline editor component                                                         |
| Progress               | ✅ manual 0–100 value persisted (65)                                                    |
| Block-type dropdown    | ✅ visible (screenshot `dropdown-fixed.png`)                                            |

## Lean tasks page + full inline editing (2026-11-20)

| Check                                                    | Result                                                                   |
| -------------------------------------------------------- | ------------------------------------------------------------------------ |
| Lean layout                                              | ✅ no large create/list cards; toolbar only (Filters / Lists / New task) |
| Filters hidden by default                                | ✅ open on demand                                                        |
| New task                                                 | ✅ right drawer                                                          |
| Lists manager                                            | ✅ on-demand panel (create/rename/archive)                               |
| Inline title                                             | ✅ edited, persisted                                                     |
| Inline status                                            | ✅ Completed → In Progress, persisted                                    |
| Inline tags                                              | ✅ `inline-tag` added, persisted                                         |
| Inline progress                                          | ✅ 40% persisted                                                         |
| Inline assignees/due/priority/custom status/project/list | ✅ same components in list, board, table                                 |
| Empty lists                                              | ✅ compact heading only                                                  |

### Document list management (2026-11-25)

A disposable PostgreSQL check exercised the MCP archive handler and shared queries, concurrent archive retries, restore, workspace and project scope, retained Markdown/version/attachment, and audited deletion with cascading attachment removal. A separate browser check mounted the row controls with a test action transport and exercised archive, restore, cancel, required reason and confirm. The full Next.js browser run timed out during local compilation.

### Closed task status (2026-11-30)

Verified against disposable PostgreSQL: a task marked Completed before the enum upgrade remained visible afterward. Closing preserved its completion date, the default query hid it, and both the visibility toggle and the Closed filter retrieved it. Reopening in the full edit gatekeeper returned it to the default list. A browser harness exercised the Tasks header, list and status picker against the database with a test transport, including counts and closing and reopening directly from the row.

### Task moves (2026-11-30)

A disposable PostgreSQL test covered moving between lists, transferring overlapping selections and archived descendants, retaining eligible assignees, moving comments, files and time, retrying and rejecting a read-only destination. A Microsoft Edge session against the production build signed in, moved one task and then two tasks from a project-filtered list, and found all three under their destination project.

### Document reader and notes (2026-12-01)

An authenticated Edge session against the production build and disposable PostgreSQL recorded and played an audio note using a simulated microphone, added a written note to the same formatted passage, reopened the document and opened both notes from the persisted highlight. It also added a whole-document note, navigated the outline and checked that closing panels restored the full reader width at 1200 and 390 pixels. A separate database check exercised the MCP text-note handler, reanchoring after edits, missing passages, stale-version rejection and backup source export/restore with remapped document IDs and intact audio.

### Document voice notes over MCP · 2026-12-02

A local PostgreSQL fixture held a 4,272-byte WebM voice note. The authenticated HTTP route and stdio server each returned the exact stored bytes and media type through the download call advertised by documents.get. Requests with a text note ID, a missing ID or another document ID returned only an error. The read query rejected other projects and workspaces, and a key without Documents page access received a permission error. The regression test in `src/lib/mcp/__tests__/document-audio.test.ts` covers discovery and the audio response.

### Edit your profile name · 2026-12-02

An authenticated Edge session saved a trimmed name under My Account → Profile, reloaded the page and saw the new name on an existing task comment and document note. A whitespace-only save showed validation feedback and preserved the draft. A disposable PostgreSQL transaction verified that the profile gatekeeper accepts a read-only member’s own name change, rejects an invalid workspace or supplied target user ID, and applies MCP approvals to the submitting user.

### Document note threads and overlap counts

An authenticated Edge session opened two overlapping notes on a line with bold text. Only the shared words carried a count of two. Opening the badge by keyboard showed both conversations, including a nested voice reply. A written reply created in the reader persisted after reopening, and clicking the non-overlapping words showed only their thread. The badge left the selectable document text intact.

A disposable PostgreSQL fixture exercised MCP creation by two authors, project access, invalid parent IDs, deletion of a note with replies, and whole-document deletion with an audit snapshot. A paged attachment backup restored new parent IDs for nested replies and preserved the recording bytes. The overlap regression in `src/lib/documents/passages.test.ts` also covers identical selections and Markdown formatting boundaries.

### Mermaid diagrams (2026-12-18)

Historical checks only. The [single native drawing and reader drafts](OPEN_GAPS.md#mermaid-diagrams) still require verification.

- Chromium checks against the dev server with Postgres: Insert Mermaid created a raw `mermaid` block, converted its flowchart into 4 nodes/4 edges, source edits re-converted and saved as `tms-mermaid`; screenshot-style source with YAML frontmatter, `@{ shape: rect }`, `style` hex colors and `classDef/class` produced 5 nodes/4 edges with inline fill/border/text colors; line numbers, Auto-update draft/Update diagram, Theme Dark, Direction Left to right, Snippets, shape/text/color/lock/duplicate/delete/full-screen and PNG export were exercised and persisted.
- Document/MCP unit tests cover Mermaid parsing, style colors, direction/layout helpers, Markdown validation, passage exclusion and `documents.update`/`documents.get` round-trip plus rejection of invalid raw and stored Mermaid blocks.
- Live MCP transport was not exercised for documents in this browser check.

### Mermaid entity notes (2026-12-19)

A Chromium check rendered a document-style Mermaid group with node, group and edge notes, verified note badges, active entity highlighting, node/group/edge selection, nested reply threads, New badges, reply controls, the full-screen diagram note rail and its notes visibility toggle. Unit tests cover diagram indexing, stable source keys, schema validation, gatekeeper acceptance/rejection of Mermaid entity anchors and the opt-in `documents.get` diagram catalog.

## PDF Tools (2026-12-25)

- Static + automated verification ran: `npx vitest run src/lib/tools/pdf/operations.test.ts src/lib/mutations/tools.test.ts` (29 tests) covering all 19 PDF operations, input validation, failed-run recording, audited deletion and metadata-only snapshots.
- Not yet runtime-verified: authenticated browser uploads/downloads against Postgres, approval-required PDF run execution, backup/restore with output bytes, and MCP server calls (`tools.*`). Treat those as statically traced only until exercised in a running stack.
