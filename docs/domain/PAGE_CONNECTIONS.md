# Page Connections — Consologist TMS

Last checked: 2026-11-19. Sources: `src/app/**/page.tsx`, `src/app/**/route.ts`, `src/lib/nav/nav-sections.ts`, `src/proxy.ts`, `src/app/(dashboard)/layout.tsx`.

## Route Inventory (32 pages + 4 routes)

| ID                 | Route                        | File                                                 | Access                                         | Status      | Creates / reads / updates / hands off                                            |
| ------------------ | ---------------------------- | ---------------------------------------------------- | ---------------------------------------------- | ----------- | -------------------------------------------------------------------------------- |
| PAGE-ROOT          | `/`                          | `src/app/page.tsx`                                   | public                                         | implemented | Redirects to `/dashboard`                                                        |
| PAGE-LOGIN         | `/login`                     | `src/app/(auth)/login/page.tsx`                      | public                                         | implemented | Reads `User`; creates `Session`; hands to `returnTo`                             |
| PAGE-REGISTER      | `/register`                  | `src/app/(auth)/register/page.tsx`                   | public                                         | implemented | Creates `User`, `Company`, role, starter group/project/list/apps                 |
| PAGE-FORGOT        | `/forgot-password`           | `src/app/(auth)/forgot-password/page.tsx`            | public                                         | implemented | Creates `EmailToken`; sends reset email                                          |
| PAGE-RESET         | `/reset-password`            | `src/app/(auth)/reset-password/page.tsx`             | public + token                                 | implemented | Consumes token; updates password; deletes sessions                               |
| PAGE-ACCEPT        | `/accept-invite`             | `src/app/accept-invite/page.tsx`                     | public + token                                 | implemented | Updates user; upserts `UserCompanyRole`; marks invitation accepted; session      |
| PAGE-NEW-WS        | `/companies/new`             | `src/app/companies/new/page.tsx`                     | authenticated, no workspace                    | implemented | Creates workspace + role + starter data                                          |
| PAGE-HOME          | `/dashboard`                 | `src/app/(dashboard)/dashboard/page.tsx`             | pageKey `dashboard`                            | implemented | Reads project/task/in-progress counts                                            |
| PAGE-TASKS         | `/tasks`                     | `src/app/(dashboard)/tasks/page.tsx`                 | pageKey `tasks`                                | implemented | Lists tasks; create form; inline status update                                   |
| PAGE-TASK-DETAIL   | `/tasks/[id]`                | `src/app/(dashboard)/tasks/[id]/page.tsx`            | pageKey `tasks` (prefix match)                 | implemented | Reads task/comments; status update; add comment                                  |
| PAGE-ACCOUNT       | `/manage/account`            | `src/app/(dashboard)/manage/account/page.tsx`        | pageKey `manage-account`, always accessible    | implemented | Editable account-wide name; MCP keys and per-key write access; email alert prefs |
| PAGE-USERS         | `/manage-system/users`       | `src/app/(dashboard)/manage-system/users/page.tsx`   | pageKey `manage-system-users`                  | implemented | Members/invitations; invite; revoke                                              |
| PAGE-BACKUPS       | `/manage-system/backups`     | `src/app/(dashboard)/manage-system/backups/page.tsx` | pageKey `manage-system-backups`                | implemented | Create/list/preview/restore/delete                                               |
| PAGE-PROJECTS      | `/projects`                  | placeholder                                          | pageKey `projects`                             | placeholder | None                                                                             |
| PAGE-DISCUSSIONS   | `/discussions`               | placeholder                                          | pageKey `discussions`                          | placeholder | None                                                                             |
| PAGE-FILES         | `/files`                     | placeholder                                          | pageKey `files`                                | placeholder | None                                                                             |
| PAGE-CALENDAR      | `/dashboard/calendar`        | placeholder                                          | pageKey `dashboard-calendar`                   | placeholder | None                                                                             |
| PAGE-TIME          | `/dashboard/time`            | placeholder                                          | pageKey `dashboard-time`                       | placeholder | None                                                                             |
| PAGE-WIDGETS       | `/dashboard/widgets`         | placeholder                                          | pageKey `dashboard-widgets`, always accessible | placeholder | None                                                                             |
| PAGE-NOTIFICATIONS | `/notifications`             | placeholder                                          | pageKey `notifications`                        | placeholder | None                                                                             |
| PAGE-CHAT          | `/chat`                      | placeholder                                          | pageKey `chat`                                 | placeholder | None                                                                             |
| PAGE-RECAP         | `/daily-recap`               | placeholder                                          | pageKey `daily-recap`                          | placeholder | None                                                                             |
| PAGE-ADMIN         | `/manage-system`             | placeholder                                          | pageKey `manage-system`                        | placeholder | None                                                                             |
| PAGE-PERMISSIONS   | `/manage-system/permissions` | placeholder                                          | pageKey `manage-system-permissions`            | placeholder | None                                                                             |
| PAGE-CRON          | `/api/cron/due-alerts`       | `src/app/api/cron/due-alerts/route.ts`               | `CRON_SECRET` bearer / `x-cron-secret`         | implemented | Runs `runDueAlerts`; returns `{dueSoon,overdue,scanned}`                         |

## Navigation Map (18 items, 17 unique pageKeys)

| Section    | Label         | Href                         | pageKey                     | Page exists? | Gating                          | Notes                           |
| ---------- | ------------- | ---------------------------- | --------------------------- | ------------ | ------------------------------- | ------------------------------- |
| Workspace  | Home          | `/dashboard`                 | `dashboard`                 | yes          | page permission                 | —                               |
| Workspace  | My Tasks      | `/dashboard/tasks`           | `dashboard-tasks`           | **no**       | page permission                 | Broken nav target (GAP-08)      |
| Workspace  | Calendar      | `/dashboard/calendar`        | `dashboard-calendar`        | placeholder  | page permission                 | —                               |
| Workspace  | Time          | `/dashboard/time`            | `dashboard-time`            | placeholder  | page permission                 | —                               |
| Workspace  | Widgets       | `/dashboard/widgets`         | `dashboard-widgets`         | placeholder  | always accessible               | Duplicate pageKey with Preview  |
| Projects   | Projects      | `/projects`                  | `projects`                  | placeholder  | page permission                 | —                               |
| Projects   | Task Board    | `/tasks`                     | `tasks`                     | yes          | page permission                 | Real work surface               |
| Projects   | Discussions   | `/discussions`               | `discussions`               | placeholder  | page permission                 | —                               |
| Projects   | Files         | `/files`                     | `files`                     | placeholder  | page permission                 | —                               |
| Activity   | Notifications | `/notifications`             | `notifications`             | placeholder  | page permission                 | In-app Notification rows unread |
| Activity   | Chat          | `/chat`                      | `chat`                      | placeholder  | page permission                 | —                               |
| Activity   | Daily Recap   | `/daily-recap`               | `daily-recap`               | placeholder  | page permission                 | —                               |
| My Account | My Account    | `/manage/account`            | `manage-account`            | yes          | always accessible               | —                               |
| My Account | Manage System | `/manage-system`             | `manage-system`             | placeholder  | adminOnly nav + page permission | —                               |
| My Account | Users         | `/manage-system/users`       | `manage-system-users`       | yes          | adminOnly nav + page permission | —                               |
| My Account | Permissions   | `/manage-system/permissions` | `manage-system-permissions` | placeholder  | adminOnly nav + page permission | —                               |
| My Account | Backups       | `/manage-system/backups`     | `manage-system-backups`     | yes          | adminOnly nav + page permission | —                               |
| My Account | Preview       | `/dashboard/widgets`         | `dashboard-widgets`         | placeholder  | always accessible               | Duplicate of Widgets            |

Admin nav visibility: `Role.ADMIN` or `Role.SUPER_ADMIN` from `UserCompanyRole`. It is a UX filter; page checks remain authoritative.

## Access and Handoff Flow

```mermaid
flowchart TD
    R["Request"] --> P["proxy.ts: public / passthrough / protected"]
    P -->|valid JWT| L["(dashboard)/layout.tsx"]
    P -->|missing/invalid| LGN["/login?returnTo=..."]
    L --> A["requireAuth + getActiveCompany"]
    A -->|no company, pending invite| ACC["/accept-invite?token=..."]
    A -->|no company, no invite| NEW["/companies/new"]
    A --> PR["registerAppPages + page permissions"]
    PR -->|allowed| C["Page content + PageAccessGuard"]
    PR -->|NONE| RED["Redirect to first allowed page"]
    C --> ACT["Server action: requireCompany + requireWriteGate"]
    ACT --> GK["Gatekeeper transaction"]
    GK --> DB["Prisma"]
```

## Page-Level 0 / 1 / N Handling

| Surface                   | 0 case                                                       | 1 case                        | N case                           | Evidence                      |
| ------------------------- | ------------------------------------------------------------ | ----------------------------- | -------------------------------- | ----------------------------- |
| Projects on `/tasks` form | Message "Create a project with a task list first"; no submit | One project/list preselected  | Full selectors                   | `task-form.tsx`; static       |
| Assignees on task form    | Empty multi-select; task unassigned                          | One member selectable         | Multiple selectable (`multiple`) | `task-form.tsx`; static       |
| Tags on task form         | Empty input accepted                                         | Single tag                    | Comma-separated list up to 20    | `schema.ts`; static           |
| Tasks list                | "No tasks yet."                                              | One row                       | Table, max 50 per page           | `tasks/page.tsx`; static      |
| Comments on task detail   | "No comments yet."                                           | One comment card              | Comment list                     | `tasks/[id]/page.tsx`; static |
| Backups list              | "No backups yet."                                            | One row + restore `<details>` | Table + restore details per row  | `backups/page.tsx`; static    |
| Members/invitations       | Empty message/zero count                                     | One row                       | Lists                            | `users/page.tsx`; static      |
| Nav sections              | Section hidden when no items after filtering                 | One item                      | Full list                        | `layout.tsx`; static          |

## Cross-Page Handoffs

| From                     | To                         | Trigger                     | Payload             | Failure / recovery                                                                      | Benefit           |
| ------------------------ | -------------------------- | --------------------------- | ------------------- | --------------------------------------------------------------------------------------- | ----------------- |
| `/login`                 | `returnTo` or `/dashboard` | valid credentials           | session cookie      | invalid → login error                                                                   | Session           |
| `/register`              | `/dashboard`               | account + workspace created | session cookie      | invalid/existing → register error                                                       | First workspace   |
| `/companies/new`         | `/dashboard`               | workspace created           | session cookie      | action throws on DB error                                                               | Workspace         |
| `/forgot-password`       | `/reset-password?token=`   | email exists                | one-time token      | email failure logged, generic response                                                  | Reset             |
| `/reset-password`        | `/login`                   | token consumed              | password updated    | invalid/expired → reset error                                                           | Recovery          |
| `/manage-system/users`   | `/accept-invite?token=`    | invite created              | invitation email    | email failure leaves invitation; admin can resend only by re-invite (blocked if active) | Membership        |
| `/tasks`                 | `/tasks/[id]`              | row title / new-tab icon    | task id             | missing task → `notFound()`                                                             | Detail + comments |
| `/manage-system/backups` | same page                  | preview/restore/delete      | backup id, password | errors returned via `notify`                                                            | Data protection   |
| `/manage/account`        | MCP subprocess             | key created                 | raw key shown once  | key not retrievable later                                                               | MCP auth          |
| Cron                     | email recipients           | schedule                    | due tasks           | no retry after failure                                                                  | Alerts            |

## Known Navigation Defects

| Defect                                                   | Evidence                                                   | Impact                                | Decision                              |
| -------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------- | ------------------------------------- |
| `/dashboard/tasks` nav item has no page                  | `nav-sections.ts` vs route inventory                       | 404 from primary nav                  | Fix route or remove nav item (GAP-08) |
| `/dashboard/widgets` listed twice (`Widgets`, `Preview`) | `nav-sections.ts`                                          | Duplicate nav entry with same pageKey | Consolidate (open gap)                |
| Admin/permissions pages are placeholders                 | route files                                                | Admin cannot manage RBAC/templates    | Implement or hide (GAP-09)            |
| In-app notifications have no reader                      | `Notification` model/service; `/notifications` placeholder | Created rows are unconsumed           | Wire or remove (ORPH-04)              |

## Mobile layout checks

Use the same route inventory and permission matrix on phones, tablets and desktop. Responsive presentation must not add privileges, change saved data or require a separate MCP path.

- Test 320px and 390px portrait, short landscape, tablet and desktop. Check both themes and long names. The page must not scroll sideways; wide tables and diagrams may scroll or pan inside their own region.
- Open the navigation menu, follow an allowed link, and return. Verify touch access without hover. Focus form fields, scroll through a tall dialog, and reach submit and cancel with the keyboard open.
- Exercise a task detail and its actions, a project, a file, a document and its notes, calendar controls, and an administrative form. Check that rotating the device preserves drafts and selections.

## Verification

- Route inventory generated by `find src/app -name page.tsx -o -name route.ts` (24 + 1).
- Nav inventory generated from `nav-sections.ts` (18 items).
- Cross-check performed by comparing nav hrefs to route filenames; one missing route, one duplicate pageKey.
- No browser runtime test was run.

The Documents page links to its archived list at `/documents?archived=1`. Both lists preserve the project filter during paging and open the same document drawer. Archive, Restore and Delete refresh list membership. The help link opens `/htmldocs/documents.html`.

The Tasks list, board, table and matrix share `/tasks?includeClosed=1`. Changing views carries the toggle and search filters forward. A Closed status filter opens a closed-only view. Task details stay accessible by ID. Matching results beyond 500 tasks are accessible through Previous and Next.

### Task moves

In Tasks → List, selecting rows opens the destination picker. It lists active project/list pairs across visible projects even when the page is filtered to one project. Task details also expose Project and Task list in Edit.

### Document notes

Opening a document shows the full-width reader with optional Outline, Notes and Attachments panels. Select text to create an anchored note, or click its highlight to open associated notes. Clicking a Mermaid node, group or edge links the note composer to that entity; entity note badges, Show on chart and full-screen note rails highlight and display the same threads, including nested replies, New badges, reply controls and a Hide notes/Show notes toggle. Edit opens the Markdown editor. Save returns to the reader.

#### Unified notes panel

DOC-NP (required) · Use the same compact panel in `document-drawer.tsx` and `mermaid-flow-canvas.tsx`, inline and full screen in both reader and editor. Keep the toolbar pinned while threads scroll.

- **First unread**, **Previous unread** and **Next unread** focus the exact unread entry in thread order, including nested replies. Reveal its root’s passage or chart object when available. Navigation never marks anything read. **Mark all read** explicitly covers the entire document, including hidden threads, for this caller only.
- Keep passage focus, **Show unanchored** and **Show all notes** in the drawer. On a diagram, select a node, group or edge to filter; **All notes** restores that diagram. Keep the [existing visibility rules](#mermaid-diagrams). Show a separate unread count beside the existing count on highlights and objects, even when only replies are new.
- Readers can inspect and play notes. Writers can start a text or voice thread on a saved object, reply with text or voice at any depth, [re-anchor a root](#re-anchor-a-thread) or confirm deletion of an individual note without entering a reason. Delete replies first. See [write and read contracts](API_TO_GUI_MAP.md#unified-notes-panel).

#### Re-anchor a thread

DOC-RA (required) · `/documents` → open the saved document → **Notes** panel or full-screen chart rail. A writer chooses **Re-anchor** on a text or audio root, not a reply. Use Notes for general notes and threads whose old target no longer resolves. Readers without write access can follow threads but cannot move them.

1. Keep the original thread visible. Select rendered text in the saved document or a Mermaid node, group or edge. Selection previews a destination; it does not create a note or edit the chart.
2. **Cancel** clears the selection without a write. **Confirm** requires a valid target and submits the [root and both anchors](API_TO_GUI_MAP.md#re-anchor-a-thread).
3. On success refresh Notes and the rail. The same thread now opens at the new highlight or via **Show on chart**, not at the old location. Pending approval is not success. On conflict reload the thread and saved content, then select and confirm again.

### Mermaid diagrams

**Required:** Documents → Open and Documents → Edit show the same native Mermaid drawing. Writers can edit directly in either place. Nonwriters have read-only access: pan, zoom, fit, open full screen and inspect notes.
- **Find in flowchart:** Open Find in either the reader or editor, type text and see every matching node, group and connection label. Click a result or use Previous/Next (Enter/Shift+Enter) to select and center the related object.


- **Reader:** Changes stay in a local draft. Save submits the [versioned document change](ENTITY_LIFECYCLES.md#mermaid-diagrams); Cancel discards it and restores the saved chart.
- **Flowcharts:** Add Node creates a standalone step. Select an unlocked node → Add connected node to branch from it. Select a connection → click its + to insert a step, or drag either endpoint circle onto another unlocked node. Dropping on empty space cancels. The original connection keeps its notes and label on the first segment.
- **Document edit:** Use Insert Mermaid to search for a template or edit an existing diagram. Save with the rest of the document. Code starts collapsed for every family. Expand it for source, line numbers, Auto-update, Docs and Snippets.
- **Either view:** Drag or use arrow keys to offset an item on the native chart. Reset returns it to Mermaid’s position. Node and connection labels update the chart only when the field loses focus and the text has changed. Label, shape and color changes retain pan and zoom. Keep the last drawing visible until the new drawing and its targets are ready. Fit diagram recenters it.

Show notes → select a saved item to inspect its thread. Writers can comment or reply. Save new items or changed source before attaching a note. After a [diagram-only update](API_TO_GUI_MAP.md#diagram-only-updates), reopen the document to check the change. Show on chart should still open the original thread after a stored node is renamed, restyled or moved.

Diagram notes start hidden inline and open on each full-screen entry. The first inline selection opens notes. Hide notes or Close notes keeps the rail closed across selections until Show notes; selection still updates the filter. Click the background or All notes to see the whole diagram's threads again. Closing full screen restores the inline visibility setting. Ctrl/⌘-click two unlocked nodes to align, or three or more to distribute.

Flowchart tools include theme, direction, auto layout, 1:1 zoom, align/distribute, node and edge styling, duplicate, delete, lock, ordering and PNG export. Double-click a node to edit its label.

### PDF Tools

- Route `/tools` (pageKey `tools`) appears in the **Tools** nav section as **PDF Tools** (desktop and mobile share `nav-sections.ts`).
- Page loads the tool catalog grouped into Organize Pages, Combine & Overlay, Text & Markup, Images and Document, plus the 20 latest runs per tool. Each tool opens a dialog with file inputs, option fields, input preview, current-run output, preview/download and per-tool history (including failed runs) with audited delete.
- Output links use `GET /api/tools/outputs/[id]`, requiring `tools` page access; `?download=1` switches to attachment disposition.
- Permission template page `tools` may require approval: `runPdfToolAction` stores a `PendingApproval` (`tools.pdf_run`) with base64 inputs; approval executes the same gatekeeper.
