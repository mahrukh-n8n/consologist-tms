# Entity Lifecycles and Terminal Outcomes — Consologist TMS

Last checked: 2026-11-19. Derived from `prisma/schema.prisma`, `src/modules/**`, `src/lib/**`. No runtime execution.

## Entity Index

| Entity / stable ID                                                                                                                 | Exact status field(s)                      | Lifecycle owner  | Pages                   | APIs/functions                                  | Requirement / benefit              |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ---------------- | ----------------------- | ----------------------------------------------- | ---------------------------------- |
| ENT-SESSION `Session`                                                                                                              | expiry only (`expiresAt`)                  | auth-session     | `/login`, `/logout`     | `createSession`, `getSession`, `destroySession` | Revocable login                    |
| ENT-TOKEN `EmailToken`                                                                                                             | `consumedAt`, `expiresAt`                  | auth-session     | reset                   | `createEmailToken`, `consumeEmailToken`         | One-time reset                     |
| ENT-INVITE `Invitation`                                                                                                            | `accepted`, `expiresAt`                    | membership       | users, accept           | `gkInviteUser`, `acceptInviteAction`            | Onboarding                         |
| ENT-ROLE `UserCompanyRole`                                                                                                         | `Role` (READ_ONLY…SUPER_ADMIN)             | auth-rbac        | shell                   | `getUserRole`                                   | Admin bypass/nav                   |
| ENT-RBAC template/override/assignment/audit                                                                                        | `AccessLevel`, `requiresApproval`          | auth-rbac        | permissions placeholder | `assignment-service`                            | Page authorization                 |
| ENT-TASK `Task`                                                                                                                    | `status`, `progress`, `completedAt`        | task domain      | tasks/detail            | `gkCreateTask`, `gkUpdateTaskStatus`            | Work item                          |
| ENT-ASSIGNEE `TaskAssignee`                                                                                                        | row presence                               | task domain      | tasks/detail            | `gkCreateTask`, query include                   | Multiple owners + alert recipients |
| ENT-TAG `Tag` / `TaskTag`                                                                                                          | row presence                               | task domain      | tasks                   | `gkCreateTask` upsert                           | Custom tags                        |
| ENT-COMMENT `Comment`                                                                                                              | row presence                               | task domain      | task detail             | `gkCreateComment`                               | Discussion + alerts                |
| ENT-ALERT `EmailAlert`                                                                                                             | row presence (`dedupeKey`)                 | alerts           | none                    | `deliver`                                       | One email per event                |
| ENT-PREF `EmailAlertPreference`                                                                                                    | 4 booleans                                 | alerts           | account                 | preferences service                             | Opt-out                            |
| ENT-BACKUP `Backup`                                                                                                                | row + storage locations                    | backup           | backups                 | backup service                                  | Restore point                      |
| ENT-SCHED `BackupSchedule`                                                                                                         | `isActive`, `nextRunAt`                    | backup           | none                    | unused                                          | Scheduled backups (unimplemented)  |
| ENT-APPROVAL `PendingApproval`                                                                                                     | `status` default `PENDING`                 | auth-rbac/app    | none                    | `approvalRouter`                                | Maker-checker (no executor)        |
| ENT-MCPKEY `McpApiKey`                                                                                                             | `writesEnabled`, `revokedAt`, `lastUsedAt` | MCP/auth         | account                 | validator, account actions                      | Agent auth                         |
| ENT-DRIVE `CompanyGoogleDrive`                                                                                                     | connection row + env                       | google-drive     | none                    | `isConnected`, `saveConnection`                 | Drive storage                      |
| ENT-GROUP/PROJECT/APP                                                                                                              | row presence / archived                    | workspace        | placeholders            | seed only                                       | Project organization               |
| ENT-SCHEMA-ONLY Discussion/FileFolder/FileRecord/TimeRecord/CalendarEvent/Milestone/Issue/SavedSearch/GroupMember/GroupApplication | row presence                               | none implemented | placeholders            | none                                            | Proposed clone scope               |

## Domain: Authentication Session

### States

| Exact state | Meaning                           | Created by                       | User-visible | Terminal/intermediate | Allowed actions                | Status            |
| ----------- | --------------------------------- | -------------------------------- | ------------ | --------------------- | ------------------------------ | ----------------- |
| ACTIVE      | DB row exists, JWT not expired    | `createSession`                  | yes          | intermediate          | authenticated requests; logout | statically traced |
| EXPIRED     | `expiresAt` passed or JWT expired | time                             | implicit     | terminal              | none; new login                | statically traced |
| REVOKED     | DB row deleted                    | `destroySession`, reset password | implicit     | terminal              | none                           | statically traced |

### Transitions

| From   | To      | Trigger / guard   | Actor        | Enforcing file              | Validation           | Side effect                | GUI    | Outcome           |
| ------ | ------- | ----------------- | ------------ | --------------------------- | -------------------- | -------------------------- | ------ | ----------------- |
| —      | ACTIVE  | valid credentials | visitor      | `login/actions.ts`          | bcrypt compare       | Session row + cookie       | login  | signed in         |
| ACTIVE | REVOKED | logout            | member       | `(dashboard)/actions.ts`    | session token        | row delete + cookie delete | header | signed out        |
| ACTIVE | REVOKED | password reset    | token holder | `reset-password/actions.ts` | consumed token       | all user sessions deleted  | reset  | re-login required |
| —      | ACTIVE  | invite accepted   | invitee      | `accept-invite/actions.ts`  | valid token/password | session + cookie           | accept | signed in         |

### Branches

| Branch                       | Guard              | Timeout/retry | Compensation               | Terminal       | Owner/test |
| ---------------------------- | ------------------ | ------------- | -------------------------- | -------------- | ---------- |
| Invalid password             | compare false      | none          | none                       | login error    | unverified |
| Missing/invalid JWT in proxy | `jwtVerify`        | none          | cookie cleared             | redirect login | unverified |
| No workspace                 | `getActiveCompany` | redirect      | invite or create workspace | redirect       | unverified |

### Invariants

| Invariant                                                      | Enforced by                   |
| -------------------------------------------------------------- | ----------------------------- |
| Session cookie is httpOnly, sameSite=lax, secure in production | login/register/accept actions |
| A reset revokes all sessions for that user                     | reset action transaction      |
| JWT check is stateless; DB revocation checked by `requireAuth` | `proxy.ts` + `get-session.ts` |

## Domain: Email Token (Password Reset)

| State    | Meaning                    | Terminal | Transition trigger                      |
| -------- | -------------------------- | -------- | --------------------------------------- |
| ISSUED   | row, unconsumed, unexpired | no       | `createEmailToken`                      |
| CONSUMED | `consumedAt` set           | yes      | `consumeEmailToken` atomic `updateMany` |
| EXPIRED  | `expiresAt <= now`         | yes      | time; consume throws                    |

Transitions: ISSUED → CONSUMED on valid reset; ISSUED → EXPIRED on time. No reuse. Invariant: single use under concurrency via conditional `updateMany` (count must be 1).

Branch table:

| Branch                  | Guard          | Terminal                           |
| ----------------------- | -------------- | ---------------------------------- |
| Unknown email on forgot | user null      | generic sent page (no enumeration) |
| Email send failure      | try/catch      | token remains; generic page        |
| Invalid/expired token   | consume throws | reset error page                   |

## Domain: Invitation

### States

| State    | Meaning               | Terminal |
| -------- | --------------------- | -------- |
| PENDING  | unaccepted, unexpired | no       |
| ACCEPTED | `accepted=true`       | yes      |
| EXPIRED  | time passes           | yes      |
| REVOKED  | row deleted           | yes      |

### Transitions

| From    | To       | Trigger           | Enforcing file              | Side effect                                   | GUI    | Outcome        |
| ------- | -------- | ----------------- | --------------------------- | --------------------------------------------- | ------ | -------------- |
| —       | PENDING  | invite user       | `membership.gkInviteUser`   | Invitation + optional User; email best-effort | users  | invite sent    |
| PENDING | ACCEPTED | accept with token | `accept-invite/actions.ts`  | password set, role upsert, session            | accept | member joined  |
| PENDING | REVOKED  | revoke            | `revokeWorkspaceInvitation` | row delete                                    | users  | invite removed |
| PENDING | EXPIRED  | 24h               | time                        | none                                          | accept | error          |

Branches: duplicate active invite rejected; email failure does not roll back; existing user password is overwritten on accept (risk); existing member role is upserted/overwritten (risk). Invariant: email unique per active invitation (application check, not DB unique).

## Domain: Page Permission (RBAC)

Access levels: `NONE` → `READ_ONLY` → `READ_WRITE`. Effective permission = user override if present, else assigned template page, else default `NONE` (assignment service; statically traced). `SUPER_ADMIN` returns `READ_WRITE` without DB lookup.

| Transition             | Guard                                     | Enforcing                     | Effect                                              |
| ---------------------- | ----------------------------------------- | ----------------------------- | --------------------------------------------------- |
| NONE → any             | template/override update                  | `assignment-service` (no GUI) | page visibility/actions                             |
| READ_ONLY → READ_WRITE | template/override                         | same                          | write actions allowed                               |
| any → NONE             | template/override                         | same                          | page redirect / Access Denied                       |
| approval required      | `PermissionTemplatePage.requiresApproval` | `getPageApprovalRequired`     | creates → PendingApproval; non-create writes denied |

Invariants: server check on full load (`layout.tsx` + `x-pathname`), client guard on soft nav (`PageAccessGuard`), nav filtering is UX only. For project-scoped pages (Documents, Tasks, Files), a project member override (READ_WRITE / COMMENT / READ_ONLY) wins inside that project even when the page permission is READ_ONLY; INHERIT follows the workspace role. Page access NONE still blocks the page, and approval requirements still gate writes. No permission-assignment UI exists (GAP-09).

## Domain: Task

### States

| State         | Meaning                                                     | Terminal   | Allowed actions                         |
| ------------- | ----------------------------------------------------------- | ---------- | --------------------------------------- |
| `NO_PROGRESS` | created/default                                             | no         | edit, assign, comment, status change    |
| `IN_PROGRESS` | active work                                                 | no         | same                                    |
| `COMPLETED`   | completed work, open for review                             | no         | return to active work or close          |
| `CLOSED`      | explicitly closed, hidden from active work views by default | reversible | show closed and choose any other status |

```mermaid
stateDiagram-v2
    [*] --> NO_PROGRESS
    NO_PROGRESS --> IN_PROGRESS
    NO_PROGRESS --> COMPLETED
    IN_PROGRESS --> NO_PROGRESS
    IN_PROGRESS --> COMPLETED
    COMPLETED --> IN_PROGRESS
    COMPLETED --> NO_PROGRESS
    NO_PROGRESS --> CLOSED
    IN_PROGRESS --> CLOSED
    COMPLETED --> CLOSED
    CLOSED --> NO_PROGRESS
    CLOSED --> IN_PROGRESS
    CLOSED --> COMPLETED
```

### Transitions

| From | To                                       | Trigger                     | Actor      | Enforcing            | Validation                                    | Side effect             | GUI           | Status                         |
| ---- | ---------------------------------------- | --------------------------- | ---------- | -------------------- | --------------------------------------------- | ----------------------- | ------------- | ------------------------------ |
| —    | NO_PROGRESS/IN_PROGRESS/COMPLETED/CLOSED | create                      | WRITE page | `gkCreateTask`       | project/list/company, membership, dates, tags | task + assignees + tags | tasks form    | statically traced              |
| any  | any                                      | status update               | WRITE page | `gkUpdateTaskStatus` | task in company; enum only                    | progress/completedAt    | inline select | statically traced              |
| —    | PENDING approval                         | create when `needsApproval` | WRITE page | action branch        | Zod                                           | PendingApproval only    | tasks form    | statically traced; no approver |

All four workflow statuses can transition to one another. Status changes go through a project-write gate and are audited. Custom status labels do not close a task. Closing preserves the previous completion date and progress unless progress is explicitly edited.

Invariants: task must belong to a project in the active company; list must belong to the project; assignees must be project members; start ≤ due; tag titles unique per company (`Tag @@unique([companyId,title])`); order = max+1000 per list.

## Domain: Task Assignee

| State    | Meaning         | Terminal            | Transition                      |
| -------- | --------------- | ------------------- | ------------------------------- |
| ASSIGNED | join row exists | yes (until removal) | create                          |
| REMOVED  | row deleted     | yes                 | **no implemented removal path** |

No update/remove UI or MCP tool. Multiple assignees are unique by `(taskId,userId)`. Recipients of due/comment/mention alerts.

## Domain: Tag / Task Tag

| State    | Meaning                  | Transition            |
| -------- | ------------------------ | --------------------- |
| EXISTS   | company-scoped `Tag` row | upsert at task create |
| ATTACHED | `TaskTag` row            | create at task create |

No tag rename/delete/list UI or MCP tool; no detach. Tags are reusable across tasks by exact title (case-sensitive). Owner is the creating user; owner is not consumed elsewhere.

## Domain: Comment

| State   | Meaning    | Terminal                |
| ------- | ---------- | ----------------------- |
| CREATED | row exists | yes (immutable in code) |

Transition: create (including threaded `replyToId` replies to a comment on the same task) and confirmed audited deletion without a typed reason. Edits are not implemented. `itemType`/`itemId` are polymorphic; only `"task"` is used by comment alerts. Comment creation triggers assignee/mention alerts post-commit; @email mentions can target any project member who can see the task, not only assignees. When the recipient's daily diary is enabled, the daily digest carries recent mentions instead of an immediate mention email.

## Domain: Email Alert and Preference

| State   | Meaning                                  | Terminal                |
| ------- | ---------------------------------------- | ----------------------- |
| CLAIMED | `EmailAlert` row inserted before send    | no (sentAt default now) |
| SENT    | provider accepted                        | yes                     |
| FAILED  | provider rejected; row remains, no retry | yes (silently)          |

| Preference | Default | Consumer            |
| ---------- | ------- | ------------------- |
| dueSoon    | true    | `runDueAlerts`      |
| overdue    | true    | `runDueAlerts`      |
| comment    | true    | `notifyTaskComment` |
| mention    | true    | `notifyTaskComment` (or daily diary when digest is on) |
| digest     | true    | `runDailyDigests` (tasks + recent mentions) |

Invariants: assignees receive comment email; mentioned project members with task visibility receive mention email; actor excluded; mention wins over comment alert for the same comment; dedupe key unique. **Claim-before-send and `take:500` are defects** (GAP-06).

## Domain: Backup and Restore

### States

| State    | Meaning                       | Terminal                    |
| -------- | ----------------------------- | --------------------------- |
| CREATED  | encrypted file + `Backup` row | no                          |
| STORED   | one or more destinations      | no                          |
| DELETED  | storage + row removed         | yes                         |
| SAFETY   | pre-restore backup            | no                          |
| RESTORED | workspace data replaced       | yes (per restore operation) |

### Transitions

| From   | To                | Trigger       | Enforcing                 | Validation                          | Side effect                          | GUI          | Status                               |
| ------ | ----------------- | ------------- | ------------------------- | ----------------------------------- | ------------------------------------ | ------------ | ------------------------------------ |
| —      | CREATED/STORED    | create backup | `createWorkspaceBackup`   | password ≥8, source export          | encrypted file(s) + row              | backups      | statically traced                    |
| STORED | DELETED           | delete        | `deleteWorkspaceBackup`   | company scope                       | remove DB/filesystem/Drive object    | backups      | statically traced                    |
| STORED | SAFETY + RESTORED | restore       | `executeWorkspaceRestore` | password, typed `RESTORE`, checksum | full clear+import in one transaction | backups, MCP | statically traced; **not rehearsed** |

Branches: wrong password/decrypt failure; checksum mismatch; missing/extra sources (preview); source import failure → transaction rollback; Drive unavailable; restore is full-only. Ongoing service: `BackupSchedule`/retention have no caller or UI (GAP-11).

## Domain: Pending Approval

| State   | Meaning                 | Terminal                      |
| ------- | ----------------------- | ----------------------------- |
| PENDING | row created for a write | **not reached** — no executor |

No APPROVED/REJECTED/CANCELLED transition is implemented. Payload is stored JSON; no reviewer UI or handler. Approval-required users cannot complete the write (GAP-05).

## Domain: MCP API Key

| State   | Meaning               | Terminal |
| ------- | --------------------- | -------- |
| ACTIVE  | row, `revokedAt=null` | no       |
| REVOKED | `revokedAt` set       | yes      |

Transitions: create (raw key shown once, bcrypt hash stored) → validate at boot (constant-time compare, updates `lastUsedAt`) → revoke. Multiple active keys per user allowed. Keys are company-scoped. Each key starts read-only. Changes are audited and apply to subsequent write calls in open HTTP and stdio sessions. Revoked keys cannot authorize writes. No rotation UI beyond create/revoke.

## Domain: Google Drive Connection

| State        | Meaning                                    | Terminal |
| ------------ | ------------------------------------------ | -------- |
| ABSENT       | no `CompanyGoogleDrive` row or env missing | no       |
| CONNECTED    | encrypted refresh token + folder           | no       |
| DISCONNECTED | row deleted                                | yes      |

Module exposes OAuth/exchange/upload/share functions; no connect/disconnect GUI or callback route (GAP-10). `isConnected` also requires `GOOGLE_DRIVE_CLIENT_ID/SECRET/ENCRYPTION_KEY` and not `preferLocalStorage` (field is not in the current schema; the module reads it defensively).

## Domain: Project Group / Project / Application

Created only by `seedStarterWorkspace` at registration/workspace creation. No create/edit/archive UI or MCP tools. `Application` catalog is global and seeded idempotently. Project apps installed: tasks, discussions, files, calendar. `fManaged`, `fPublic`, `color`, `description` are stored but not used by any rendered surface. Status: proposed scope.

## Domain: Schema-only Product Entities

`Discussion`, `FileFolder`, `FileRecord`, `TimeRecord`, `CalendarEvent`, `Milestone`, `Issue`, `SavedSearch`, `GroupMember`, `GroupApplication` have schema and (some) backup sources but no GUI, MCP, or gatekeeper. They are **proposed** clone scope, not implemented behavior. `FileRecord.driveFileId/webViewLink/downloadUrl` presume Drive uploads that do not exist yet.

## Utility and Reconciliation

Full inventory and evidence: `docs/domain/UTILITY_TRACEABILITY.md`. All lifecycle claims here are **statically traced**; none are **runtime verified**. Transitions absent from these tables are not permitted without updating the business decision, evidence, and table.

`review-required: entity lifecycles ready for reviewer acceptance; approval, backup, and MCP gaps block runtime acceptance.`

### Project documents

Existing and newly created documents are active (`archivedAt = null`). Archive sets the timestamp and Restore clears it. Both transitions preserve the body, content version and attachment links. Repeating the same transition creates no additional audit entry. An authorized writer may delete from either state with a reason. The deletion snapshot and cascading document/attachment removal commit together.

### Task moves

A list move within a project keeps parent links. A cross-project move carries the selected trees, including archived descendants, and detaches roots from parents left behind. Comments, attachment metadata and linked time entries follow. Attachments enter the destination’s root folder. Only destination project members remain assigned. Task IDs, statuses and archive flags persist.

### Document notes

Text and audio notes use DocumentAttachment. A note with no parent or anchor belongs to the whole document, including legacy recordings. A reply links to an existing text or audio note in the same document and inherits its thread’s passage. Individual notes with replies can be removed once their replies have been deleted. Document deletion snapshots the complete thread. A passage records its rendered UTF-16 offset, exact quote, prefix, suffix and saved version. Saving verifies the position server-side. After a revision, a unique best contextual match restores the highlight. A Mermaid entity anchor records the diagram source key, entity type, entity ID, label and saved version; saving verifies the key and entity against the saved diagram. Missing diagram keys, entities or ambiguous text matches retain the original label or quotation in Notes. Notes do not change the document version. DocumentNoteRead is per-user view state: it stores the last time that user chose Mark all read, so notes and replies by other people created after it carry a New badge. Opening or closing the drawer does not change it. It cascades with the document and the user, and it never affects note authorship, threads or the document version.

#### Unified notes panel

DOC-NP (required) · Follow `replyToId` to the root. Count each unread ID once under its root, then combine roots at the same text highlight or diagram object. Keep this separate from the root count. General and unresolved threads still contribute to document totals. A [move](#re-anchor-a-thread) transfers counts without changing read state; deleting a leaf removes only that entry and its contribution.

Explicit **Mark all read** or `documents.mark_notes_read` advances only the caller’s `DocumentNoteRead.lastSeenAt` for this document (`document-note-reads` backup). Viewing, filtering, jumping and `documents.get` never advance it. Later replies from others become unread again. See [parity checks](UTILITY_TRACEABILITY.md#unified-notes-panel).

#### Re-anchor a thread

DOC-RA (required) · General, orphaned or attached root → confirmed saved text or chart target. Both adapters use `gkReanchorDocumentNote`. At execution, including after approval, enforce workspace, document and project write access. Require an existing `TEXT` or `AUDIO` root in that document. Reject replies, files, images and foreign or deleted roots.

Validate `passage.version` against the saved document and verify the selected text at its offset or resolve the diagram key, type and entity ID against saved content. In the same transaction require the stored anchor to still match `expectedPassage` (including null) and condition the update on that state. A document version alone cannot detect another move. A failed guard leaves the current thread untouched.

Only the root’s `DocumentAttachment.anchorJson` changes. Descendants inherit the new location via existing `replyToId` links. Preserve IDs, authorship, timestamps, text, audio bytes, replies, read markers, document content and version. No delete/recreate or reply rewrites. See [acceptance cases](UTILITY_TRACEABILITY.md#re-anchor-a-thread).

### Mermaid diagrams

**Intended diagram-only save:** The document gatekeeper checks workspace scope, project write permission and current version. Apply the batch to saved content, then validate the result against the 1500-node and 4500-edge ceilings and the existing source and document budgets. Commit once with a version increment and audit record. A failed check leaves the document unchanged.

For stored `tms-mermaid` changes, retain the existing `diagramKey` and all surviving entity IDs, even when the flow source changes. Existing notes resolve by key, type and ID, not by label. The source-key caveat below applies to native source replacement.

**Required draft lifecycle.** A Mermaid diagram belongs to the document. Only writers can change it. In the [reader](PAGE_CONNECTIONS.md#mermaid-diagrams), editing starts a local draft at the loaded version. Cancel restores the saved drawing without a write. Save submits the draft through `gkUpdateDocument`, the same gatekeeper used by document edit and `documents.update`. In document edit, insertion, source, style, direction, movement and removal stay in the document draft until Save. Removing a node also removes its connections. A denied, invalid or stale save leaves persisted Markdown intact. Reload and reconcile a stale draft before retrying.

**Layout and identity.** Mermaid computes the drawing for both storage formats. Legacy parser coordinates neither move items nor select a renderer. A drag or nudge records an explicit offset from the native position; reset removes it. Raw `mermaid` source can end with a validated `%% tms-layout-v1` comment. Layout metadata is excluded from the source key, so moving an item preserves its notes. Replacing raw source resets offsets and may unlink anchors. Activating a text or voice note highlights its node, group or edge without editing the chart or incrementing the document version.

The gatekeeper checks diagram count, source length, family headers, flowchart syntax, `tms-mermaid` schema, node and edge limits, unique IDs and endpoint references. Report render errors for source correction. Archive, restore, deletion and backup follow the document lifecycle.

## Domain: PDF Tool Runs

### States
- **SUCCESS** — operation completed; one or more `ToolOutput` files stored.
- **FAILED** — operation or PDF parsing failed; error message saved; no output rows.

### Transitions
| From | To | Trigger |
|---|---|---|
| — | SUCCESS | Gatekeeper validates inputs, runs operation, stores outputs in one transaction |
| — | FAILED | Operation throws after input validation; FAILED row stored then error rethrown |
| SUCCESS / FAILED | (deleted) | Audited delete by permissioned user with reason; metadata snapshot in `DeletionAudit`, outputs cascade |

### Invariants
- Tool key must exist in the catalog; params and file kinds/counts/sizes validated before any row is written.
- Input and output file bytes are never stored in deletion audit snapshots; only metadata.
- Output files are owned by exactly one run and removed with it.
- Failed runs never have outputs (`outputCount = 0`).
