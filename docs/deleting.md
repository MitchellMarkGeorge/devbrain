# Deleting tasks, projects and notes

The UI calls archiving "moving to trash": it sets `archivedAt` and can be undone. Deleting removes
an item for good, and is only offered on the Trash page, for items already in the trash (Figma,
"v2 Screens": "Trash – row right-click menu" and "Trash — delete permanently confirm"). Menus and
detail views offer "Move to trash" and no delete. So core deletes only archived items and refuses
an active one with `NotArchivedError` (`not_archived`), the error restore already uses. The code
still says "archive"; renaming it to trash is a follow-up.

## Where it lives

`deleteTask` (`core/tasks`), `deleteProject` (`core/projects`) and `deleteNote` (`core/notes`), exposed as
`tasks.delete`, `projects.delete` and `notes.delete`, like `deleteEvent` (`core/events`) and
`events.delete`. They are in each entity's area rather than the archive's because each
needs what only its own area has: the task tree and its sync rules for tasks, and for notes the notes folder and the
queue of content saves the delete must wait behind.

Each delete runs in one transaction and sends a `deleted` change as its last step, inside it, so
search drops the rows in the same commit, as an archive does. The `ChangeTracker` maps it to the
deleted kind plus the kinds that lost a link to it.

## What goes, what stays

Foreign keys do the work; `runMigrations` leaves them on for the connection, and the tests check
it.

| Deleted | Removed with it                                                                                                                      | Kept, with the reference cleared                                                                                      |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Task    | Its subtasks at any depth (`parentTaskId` cascades); their links; the time scheduled for any of them (`time_blocks.taskId` cascades) | Their task notes (`notes.linkedTaskId` set null)                                                                      |
| Project | Its external link                                                                                                                    | Its tasks and notes (`projectId` set null)                                                                            |
| Note    | Its markdown file, after the commit                                                                                                  | Tasks made from it, subtasks included (`linkedNoteId` set null); the task it was the task note of, which now has none |

- **Only from the trash.** A task needs its whole subtree archived. Archiving takes the subtree
  along. Sync archives a removed Linear task on its own, but makes its sub-issues that stay synced
  top-level in the same write (`removeTasks`), so none stays live under it. The check stays as a guard: deleting a task would take any
  live task below it along, so it is refused until they are gone too.
- The response lists every id removed (a task's whole subtree) and every row that lost a link.
- **Projects keep their tasks and notes.** They are the user's own work, and a project is a
  grouping. Deleting them too is a delete of each. Archived ones stay archived.
- **One task note per task** still holds: `notes.linkedTaskId` is unique, and a delete only clears
  it. A freed note can become another task's task note.
- **Deleting a task note** leaves its task as it was: the link lives on the note, so the task row
  is not written. The response's `linkedTaskId` names the task, which can then take a new task note.
- **Search, favorites and recents.** Favorites and recents are columns of the rows and go with them.
  Search entries are removed through the change.
- **A note's file** is removed after the row's transaction commits, so a failed delete never leaves
  a row without its file. If removing the file fails, the delete has still happened: the call
  resolves with `fileRemoved: false` and logs the error's class. The file stays in the notes folder,
  which nothing reads without a row. A content save already queued for the note runs first; one
  called later finds no note.
- `general.confirmBeforeDeleting` is the renderer's to check. Core never reads it.

## Synced items

| Link state                         | Delete                                                                               |
| ---------------------------------- | ------------------------------------------------------------------------------------ |
| none (local)                       | Allowed                                                                              |
| `synced`                           | Never archived, so refused with `not_archived` (`external_read_only` is checked too) |
| `detached` or `removed` (any kind) | Allowed, nothing recorded for sync                                                   |

A detached task is the user's own copy of a provider item, and they own the copy, not the item. A
`removed` one is the same: the provider no longer assigns it, and what is left is the user's.
Deleting either deletes the copy and its link, and nothing else. Sync keeps no record of it, so if
the provider sends the same item again (it is still assigned and changes, it is found by reconcile,
or it is assigned again later), sync treats it as never mirrored and adds it as a new synced task.
That is the provider's state coming in, not the deleted copy coming back, and DevBrain does not try
to suppress it. The same holds for detached and removed projects.

- A synced task only has synced tasks below it, and a detached or local one none, so checking the
  whole subtree refuses exactly the synced ones.
- A project that is not synced holds no synced tasks (sync moves them out before detaching it), so
  deleting one writes no provider-owned field.

## Writes to items in the trash

A task, project or note in the trash opens read-only on its page (`TrashedStatus` and
`TrashedActions`, the page made `inert`). Core holds the same rule, so it does not depend on the renderer: every write a user makes
to a row in the trash is refused with `AlreadyArchivedError` (`already_archived`), changes nothing
and sends no change. Restoring the item makes it writable again.

- **Where.** `assertNotTrashed` and `assertRowNotTrashed` (`src/main/core/shared/trash.ts`), called
  before the write next to `assertEditable`, as it is for synced rows.
- **What it covers.** Tasks: `updateTask` (title, description, priority, dates, pull request),
  `updateTaskStatus`, `updateTaskProject`, `updateTasks` (one trashed task refuses the whole batch),
  `updateTaskLinks`, `promoteSubtask`, `demoteTask` (either side), `createSubtask` under one,
  `convertTaskToProject`, and `detachTask`/`reattachTask`. Projects: `updateProject` (title,
  description, dates, colour) and `updateStatus`. Notes: `updateNote` (title, project, links) and
  `updateNoteContent`. Favourites: favoriting and unfavoriting any of the three; a favorite the item
  had is kept, and it shows again once restored.
- **What it leaves alone.** `SyncWriter` writes the rows it mirrors whatever their state (it
  archives a removed item and restores it when it comes back), and the archive's own archive,
  restore, delete and empty-trash paths are the way into and out of the trash. Neither calls it.
  Reads that already ask for an active item (`duplicateTask`, `taskToMarkdown`, `readContent`, …) keep
  answering `not_found` for one in the trash.
- **A content save already running** when the note goes to the trash finishes; one queued behind
  it is refused.

### Why `already_archived`, not `not_found`

`AlreadyArchivedError` is `NotArchivedError`'s counterpart: delete and restore refuse an item that
is not in the trash with `not_archived`, and writes refuse one that is with `already_archived`, the
code archive already sends for "this is in the trash". `NotFoundError` would say something false:
the row exists, `tasks.get`, `projects.get` and `notes.get` return it, and its page shows it. The
renderer reads `not_found` as gone (the pages' loaders show the not-found page, and a failed
write's toast says "It may have been deleted"), while `already_archived` says "It's already in the
trash." It also keeps the two cases apart: `not_found` stays the answer for an id with no row, such
as one deleted for good.

Before this, the writes that read the row as active first (`updateTaskLinks`, `promoteSubtask`,
`demoteTask`, `createSubtask`, `convertTaskToProject`, `updateTasks`, detach and a note's content save)
answered `not_found`; they now answer `already_archived` like the rest.

## Empty trash

`emptyTrash` (`core/archive`), exposed as `archive.emptyTrash`, deletes every item in the trash for
good. It lives with the trash: one transaction deletes every archived task, project and note, so
either the whole trash goes or none of it. Then the deleted notes' files are removed through
`removeDeletedNoteFiles`, the one part it leaves to the notes area (`core/notes`), which writes the
notes folder: each file goes in its note's turn, after the content saves already queued for it.

- **The same rules as one delete.** Links work as in the table above: a task takes its subtasks and
  their links, a project leaves its tasks and notes with no project, a note leaves the tasks linked
  to it. An archived task with an active or synced task anywhere below it stays in the trash, as
  `tasks.delete` refuses it; the response lists it in `keptTaskIds`.
- **One step per kind.** `emptyTrash` runs a private function for each, inside the transaction:
  tasks first, then projects, then notes, so the later steps' unlinked rows are only tasks that are
  left.
- **One change**, the archive's `emptied`, sent once the rows are gone from the tables, search and
  mentions. It names every id deleted and every row left that lost a link (`unlinkedTaskIds`,
  `unlinkedNoteIds`), so the `ChangeTracker` reports those kinds too.
- **The files after the commit.** Each waits behind the content saves already queued for its note.
  A file that can't be removed does not stop the others or undo anything, as with `notes.delete`:
  its error class is logged, and its note id is listed in `filesNotRemoved`. The file stays in the
  notes folder, which nothing reads without a row.
- **The response** lists the ids removed (`taskIds`, `projectIds`, `noteIds`), `keptTaskIds` and
  `filesNotRemoved`. Rows that only lost a link are not listed; the response's `changed` names
  their kinds.
- `general.confirmBeforeDeleting` is the renderer's to check, as for one delete.

## The trash

`listArchived` (`core/archive`), exposed as `archive.listArchived`, lists the trash newest first. It
pages the three tables as one union by `archivedAt` and id. Then it reads what each row draws with
one query per kind on the page, plus one batched lookup of the provider links per linked kind. A
page costs the same few queries however many rows it has, and the union's keyset stays on its own
columns.

- **What each row carries** (`ArchivedEntity` in `src/common/types/archive.ts`):
  - a task: its status, its project and its link (a detached item's key);
  - a project: its status, colour and link;
  - a note: its preview (the first line) and its project.
- **A row's project is shown even when it is in the trash too.** Archiving a project takes its tasks
  and notes along, and the pill says where they came from. Lists elsewhere leave archived projects
  out.
- **Opening a row** opens the item on its own page, read-only. `tasks.get`, `projects.get` and
  `notes.get` return a row in the trash (each service's `getById` takes `includeArchived`), and so
  does `notes.readContent`, for the note's body. A quiet status (the can in red, on a grey band) says "Trashed 3m ago"
  (`TrashedStatus`): under a task's title, in place of a note's "Edited …", and at the end of a
  project's tabs, so it shows on every tab. The title bar's star and "…" menu give way to Delete
  forever and Restore (`TrashedActions`); Delete forever asks as Trash's does, then leaves the
  page (back where it was opened from; Projects for a project), and only once the page left for
  is drawn deletes the item (`remove`'s `leave`). Deleting first would leave the page on screen
  while the call refetches what it changed, and so ask for the item just deleted: a read that can
  only fail, which the call waits for. Trash is then drawn before the delete has gone through,
  from a cached list that still has the item, so it leaves out the rows whose delete is under way
  (`useDeletingIds`, through `useMutationState`). The delete's mutation starts as it is confirmed,
  with leaving the page as its first step, so the row is never drawn, rather than drawn and then
  taken away. A failed delete brings the row back, with its error
  toast. The content is inert; the project page's tabs still switch.
- **Several at once.** Rows select as the other lists' do (a checkbox, X), and the selection bar
  restores them (Restore) or deletes them for good (Delete forever, asking once when
  `confirmBeforeDeleting` is on). Switching tab clears the selection. Each is one call, below.
- Core refuses every write to a row in the trash too, not only the inert pages: see "Writes to
  items in the trash" above.

## Restoring

`restoreTask`, `restoreProject` and `restoreNote` (`core/archive`; and `restoreMany`, below) undo a
move to the trash. Each runs in one transaction and sends one `restored` change. Its tasks and
projects are back in search with it; its notes are indexed from their files after it commits.

- **What comes back is what went.** Moving an item to the trash stamps it, and everything it takes
  along, with one `archivedAt` (`planArchive` and `applyArchivePlan`): a task takes its subtree and
  their task notes, a project its tasks with their subtrees (a subtask's project is its own, so one
  may be in another project or none; it goes with its parent all the same), their task notes and
  its own notes. Restoring brings back
  only the rows stamped with the chosen item's own `archivedAt`: a task, the part of its subtree
  and the task notes with that time (`restoreTaskTrashedWith`); a project, its tasks and notes and
  their task notes with it (`restoreProjectTrashedWith`). A subtask, task or note that went to the
  trash on its own before, at another time, stays there: the user trashed it separately, and
  restores it separately. The same goes for a Linear task or sub-issue sync moved to the trash in
  an earlier run, as Linear archives sub-issues with their parent. Every version of `archiveTask`
  and `archiveProject` stamped an item and what it took with one time, so this holds for items
  trashed before the rule too. Sync stamps every task it removes in one run with one time too.
- **A row sync moved to the trash comes back detached.** Sync moves a task or project to the trash
  when its provider removes it (an issue deleted in Linear, or out of what DevBrain syncs), with
  its link `removed`. Restoring it turns that link `detached` in the same transaction
  (`detachRemovedLinks`): restoring is the user taking it back, so sync stops overwriting it if the
  item returns in the provider, and Reattach hands it back. The renderer always asks first
  (`useConfirmRestore`), as Detach does, when an item chosen is `removed`. Since a restore brings
  back only what went with the item chosen, the `removed` rows it detaches are that item and the
  sub-issues sync trashed with it in the same run; one trashed on its own is never pulled back
  unasked.

## Restore or delete several

`restoreMany` and `deleteMany` (`core/archive`), exposed as `archive.restoreMany` and
`archive.deleteMany`, take the rows chosen in Trash by kind (`TrashSelection`: `taskIds`,
`projectIds`, `noteIds`). They live with the trash, like `emptyTrash`, because a selection mixes
the three kinds.

- **All or nothing.** Each runs in one transaction. Every id is checked first: an unknown one
  fails the call with `not_found`, one not in the trash with `not_archived`, and nothing changes.
  An empty selection is refused as invalid input.
- **Overlaps are resolved in core.** Restoring goes projects first (each with what went to the
  trash with it, as `restoreProject`), then tasks (each with its subtree and notes, as
  `restoreTask`), then notes. A row an earlier step already brought back, such as a task that went
  to the trash with a chosen project, is restored once, not refused. Deleting takes a task's subtree with it, so a chosen subtask goes with
  its chosen parent.
- **Deleting is `emptyTrash` limited to the selection.** It uses the same per-kind steps, so the
  same rules hold: a task with an active or synced task below it stays (`keptTaskIds`), a project
  leaves its tasks and notes, and the notes' files go after the commit (`filesNotRemoved`). It
  returns the same `EmptyTrashResult`.
- **One change each.** `restoreMany` sends one `restored`, and `deleteMany` one `emptied` (the
  change for rows deleted from the trash, all or some). Search, mentions and the `ChangeTracker`
  follow them as they do one restore and Empty trash.
