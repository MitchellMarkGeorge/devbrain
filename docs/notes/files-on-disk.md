# Note files on disk

_v1.0 audit, item 31. A design note: nothing here is built yet. Code references are to `main` at
`d3b6b1d` (5 December 2026)._

Each note is a Markdown file, and the website tells users so ("Your notes are plain Markdown. You
can read them in any editor", `website/src/content/docs/docs/index.md:48`). So users will open the
files in other editors, and some will sync or script them. Nothing in DevBrain notices when they
do: the database and the files drift apart. This note traces where, lists what users will run
into, weighs three designs, and recommends one, split into what must land before v1.0 and what can
wait.

## What happens today

### What is stored where

- **The file**, `<workspace>/notes/<note id>.md` (`NoteService.noteFilePath`,
  `src/main/core/notes/service.ts:469`): front matter holding `id` and `title`, then the body.
  Written whole by `writeNoteFile` on create (`src/main/core/local/notes.ts:34`) and
  `updateNoteFile` on save (`:44-62`: a temp file per save, renamed over the note, not fsynced; PR
  #299 records that decision).
- **The row** (`notes` table): the title, a 200-character `preview` of the body (`previewOf`,
  `service.ts:24`), the project, the event or task link, the favourite, the trash, the times.
- **Derived from the body**: the search entry (`src/main/core/search/service.ts`) and the
  mentions (`src/main/core/mentions`), kept in step by the workspace's listeners on
  `NoteChange` (`src/main/core/workspace/workspace.ts:138-144` and `:171-176`).

So the files alone can't rebuild a workspace: projects and links are only in the database.

### Reading

`readContent` (`service.ts:185-189`) checks the row, then reads the file with `readNoteFile`
(`notes.ts:64-75`), which parses front matter (`src/main/core/local/frontmatter.ts`: CRLF and a
BOM tolerated) and requires `id` and `title` strings. It returns the body only: the title shown is
always the row's. The renderer caches it with `staleTime: Infinity`
(`src/renderer/features/notes/api/queries.ts:21`), and no change refetches it
(`'notes.readContent': []`, `src/renderer/ipc/query-invalidator.ts:45`), by design: the note's
editor is the only thing that rewrites a note's body (`docs/editor.md`, "Saves, and changes from
outside").

### Writing

- **A content save** (`saveNoteContent`, `service.ts:441-459`), queued per note (`:325-336`),
  writes the file with the row's title, then the preview, then sends `updated` with the content,
  so search and mentions follow.
- **A rename** (`updateNote`, `:289-317`) writes only the row. The file's `title` stays as it was
  until the next content save. (`docs/editor.md` and the comment in `query-invalidator.ts` say a
  rename rewrites the front matter; it doesn't.)
- **A delete** removes the row, then the file (`removeNote`, `:368-402`).

### What looks at the folder

Nothing. `readdir` is used in `src/main/core/local/validate.ts` (the DevBrain folder) and the
registry (`workspaces/`), never on `notes/`. Nothing watches it. `SearchService.rebuild`
(`search/service.ts:281`) reads every active note's file, but runs only when the index has never
been built (`Workspace.startIndexes`, `workspace.ts`), and no route reaches it.

### Experiment

A throwaway Vitest file against a real workspace in a temp folder (not committed):

| Done outside DevBrain                                  | What DevBrain did                                                                                                                                                                             |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Renamed the note in the app                            | File still `title: Original`                                                                                                                                                                  |
| Rewrote the body, added `tags: [work]` to front matter | `readContent` returned the new body. The row's preview, the search entry and the mentions kept the old one (searching a new word: 0 hits; an old one: 1)                                      |
| Then saved in the app                                  | Front matter rewritten as `id` and `title` only: **`tags` was dropped**                                                                                                                       |
| Removed the front matter                               | `readContent` threw `MalformedNoteFileError` (`malformed_note_file`). `search.rebuild()` then left the note out altogether, **its title too** (`indexed: 0`, `unreadableNoteIds: [the note]`) |
| Front matter with another note's `id`                  | Read without complaint                                                                                                                                                                        |
| Deleted the file                                       | `readContent` and `duplicateNote` threw a bare `ENOENT`, which the renderer shows as `internal`. The next save in the app wrote the file again                                                |
| Added `My idea.md` to `notes/`                         | Ignored: not listed, not searchable                                                                                                                                                           |
| Saved the file with CRLF and a BOM (a Windows editor)  | Read fine. The next save writes LF with no BOM                                                                                                                                                |

### A spike: what a watcher would see

`fs.watch` on a flat folder, Node 22, Linux (inotify), 300 ms after each step:

| Step                                                    | Events                                              |
| ------------------------------------------------------- | --------------------------------------------------- |
| An in-place write                                       | 2 × `change`                                        |
| **DevBrain's own save** (temp file, rename over)        | 4: three on `.nte_….tmp`, then `rename` on the note |
| A vim-style save (rename to `~`, write new, remove `~`) | 5: `rename` ×3, `change`, `rename`                  |
| Delete                                                  | 1 × `rename`                                        |
| Create                                                  | `rename`, `change`                                  |
| Rename to `My note.md`                                  | `rename` on each name                               |

So: a `rename` event means created, replaced or deleted, and only a `stat` afterwards says which;
one save is several events, so they need gathering per name (about 100 ms); and DevBrain's own
saves come back as events, so they must be told apart by content, not by timing. macOS (FSEvents,
which coalesces) and Windows (`ReadDirectoryChangesW`) weren't tried; Node's documentation warns
that events and file names aren't reliable on every platform, so a watcher can only ever be a hint
followed by a check.

The cost of checking everything, 3,000 files of about 2 KB (the size of `npm run seed:large`'s
3,023 notes, `docs/performance.md`), warm cache: `readdir` 2 ms, `readdir` and a `stat` each 75 ms,
reading and hashing each 276 ms. A cold first open after a reboot will be slower; it should be
measured on the seeded workspace before any of this is built.

## What users will run into

For one developer using DevBrain every day, most likely first (macOS, Windows and Linux alike
unless said):

1. **Renaming a note, then looking at its file** (another editor, `grep`, an export of the folder
   by hand): the old title. Certain for anyone who reads the files.
2. **Editing a note in another editor while it is open in DevBrain.** The editor still holds the
   old text; the next keystroke in DevBrain saves it over the other editor's change, which is lost.
   The website warns about this (`website/src/content/docs/docs/notes.mdx:246-251`), but it is the
   one case here that loses work.
3. **Editing a note outside, then using DevBrain without opening it**: the notes list's preview,
   search and the mentions show the old text, until the note is next saved in DevBrain. Search
   can't find what was added.
4. **Adding front matter in another tool** (Obsidian's `tags` and `aliases`, a static site
   generator's fields): dropped at the next DevBrain save.
5. **Deleting a note's file** (tidying the folder, a script): the note stays listed and opening it
   shows "Something went wrong".
6. **Creating a Markdown file in `notes/`**, or pointing an Obsidian vault at it and making a note
   there: nothing shows in DevBrain. Import is the way in, and nothing says so.
7. **A file whose front matter was removed or broken by an editor or script**: the note can't be
   opened, and a search rebuild drops it, title and all.
8. **Sync tools and atomic-rename editors.** `.devbrain` is hidden in the home folder, and the
   website says not to put it in a synced folder (`data-and-privacy.md`), so this is rare, but
   people symlink `notes/` into Dropbox or iCloud to read notes on a phone. What they bring:
   Dropbox's "(conflicted copy)" files beside the note, iCloud evicting files it thinks are unused
   ("Optimize Mac Storage" leaves `.nte_….md.icloud` and the real file is missing until
   downloaded), Syncthing's `.syncthing.*.tmp` files, and files that disappear for a moment while
   a replace lands. Editors that save by rename (vim, JetBrains' "safe write") do the same in
   miniature.

Things that already work: a Windows editor's CRLF and BOM, and an edit made between runs showing
in the editor the next time the note opens.

## What should happen

Whether DevBrain is running or not, the rules are the same; only when they are applied differs.

| Outside DevBrain                         | Rule                                                                                                                                                                                                                                                                      |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Body edited                              | The file wins. Preview, search and mentions are brought up to date (a `fileChanged` change, below). An open editor with nothing waiting to save loads it; one with a change waiting gets a conflict (below).                                                              |
| Front matter `title` edited              | The file wins: the row takes the new title. A rename in the app writes the file at once, so the two only differ when the file was changed after.                                                                                                                          |
| Other front matter added                 | Kept, in order, by every DevBrain save.                                                                                                                                                                                                                                   |
| Front matter missing, or no `id`/`title` | Read the whole file as the body, the title from the row; the next save writes front matter back.                                                                                                                                                                          |
| Front matter that isn't valid YAML       | The note opens read-only and says why (as the markdown layer's `unreadable` does), so a save can't wrap broken YAML into the body. Search keeps its title.                                                                                                                |
| `id` in front matter differs             | The file's name is the key; the row wins, and the next save writes the right `id`.                                                                                                                                                                                        |
| File deleted                             | Never delete or trash the row on our own: a sync tool or a replace can make a file vanish for a moment. The note shows "This note's file is missing" with **Move to Trash** and **Recreate** (an empty note, or its last indexed text). Checked again before it is shown. |
| File created (not `<note id>.md`)        | Ignored, as now. Import is the way in, and the website says so. Conflicted copies and temp files fall under this rule.                                                                                                                                                    |
| `<note id>.md` with no row               | Ignored (a backup put back after a delete); logged.                                                                                                                                                                                                                       |
| File renamed                             | A delete of the old name; the new name is ignored.                                                                                                                                                                                                                        |

**The title's source of truth is the row, mirrored into the file**: every rename writes both, so
the file's `title` is always current, and an edit to it outside is adopted like any other edit.
The first heading is never the title: notes often start with a heading that isn't one, and import
(`import-export.md`) already takes the title from front matter or the file's name.

**A conflict with an open editor.** The editor already loads a new `remote` text when no save is
waiting, and lets a waiting save win (`docs/editor.md`). That last rule is what loses the outside
edit, so a save says which text it started from: `updateNoteContent(id, content, { base })`, where
`base` is the hash of the file as the editor loaded or last saved it. If the file's hash on disk
differs, core refuses with `NoteConflictError` (`note_conflict`) and writes nothing. The renderer
shows "_Title_ was changed outside DevBrain" with **Use the File's Version** (reload; the editor's
change is lost, so it's put on the clipboard) and **Keep Mine** (save again with the new base).

**Announcing it.** A change found on disk is sent as a new `NoteChange`,
`{ type: 'fileChanged'; note; content }`, through `NoteService.onChange`, so search and mentions
reindex as they do for `updated`. The `ChangeTracker` maps it to `note` and to a new
`ChangedEntity`, `noteContent`, which `ENTITIES_READ_BY_ROUTE` gives to `notes.readContent`. An
in-app save stays `updated` and doesn't touch `noteContent`, so the editor's own saves still never
refetch the file (the reason `readContent` reads nothing today). A missing file is
`{ type: 'fileMissing'; noteId }`, mapped to `note`.

## Designs

All three share the fixes that need no detection (rename writes the front matter, other front
matter kept, lenient reads, a typed missing-file error) and the rules above. They differ in when
DevBrain finds out.

To find out cheaply, each note's row records what DevBrain last wrote or read: `file_hash` (a
SHA-1 of the file's bytes), `file_size` and `file_mtime`, as new nullable columns (a generated
"Add" migration; null means "unknown, check it"). Every write by DevBrain sets them. A file whose
size and mtime match is taken as unchanged; one that differs is read and hashed, and only a
different hash is a change, so `touch` and copies that keep the content cost one read.

### A. Check when a note is read, and scan when the workspace opens

- **On read**: `readContent` compares the file with the row's record and, on a difference, runs
  the reconcile above before returning. Opening a note always shows the file and brings its
  preview, search and mentions up to date.
- **On save**: the `base` check.
- **On open**: after `startIndexes`, in the background, `NoteService.reconcileAll()`: `readdir`
  plus a `stat` per note (75 ms warm for 3,000), reading only the changed ones, through the same
  `track` and `whenIdle` the indexes use, so `Workspace.close` waits for it. Catches edits,
  deletes and broken front matter made between runs.
- **Core:** the columns; `reconcile(id)`, `reconcileAll()`; `NoteConflictError`,
  `NoteFileMissingError` (`note_file_missing`); the two new `NoteChange` types.
- **IPC:** `notes.readContent` returns `{ content, hash }`; `notes.updateContent` takes `base`.
  `ChangeTracker` and `ENTITIES_READ_BY_ROUTE` as above. A page under **Current workspace** in
  Settings (General, beside the Danger zone; Data & storage is for all workspaces) gets **Rebuild
  Search Index** (`workspace.rebuildIndexes`: search and mentions), the user's repair step for
  anything the rules miss.
- **Renderer:** the conflict prompt and the missing-file state in `NoteEditor` and the note's
  sheet; `useEditorAutosave` carries the base.
- **Website:** `notes.mdx`'s caution becomes "DevBrain picks up changes made in other apps when you
  open the note or the workspace", with the conflict prompt, the front matter rules, and "add notes
  with Import"; troubleshooting gets the missing-file state. **Privacy policy:** no change.
- **Cost:** M.
- **Risks:** an edit made while DevBrain runs shows in search only when the note is opened or the
  workspace reopens. mtime on some file systems (FAT, network shares) has a 2 s resolution, so
  size and mtime alone could miss a quick same-size edit; the hash on read covers the cases that
  matter (opening, saving).
- **Rules out:** nothing. B builds on it.

### B. A, plus a watcher while the workspace is open

`fs.watch` on `notes/` alone (flat, not recursive: one inotify watch on Linux, no native module),
started with the indexes and stopped first in `Workspace.close`. Each event's file name is
gathered for 100 ms, then `stat`-ed and compared with the row's record; a match (DevBrain's own
save) does nothing, a difference runs `reconcile(id)`. Temp files and names that aren't
`<note id>.md` are skipped. A watcher that errors (the folder removed, a network share) is dropped
and logged; the next open's scan catches up.

- **Adds:** an open note follows an outside edit live, and search, previews and mentions are right
  without opening the note.
- **Cost:** A + S/M (the watcher is small; testing it on three OSes isn't).
- **Risks:** platform differences in what `fs.watch` reports (macOS coalesces, a network share may
  report nothing), so tests must not depend on event counts; editors that save by rename look like
  a delete for 100 ms, which the second `stat` covers.
- **Rules out:** nothing.

### C. Chokidar or `@parcel/watcher` instead of `fs.watch`

- **chokidar 4** is plain JavaScript over `fs.watch`, with atomic-write handling and polling as a
  fallback for network drives. No packaging cost, but a dependency to bundle for what a flat folder
  and a `stat` already do.
- **`@parcel/watcher`** is native (FSEvents, inotify, `ReadDirectoryChangesW`) and reports events
  since a snapshot, which would replace the open-time scan. It needs its prebuilt binary listed
  in `electron-builder.yml`'s `files` and `asarUnpack` like better-sqlite3, per platform and
  architecture, and another native module to keep building with each Electron.
- **Cost:** B + S (chokidar) or + M (Parcel).
- **Rules out:** nothing, but Parcel's packaging cost buys little for one flat folder.

A bigger option was left out: making the files the source of truth (the project and links in
front matter, the database rebuilt from the folder). It is L, changes what "plain Markdown on
disk" promises, and the columns above don't stand in its way if it's wanted later.

## Recommendation

**A before v1.0; B after it. Not C.** A fixes every case that loses or hides work (2, 4, 5, 7) and
heals the drift in 1, 3 and 6 whenever a note or the workspace is opened, with no new dependency.
B is about seeing changes live, which matters less once a save can't overwrite an outside edit.

### Before v1.0

1. **The file follows the row.** A rename (`updateNote` with `title`) rewrites the front matter
   through the note's save queue (read, replace the title, write atomically); every save keeps
   front matter keys other than `id` and `title`, in order. Fix the claim in `docs/editor.md` and
   `query-invalidator.ts`. _Tests:_ `notes/service.test.ts`: a rename writes the file; a rename
   queued behind a save keeps the save's body; `tags` survives a save and a rename.
2. **Lenient reads and a missing file.** Missing front matter or keys read as body with the row's
   title; broken YAML is `malformed_note_file`, shown read-only; a missing file is
   `note_file_missing`, shown with **Move to Trash** and **Recreate**. `search.rebuild` and
   `indexNoteFiles` index the title of a note whose file can't be read. _Tests:_ `local/notes.test.ts`
   for each read; `search/service.test.ts` (the title stays searchable); renderer tests for the
   two states.
3. **Record what was written.** The `file_hash`, `file_size`, `file_mtime` columns (a generated
   migration, nothing to fill: null means unknown), set by every write. _Tests:_ service tests that
   each write path records them.
4. **Reconcile on read, and refuse a stale save.** `reconcile(id)` in `readContent`;
   `fileChanged` and `fileMissing`; `noteContent` in the `ChangeTracker` and
   `ENTITIES_READ_BY_ROUTE`; `base` on `notes.updateContent`, `note_conflict`, and the renderer's
   prompt. _Tests:_ core (an outside edit updates preview, search and mentions on read; a save
   with a stale base writes nothing; DevBrain's own save is not a change), `ChangeTracker` mapping,
   the editor's autosave with a conflict (`src/renderer/tests/editor`), and a website docs update
   in the same PR.
5. **Scan on open, and Rebuild Search Index.** `reconcileAll` after `startIndexes`, waited on by
   `close`; the Settings row. _Tests:_ core (edits, deletes and broken front matter made while
   closed are found; untouched files aren't read), a timing on `npm run seed:large` added to
   `docs/performance.md` (budget: under 200 ms with nothing changed).

### Can wait

- **B, the watcher**, with a test per OS in CI that edits a file and waits for the change (by
  content, not event count).
- **Adopting new files** in `notes/` as notes, if users ask (it would rename their file to
  `<id>.md`, which breaks the other tool's reference to it, so it needs its own design).
- **Keeping CRLF and a BOM** on save for files written that way.

## Open questions

1. Front matter `title` edited outside: adopt it (recommended), or keep the row's and write it
   back?
2. A file deleted outside: show the missing state (recommended), or move the note to the trash?
3. On a conflict, is **Use the File's Version** with the editor's text on the clipboard enough, or
   should DevBrain keep the losing text as a new note?
4. Ship **Rebuild Search Index** in Settings for v1.0, or keep it a support-only step?
5. Should the website keep advising "quit DevBrain first" for outside edits until B lands, or is
   the conflict prompt enough to drop it?
6. Is the open-time scan's cost acceptable without a measurement on a cold start of the seeded
   workspace first? (Recommended: measure before step 5 merges.)
