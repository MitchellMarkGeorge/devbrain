# Removing workspaces

_v1.0 audit, item 30. A design note: nothing here is built yet. Code references are to `main` at
`d3b6b1d` (5 December 2026)._

A workspace that can't be opened can't be removed from the list, and deleting one that can be
opened removes its folder for good, notes included. This note traces both, lists what users will
run into, weighs three designs and recommends one, split into what must land before v1.0 and what
can wait.

## What happens today

### Deleting

`WorkspaceService.delete` (`src/main/core/workspace/service.ts:310`) queues `deleteWorkspace`
(`:314-337`), which:

1. reads the registry entry (`getById`, `NotFoundError` for an unknown id);
2. refuses anything but the open workspace with `WorkspaceNotOpenError` (`:318`), because the next
   step needs its database;
3. refuses a missing folder with `WorkspaceDataMissingError` (`:321-323`);
4. disconnects every integration (`disconnectAll`, `:344-358`), which revokes Google's OAuth grant
   at Google (`CredentialStore.prepareRevoke`, `src/main/core/integrations/credential-store.ts:161`)
   and does nothing at Linear, which has no endpoint to revoke an API key. Best effort: a failure
   doesn't stop the delete;
5. closes the workspace (`closeCurrent`);
6. runs `fs.rm(path, { recursive: true, force: true })` (`:330`): the database, its WAL, the backup,
   the manifest and every note file go, with no OS trash;
7. removes the registry entry and writes `workspaces.json` and its `.bak` (`writeRegistry`,
   `src/main/core/workspace/registry.ts:133`).

The route (`src/main/ipc/routers/workspaces.ts:63`) also clears `state.lastWorkspaceId`. The only
caller is **Settings › General › Danger zone** (`src/renderer/features/settings/components/GeneralSettings.tsx:112-156`),
which asks for the workspace's name and says "This can't be undone". It is drawn only for the open
workspace (`WorkspaceSettings`, `:162`).

The path given to `fs.rm` is the registry's, so a folder registered in place (one dropped into
`workspaces/` by hand, `service.ts:485`) is removed too. Imported folders are copies
(`moving-between-computers.md`), so the folder the user picked is never touched.

### Nothing removes an entry without opening it

The router has `list`, `current`, `open`, `create`, `update`, `importFolder` and `delete`
(`workspaces.ts`); core has no "forget". So a workspace that fails to open stays listed for good:
on Welcome, on Choose Workspace (`src/renderer/features/onboarding/page/ChooseWorkspace.tsx`), and
in the workspace menu. If it was the last one open, main opens it again at every start
(`initialRoute`, `src/main/runtime/last-page.ts:95`) and the window lands on its error page.

### Experiment

A throwaway Vitest file against `WorkspaceService` over a temp folder, as
`src/main/core/tests/workspace` does (not committed):

| Workspace made to                                  | `open` throws                                                      | `delete` throws      |
| -------------------------------------------------- | ------------------------------------------------------------------ | -------------------- |
| folder moved away                                  | `WorkspaceDataMissingError` (`workspace_data_missing`)             | `workspace_not_open` |
| newer migration recorded in `__drizzle_migrations` | `WorkspaceTooNewError` (`workspace_too_new`)                       | `workspace_not_open` |
| `db.sqlite` overwritten with junk                  | `SqliteError` `SQLITE_NOTADB`, so `internal` in the renderer today | `workspace_not_open` |
| open, then deleted                                 | –                                                                  | folder gone for good |

Two more things showed up:

- **A workspace whose folder is gone lists as "Recovered workspace wsp\_…".** Its name and colour
  are kept only in the folder's manifest; `describeWorkspace` (`registry.ts:37-55`) falls back to
  `recoveredName` (`:47`) when it can't read it, since `moveDetailsToManifests` and `update`
  (`service.ts:222-232`) dropped the registry's copy. The open-error page then reads "Can't find
  Recovered workspace wsp\_…'s folder". Any "Remove from list" needs a better name than that.
- **The too-new workspace's credentials are still readable** with a read-only `better-sqlite3`
  connection that runs no migrations (`select provider, auth_type, credentials from
integrations`). So revoking without opening is possible for a database that is intact but at
  another schema version, as long as that table keeps its shape.

### A spike: `shell.trashItem` on a workspace folder

Electron 45 under Xvfb on Linux (gio, no desktop session), a folder laid out like a workspace with a
WAL-mode `db.sqlite`:

| Case                               | Result                                                                                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| database **still open**            | Trashed. The WAL went with it, and **the open connection kept writing to the copy in the trash** (an insert after the trash succeeded). Nothing warns.               |
| database closed first              | Trashed. Closing had checkpointed the WAL and removed it, so the trash holds one `db.sqlite`.                                                                        |
| a mount with no trash (`/dev/shm`) | Rejected with Electron's generic "Failed to move item to trash" (gio: "Trashing on system internal mounts is not supported"). The folder stayed where it was, whole. |

So: close before trashing (a write after the move would be lost or land in the trash), and a failed
trash leaves everything in place, which makes a fallback safe to offer. On Linux Electron shelled
out to `gio trash` (its stderr shows it). On Windows a folder holding an open file can't be moved
at all, and closing first covers that too. Not tried here: macOS (`NSFileManager trashItemAtURL`),
Windows volumes without a Recycle Bin, and Linux desktops without gio; see Open questions.

## What users will run into

For one developer using DevBrain every day, most likely first:

1. **Deleting the wrong workspace, or wanting a note back afterwards.** The confirmation asks for
   the name, but "can't be undone" is literal: no trash, no backup (`db.sqlite.backup` is in the
   same folder). On all three OSes this is the one with the biggest cost.
2. **A workspace a newer DevBrain opened**: two computers on different versions with a folder
   moved between them, or going back to an older build after trying a newer one. It stays listed,
   can't be opened, and can't be removed until DevBrain is updated. More likely after each
   release.
3. **A folder moved or deleted by hand.** `~/.devbrain` is hidden, so this is mostly someone
   tidying up, restoring a computer from a backup that skipped hidden folders, or moving
   `.devbrain`. Once it happens it is sticky: listed forever as "Recovered workspace wsp\_…", and
   the window opens on its error page if it was the last one open.
4. **A damaged database** (power loss, a full disk, a sync tool copying `.devbrain`, which
   `data-and-privacy.md` warns against). Today it shows as `internal`; PR #299 makes it
   `workspace_corrupt`. Either way it stays listed.
5. **A failed migration** after an update. Rare, but it reaches every user of that release at
   once. The database is restored from its backup, and the workspace stays listed and unopenable
   until a fix ships. Removing it would be the wrong thing to suggest here.

Linux desktops without a trash (minimal window managers, a `.devbrain` on a mount gio won't
trash) only matter once delete uses the trash; see design B.

## What "Remove from list" means for each case

Removing from the list changes `workspaces.json` only. It never touches the folder: the folder is
either gone already, or holds data the user may want back once DevBrain can read it. Opening the
folder later with **Open folder…** adds it back (its manifest carries the id), so the remove can
be undone for anything still on disk.

| Workspace              | Remove from list                         | Move to Trash                                  | Integrations                                                     |
| ---------------------- | ---------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------- |
| Folder missing         | Yes: the only thing to do                | Nothing to trash                               | Can't be revoked: their credentials went with the folder. Say so |
| Folder, no `db.sqlite` | Yes                                      | Yes                                            | None stored                                                      |
| Damaged database       | Yes; the folder stays for recovery       | Yes                                            | Can't be read; say so                                            |
| Too new                | Yes; Open folder… after updating         | Offered, not the default: an update reopens it | Readable raw (design C); otherwise say so                        |
| Migration failed       | Not suggested; Try Again after an update | Not suggested                                  | –                                                                |
| Healthy, not open      | Later (Choose Workspace's menu)          | Open it, then delete it as today               | Revoked on delete, as today                                      |

Removing the open workspace isn't offered: the open-error page only appears for one that isn't
open, and the open one is deleted from Settings.

## Designs

### A. Remove from list only

Add `WorkspaceService.remove(id)`: refuses the open workspace (`workspace_open`, or close it
first; see Open questions), deletes the entry, writes the registry, and sends a new
`{ type: 'removed'; workspaceId }` change. Delete stays as it is.

- **Core:** `remove`, its change type. `registry.ts` keeps a display copy of the name and colour
  in each entry (written on create, open, import and update; the manifest still wins), so a
  missing folder lists by its real name. `WorkspaceInfo` gains `folderMissing: boolean`, from a
  `stat` of the folder in `describeWorkspace` (one per workspace per list; it already reads each
  manifest).
- **IPC:** `workspaces.remove({ id })`, which also clears `state.lastWorkspaceId` when it names
  the workspace, as `delete` does. The `ChangeTracker` already maps every `WorkspaceService`
  change to `workspace` (`src/main/ipc/changes.ts:70-73`), so the lists refetch with no new entity.
- **Renderer:** the open-error page (`src/renderer/layouts/workspace/WorkspaceOpenError.tsx`)
  gets **Remove from List…** for `workspace_data_missing`, `workspace_too_new` and
  `workspace_corrupt`/`internal`, opening a confirm dialog through `useModals` that says the folder
  stays at its path and that connected accounts weren't disconnected (with where to revoke them:
  Google Account › Security › Third-party access, Linear › Settings › API). Choose Workspace and
  Welcome show a missing folder's row as unavailable ("Folder not found"), which is a
  `WorkspaceListItem` variant: component, story and guide together.
- **Website:** troubleshooting's error table and `workspaces.md` say how to remove one.
- **Privacy policy:** no change; nothing new leaves the computer.
- **Cost:** S (core and IPC) + S (renderer).
- **Risks:** a removed folder left inside `workspaces/` is invisible to the app. If
  `workspaces.json` is later found invalid, `recoverRegistry` adds every directory the backup
  lacks (`registry.ts:249-254`), so it comes back. That is the safe direction (nothing lost), but
  surprising.
- **Rules out:** nothing. It leaves item 1 above, the most likely, as it is.

### B. A, plus delete moves the folder to the OS trash

`delete` keeps its order (revoke, close) and replaces `fs.rm` with a `trash(path)` function core is
given, as it is given `openExternal` (`WorkspaceOptions`, `src/main/core/workspace/types.ts`);
core never imports Electron. Main passes `shell.trashItem`, tests a fake.

- **Order:** revoke, close, trash, then remove the entry. The spike shows why close comes first.
  The entry goes only once the folder has: a failed trash leaves the workspace listed, closed and
  whole, and throws a new `WorkspaceTrashError` (`workspace_trash_failed`).
- **No trash:** never fall back to `fs.rm` silently. The renderer answers `workspace_trash_failed`
  with a second dialog, "DevBrain couldn't move _Name_ to the Trash. Delete it permanently?",
  which calls `delete(id, { permanently: true })`, today's `fs.rm`. On the spike's evidence the
  failure leaves the folder whole, so asking is safe.
- **Name in the trash:** the trash shows the folder's name, `wsp_01…`, which says nothing. Before
  trashing, rename it within `workspaces/` to the workspace's name plus "(DevBrain workspace)",
  made safe for file names; if the rename fails (Windows antivirus), trash it as it is. A folder
  put back from the trash is then not at `workspaces/<id>`, so **Open folder…** copies it in under
  its id like any other folder.
- **Unopenable workspaces:** the open-error page's dialog for a damaged or too-new workspace can
  offer **Move to Trash** as well as **Remove from List**, through the same `trash` with no revoke
  (`deleteUnopenable`, or `delete` without the open check when the workspace can't be opened).
- **Renderer:** the Danger zone's copy changes ("moves the workspace's folder to the Trash"; the
  name check stays), plus the permanent-delete dialog. `usePlatformWords` already names the
  computer; it needs "Trash"/"Recycle Bin" too.
- **Website:** `settings.mdx` (Delete workspace), `workspaces.md`, and how to get one back:
  restore the folder from the trash, then **Open folder…**.
- **Privacy policy:** yes. "Your choices" says "delete a workspace in DevBrain, or delete its
  folder, to remove its data" (`website/src/pages/privacy.md:104`). It becomes "delete a workspace
  in DevBrain, which moves its folder to your computer's trash, and empty the trash, to remove its
  data", with a new `updated` date. Credentials stay encrypted inside the trashed database.
- **Cost:** A + M.
- **Risks:** trashed workspaces use disk until the trash is emptied; Windows volumes without a
  Recycle Bin may behave differently (unverified); a `.devbrain` on a mount with no trash always
  gets the second dialog.
- **Rules out:** nothing; it is the behaviour users expect from a desktop app.

### C. B, plus revoking without opening

For a too-new or migration-failed workspace, read `integrations` through a read-only connection
that runs no migrations, decrypt with the app's cipher, and revoke each OAuth grant before trashing
or removing.

- **Core:** a `readCredentialsUnopened(dbPath)` in `src/main/core/integrations` that reads only the
  columns it needs and gives up (returns none) on any error or unexpected shape.
- **Cost:** M.
- **Risks:** it reads a schema this version doesn't know (too new) by name, which is the very thing
  `WorkspaceTooNewError` exists to stop. Reading is far safer than writing, but it is a second way
  into a database that has to be kept working across migrations. It helps only Google (Linear
  can't be revoked), only for databases that are intact, and saves the user one visit to their
  Google Account.
- **Rules out:** nothing, but it adds a path to maintain.

## Recommendation

**B, without C.** A alone leaves deleting irreversible, which is the most likely problem and the
most costly one. C's benefit is small (one Google grant, for a rare case) next to keeping a second
way into the database working across migrations; the dialogs say what to revoke by hand instead.

### Before v1.0

1. **Name a missing workspace properly.** Keep the name and colour in each registry entry as a
   display copy, written on create, open, import and update, read only when the manifest can't be
   (`describeWorkspace`). Add `folderMissing` to `WorkspaceInfo`. Update
   `moving-between-computers.md`, which says the name is stored once.
   _Tests:_ `registry.test.ts` (a moved folder keeps its name and colour; the manifest wins when
   both exist; an old entry without a copy still lists), `service.test.ts` (`folderMissing`).
2. **`WorkspaceService.remove` and `workspaces.remove`.** _Tests:_ `service.test.ts` for each case
   (missing, too new, damaged, healthy and not open; the open one refused), registry and `.bak`
   both written, `removed` sent; a router test that `state.lastWorkspaceId` is cleared; an import
   test that **Open folder…** adds a removed folder back.
3. **Remove from List in the renderer.** The open-error page's action and dialog, the unavailable
   row on Welcome and Choose Workspace (`WorkspaceListItem`: component, story, guide), and the
   website's troubleshooting and workspaces pages. _Tests:_ the page per error code (which
   actions show), a routing test that removing the workspace the URL names goes to onboarding.
4. **Delete to the trash.** The `trash` dependency, the order (close before trash, entry after),
   `workspace_trash_failed`, the permanent-delete fallback, the rename, the Danger zone's copy,
   `settings.mdx`, `workspaces.md` and the privacy policy. _Tests:_ core with a fake `trash`
   (called after close; a rejection leaves the entry and the folder; the rename falls back),
   renderer for the fallback dialog; one e2e run on each OS in CI that deletes a workspace and
   finds it in the trash (`~/.local/share/Trash` on Linux; on macOS and Windows at least that the
   folder is gone and no error shows).
5. **Move to Trash for unopenable workspaces** on the open-error page. _Tests:_ core (no revoke is
   tried; the entry goes after the folder), renderer (offered for damaged and too new, not for a
   failed migration).

Steps 1–3 fix "can't be removed"; 4–5 fix "skips the trash". Each is one PR, with its website
changes in the same PR.

### Can wait

- **Locate Folder…** (and the "Replace" in `follow-ups.md`). A missing folder is rare, since
  `.devbrain` is hidden, and **Remove from List** then **Open folder…** does the same in two
  steps. Today that order matters: **Open folder…** with the stale entry still listed fails as
  `already_added`, and `ImportErrorDialog` offers **Open It**, which fails again. A small fix that
  can come first: when the workspace already listed has `folderMissing`, the import dialog offers
  **Replace** (remove, then import).
- **Remove from List for healthy workspaces** (a menu on Choose Workspace's rows).
- **Remembering removed ids** so a registry recovery doesn't bring back a folder removed from the
  list but left in `workspaces/`.
- **Design C**, if users ask.

## Open questions

1. Removing from the list keeps the folder on disk, even inside `workspaces/`. Yes, or should a
   remove of a folder inside `workspaces/` move it to the trash?
2. Keep a display copy of the name and colour in `workspaces.json`, undoing "stored once" for
   display only? (The alternative is showing the folder path or id for a missing workspace.)
3. When the trash fails, offer **Delete Permanently** in a second dialog (recommended), or refuse
   and say how to delete the folder by hand?
4. Rename the folder to the workspace's name before trashing it, so it can be found in the trash?
5. For a too-new workspace, offer **Move to Trash** at all, or only **Remove from List**?
6. Is "say what to revoke by hand" enough for accounts in a workspace that can't be opened, or is
   design C wanted for v1.0?
7. Does `remove` refuse the open workspace, or close it and remove it?
8. Someone with a Windows machine: does `shell.trashItem` on a folder on a USB stick or network
   drive (no Recycle Bin) reject, or delete permanently? The fallback dialog assumes it rejects.
