# Experience and motion audit, 22 December 2026

How the app moves and responds, checked against its own rules: the
[motion proposal](proposals/quiet/motion.md), the README's [Motion](README.md#motion) section and
the `motion` tokens. The question asked of every surface: does it feel modern and intuitive, is it
quiet (motion only where it says something), and does the same thing behave the same way
everywhere.

It is a findings report. The first step of its suggested order, the fixes that needed no decision,
followed it in the same branch and is marked **fixed** below:

- 9: create dialogs leave in 150ms (measured after the fix).
- 11: one `TooltipProvider` at the root; a tooltip in a dialog shows after 400ms (measured).
- 12: the project's tabs name their thumb (`thumbId`), and it slides (measured).
- 15: `Progress` with no value travels its track; still under reduced motion. Not seen on the
  splash itself, which a fast open never shows.
- 8, in part: a floating sheet's backdrop, and the sidebar's drawer and its backdrop, leave in
  `duration-medium`.
- 16, in part: a pill that opens a popup keeps its size when pressed; `NoteCard` keeps its
  highlight while its menu is open; the chevrons of detail sections, the sidebar's groups and the
  editor's sections turn in `duration-medium` on `ease-move`, as a group heading's.
- 3, in part: the format toolbar waits 100ms, not 250ms.
- 21: the tokens' and README's usages, `toast-shift`, and the proposal's rows.

The second step, the motion that was missing, followed in its own branch:

- 2, in part: `DetailSection`'s panel and the editor's collapsible sections fold by height as they
  fade, and the sidebar's rows fade as their group folds (each measured: `duration-medium` on
  `ease-move`, turning back when toggled mid-way, instant under reduced motion). Folds in the
  virtualized lists are still open.
- 14: completing a task fills its glyph from 60% in 150ms on `ease-out` and greys its title in
  200ms (both measured in the list), from `StatusIcon`, so the board's sheet and the calendar get
  it too.
- 3, in part: the slash and "@" menus and a table's row and column menu arrive in 150ms on
  `ease-out`, as every overlay (the table's size picker arrives the same way). They still leave at
  once: an exit was built and taken out again, as it meant keeping a menu the editor had already
  closed (for the table's, with a copy of its table and of where its handle was) for a 100ms
  fade. Still open in 3: the format and link toolbars, and the table's toolbars, handles and add
  bars, which still pop.
- 8, in part: a docked sheet slides its last 16px in as its column opens (measured: `translate`
  from 16px in 250ms on `ease-surface`, with the column's width). It was mounted already open, so
  Base UI gave it no starting style; `EntitySheet` now keeps the `Sheet` mounted, closed. The
  crossfade when a sheet shows another item is not built: see finding 8.

The third and fourth steps were cut to what is worth it, and followed in one branch: from "Trust",
only undo (5); drafts in create dialogs (6) and the trash's double step (4) are decided against.
From "Decisions, then parity": keys (19), error states (20) and the focus ring's rule (10); how a
task opens (7) and the card views' parity (18) are decided against, and feedback after actions
(17) is left.

- 5, but for events: a project's status, dates, colour and name, and a note's name and project,
  go on the undo stack as a task's changes do. ⌘Z says what it took back ("Undid: Project status
  changed"), and says when it couldn't. A toast's Undo closes once ⌘Z has taken its change back.
  Deleting a local event still has no way back, and Convert to project no undo.
- 19, in part: ⌘[ and ⌘] step back and forward through the history, wherever focus is, and the
  title bar's arrows name them in their tooltips; New project is ⇧P (P alone is a row's project),
  shown in the New menu and the empty state; Home's task list is ambient, so ↓ and J work on
  arriving. Not done: keys on detail pages and in Trash, and the patchy or hard-coded hints.
- 20, in part: a sheet whose item can't be read shows a `LoadError` with Retry, as a page does;
  a group whose read failed stays in the tasks', notes' and projects' grouped lists, saying so
  with its own Retry, where notes and projects dropped it. Home's and Search's hand-rolled error
  states are as they were.
- 10, the rule: every control's ring appears at once and fades as focus leaves, as `Button`'s
  did. The ring's `box-shadow` transition takes `--ring-speed`, 0ms on the focused element
  (measured by tabbing through Settings, the board and the notes' cards: 11 kinds of control,
  none fading in). The ring's weight on rows (1px or 2px) is as it was.

Everything else is open.

**How it was done.**

- **Read:** every stylesheet and component under `src/renderer` that transitions, animates or
  uses Motion, and the features' actions, toasts, confirmations, loading states and keys.
- **Measured:** the built app (at `adfe4ce3`) over the seeded dev workspace, driven through
  Playwright. While each interaction ran, `document.getAnimations()` was sampled every frame, which
  gives the property, duration, curve and delay of everything that actually moved. About 70
  interactions: menus, dialogs, ⌘K, tooltips, the docked sheet, the board, the calendar, toasts,
  the sidebar, the editor's menus.

Each finding says which: **measured** (seen in the running app), **read** (from the code) or
**unverified** (likely from the code, not confirmed running). Motion's layout animations (the
views' thumb, the board's drop) don't show in `getAnimations()`, so those are read only.

## Summary

The foundation is good, and better than most apps of this size. Timings are tokens almost
everywhere, the overlay family is uniform, nothing bounces, staggers or loops (Home's light is the
one, intended, exception), nothing runs longer than 250ms, and reduced motion is handled at the
token level. The app is not overbearing anywhere. Its weakness is the opposite: **the moments
that most need motion to explain them are the ones that have none**, and a handful of places
behave differently from their siblings.

| #   | Finding                                                                        | Kind         | Size   |
| --- | ------------------------------------------------------------------------------ | ------------ | ------ |
| 1   | Rows never animate in or out: complete, trash, restore, filter, quick add      | missing      | high   |
| 2   | Folds snap: groups, subtasks, sheet and page sections, editor sections         | missing      | high   |
| 3   | The editor's own overlays pop in and out; the format toolbar waits 250ms first | inconsistent | high   |
| 4   | Move to trash both confirms and offers Undo                                    | overbearing  | high   |
| 5   | Undo is tasks-only, and ⌘Z is silent                                           | inconsistent | high   |
| 6   | Create dialogs lose everything on Esc or a click outside                       | experience   | high   |
| 7   | The same task opens as a page from a list and as a sheet from the board        | inconsistent | medium |
| 8   | A sheet showing another item doesn't crossfade; its 16px slide doesn't play    | missing      | medium |
| 9   | Create dialogs close in 200ms, every other dialog in 150ms                     | bug          | medium |
| 10  | Focus rings fade in on most controls and cards, and are instant on others      | inconsistent | medium |
| 11  | Tooltips in dialogs and outside a workspace wait 600ms, not 400ms              | bug          | medium |
| 12  | A project's tabs don't slide                                                   | bug          | medium |
| 13  | The calendar's view change is two fades in a row, and steps queue              | differs      | medium |
| 14  | Completing a task has no in-place feedback                                     | missing      | medium |
| 15  | The splash's progress bar has no "working" state                               | bug          | medium |
| 16  | Chevrons, card hovers, press feedback and exits differ between siblings        | inconsistent | medium |
| 17  | Feedback after actions differs by entity and by where you clicked              | inconsistent | medium |
| 18  | Card views lose keyboard and selection; menus and bars differ per entity       | inconsistent | medium |
| 19  | Keys: no Back/Forward, New project unbound, Home's list not ambient            | experience   | medium |
| 20  | Sheets' and groups' error states don't follow the pages' rule                  | inconsistent | medium |
| 21  | The spec contradicts itself in four places                                     | docs         | low    |
| 22  | Small things                                                                   | polish       | low    |

**Suggested order** is at the end. Findings 1 and 2 are the ones that would most change how the
app feels; 4, 5 and 6 are the ones that would most change how much it can be trusted.

## What is right, and should stay

- **One overlay family.** Menus, context menus, selects, popovers, tooltips, hover cards and the
  calendar's cards all arrive in 150ms on `ease-out` from 96% and 4px toward their anchor, and
  leave in 100ms (measured on each). Dialogs, alert dialogs and ⌘K arrive in 200ms on
  `ease-surface` and leave in 150ms (measured, except finding 9).
- **Interruptible.** Everything Base UI opens is a transition on its starting and ending styles,
  not a keyframe, so a menu closed while opening turns back.
- **Layout moves together.** The sidebar's column, the page's margin and the sidebar itself run in
  one 250ms transition (measured); the docked sheet's column opens in 250ms and closes in 200ms.
- **Pages don't transition.** Navigating shows only the sidebar item's 100ms colour change
  (measured on every page). This is the right call and the main reason the app feels fast.
- **Nothing idle.** The only infinite animations are Home's light, the spinner and the skeleton's
  pulse (measured: nothing else was ever running at rest).
- **Hover is uniform:** 100ms on fill and colour, on rows, buttons, pills and sidebar items.
- **Tokens in JS too.** Every Motion duration and curve comes from `DURATION` and `EASE`, with one
  exception (finding 13).
- **Shared plumbing for experience:** one toast API with two lifetimes, `useMoveToTrash`,
  `useConfirm`, `LoadError`, `useModals` returning focus, one keymap, tooltips required on every
  `IconButton`. The pattern worth copying everywhere is the tasks' "leaves the view" rule: a task
  that drops out of the current filter after an edit gets a toast with Undo; one that stays gets
  nothing (`features/tasks/hooks/use-task-actions.ts:145`).

## Findings

### 1. Rows never animate in or out (high; read, and measured for trash)

**Decided against.** Rows leaving and arriving were built (a hook that held a row gone from its
list's data until it had closed up, with a 600ms beat after completing) and taken out again: the
motion wasn't needed, and it cost too much. Every list frame kept a second copy of its rows and
compared them on each change, a leaving row animated its height (layout for every row under it,
each frame, through the virtualizer's measuring), and focus had to be moved off a row as it went.
A row is simply gone, or there. Completing still shows in place (finding 14) wherever the row
stays. The `leaving`, `entering` and `onLeft` that `TaskRow`, `ListRow` and `TaskList`
had, which nothing passed, are removed with it, and the spec's rows are struck.

The spec's rows "Completing a task", "A new row" and the virtualized lists' `leaving` state are
built in the components and never used. `TaskRow`, `ListRow` and `TaskList` implement `leaving`,
`entering` and `onLeft` (`components/lists/TaskRow/TaskRow.module.css:207-239`,
`ListRow.module.css:69-101`), their guides document them, and only stories pass them: nothing in
`features/`, `sheets/` or `shared/` does. `NoteList`, `ProjectList` and the trash list don't plumb
them at all.

So completing, trashing, restoring, filtering a row out and quick add all change the list in one
frame, in every list. Measured on Move to trash: the dialog left, the toast rose, and no row
animated. This is the app's most frequent action and the place where "where did it go" matters
most. It also makes the board (where a status change slides the cards over) feel like a different
app from the list.

**Fix.** One shared hook that holds ids as leaving and drops them on `onLeft`, used by the task,
note, project and trash frames. The spec's 600ms beat after completing needs a token
(`duration-beat`, 0 under reduced motion) so no timer waits when motion is off.

### 2. Folds snap (high; read)

**Fixed, but for the lists.** Sections, the editor's sections and the sidebar's rows now fold
(below); groups and subtasks in the virtualized lists still drop their rows in one frame. A
fold there hides every row of a group at once, most of them outside the window, and the sticky
heading and scroll position would have to move with it. Left as it is; with finding 1 decided
against, strike the row from the spec for the lists.
`DetailSection`'s only collapsible use in the app today is `MentionsSection`, which no page
draws, so its fold was measured in its story, not in the app.

Only the chevron turns. The spec: "the height closes up as the rows fade… what's below follows",
200ms on `ease-move`.

- **Grouped lists and subtasks in the list tree** drop the rows from the data
  (`components/lists/TaskList/TaskList.tsx:227`, `NoteList`, `visibleRows` in `TaskListFrame`).
- **Sections on the task page and in sheets** (`DetailSection`): the panel has no transition
  (`DetailSection.module.css:72-75`). This covers subtasks, an event's linked tasks and note, and
  the project overview.
- **The editor's collapsible sections** toggle `display: none`
  (`components/editor/EditorContent/EditorContent.module.css:285`).
- **The sidebar's groups** do animate their height, but the rows don't fade and the chevron (150ms)
  finishes before the panel (200ms) (`components/shell/Sidebar/Sidebar.module.css:196,244`).

**Fix.** `DetailSection` first, as it is cheap: Base UI's `--collapsible-panel-height` with
starting and ending styles, `duration-medium` on `ease-move`. Lists reuse finding 1's mechanism;
if that costs too much for large groups, strike the row from the spec rather than leave it
promised.

### 3. The editor's own overlays don't follow the family (high; read, measured for the slash menu)

**Fixed in part:** the slash and "@" menus and the table's row and column menu arrive as the
family does; they still leave at once (see the top). The toolbars and the table's controls are as
described below.

Every overlay the editor opens from a button (Turn into, the code language, hover cards) is
standard. Every overlay it opens _itself_ pops:

| Overlay                                  | In                        | Out     |
| ---------------------------------------- | ------------------------- | ------- |
| Slash menu, "@" menu                     | none                      | none    |
| Format toolbar                           | waits 250ms, then appears | instant |
| Link toolbar                             | jumps from above to below | instant |
| A table's row and column menu            | none                      | none    |
| A table's toolbars, handles and add bars | none                      | none    |
| The table size picker beside the menu    | none; the popup widens    | none    |

Causes, each small:

- The slash and "@" popup is mounted already open, so Base UI gives it no starting style, and the
  transition sits on an inner element that never gets the attributes
  (`components/editor/SlashMenu/SuggestionMenu.tsx:223-245`); it is destroyed on exit
  (`editor/suggestion/suggestion.tsx:149`).
- The format toolbar is TipTap's `BubbleMenu` with its default `updateDelay` of 250ms
  (`editor/FormatBubble.tsx:136`), longer than any motion in the system and not chosen here. While
  it shows, extending the selection moves it only after the same wait, as a jump.
- The table menu is rendered only while open (`editor/TableControls.tsx:698`), so it can neither
  open nor close with a transition.
- Crossing a table with the pointer pops two add bars, a toolbar and the handles at once
  (`TableControls.tsx:486-623`). It is the busiest moment in the app, and the nearest it comes to
  overbearing.

**Fix.** Give the four the standard arrival and exit; set `updateDelay` to about 100ms; fade the
table's controls in `duration-fast`, as a row's checkbox does, and consider showing the table
toolbar only when the caret is in the table.

Smaller, in the editor: pointing at a table's alignment buttons draws the focus ring
(`TableMenu.module.css:35`); two native `title` tooltips where the app's `Tooltip` belongs
(`TableMenu.tsx:136`, `editor/EntityPillView.tsx:114`); toolbar buttons have no press; ticking a
to-do fades the box but snaps the text; "Turn into task" shows nothing while it works, and
nothing if the task was made but not linked (`editor/turn-into-task.ts:66`); the gap cursor's
blink ignores reduced motion (`styles/tiptap.css:52`).

### 4. Move to trash confirms and then offers Undo (high; read, measured)

`shared/hooks/use-move-to-trash.tsx:76-94` opens a dialog (on by default,
`main/core/settings/defaults.ts:18`), then shows an Undo toast and registers ⌘Z. Measured: a
200ms dialog, a click, then a 250ms toast, for an action that is reversible three ways (Undo, ⌘Z,
the Trash). This is the one place the app is heavier than it needs to be, on one of its commonest
actions.

**Fix.** Default the setting to off, or confirm only when the preview shows collateral (subtasks,
a project's tasks). Keep the dialog for what can't be undone.

Related: reversible actions get the red button because `ConfirmDialog` defaults to destructive
(`components/ui/ConfirmDialog/ConfirmDialog.tsx:79`): Reset settings, Detach, Disconnect keeping
local copies. Red should mean data is lost. And "Deleted forever" toasts follow a confirm
(`features/trash/hooks/use-trash-actions.tsx:217,254,279`): the row going is the feedback.

### 5. Undo is tasks-only, and ⌘Z says nothing (high; read)

**Fixed, but for events** (see the top): a deleted local event and Convert to project are as
below.

- A task's status, priority, due date and project push an undo entry
  (`features/tasks/hooks/use-task-actions.ts:143`). The same edits on projects and notes push none
  (`features/projects/hooks/use-project-actions.ts:67-110`,
  `features/notes/hooks/use-note-actions.ts:84-91`). ⌘Z after a project's status change does
  nothing, or undoes an older, unrelated task edit.
- ⌘Z itself runs silently (`keyboard/KeyboardProvider.tsx:73`), and a failed undo goes only to the
  console. Calendar moves and in-view edits push entries with no toast, so there is no way to know
  what ⌘Z will take back.
- Deleting an event is the only destructive action with no feedback and no way back
  (`features/calendar/hooks/use-event-actions.tsx:138`).
- Convert to project trashes the task with no undo (`TaskDetailMenu.tsx:148`).

**Fix.** One shared write-with-undo helper for all three entities; a short "Undid: …" toast from
the entry's label; an Undo toast for a deleted local event.

### 6. Create dialogs lose their content on dismissal (high; read)

Dialogs close on Esc or a click outside (`components/ui/Dialog/Dialog.tsx:83`) and nothing keeps a
draft. The task and project dialogs hold a rich-text description and drafted subtasks. One stray
click loses them. For a tool whose point is "easy to put things in", this is the largest
experience risk found.

**Fix.** Keep the last dismissed draft per kind and restore it on reopening (quiet, and no dialog
about a dialog), or stop a click outside from closing a form that has been typed in.

### 7. The same task opens differently by view (medium; measured)

A row in the task list navigates to the task's page; a card on the board opens the docked sheet;
Home navigates (`TaskListFrame.tsx:165`, `TasksView.tsx:38-43`). Measured: the list click moved no
sheet. Switching Display from List to Board changes what a click means.

**Decision needed.** The sheet wherever a list is shown, with ⌘↵ or "Open as page" for the page,
is the more modern pattern and keeps your place in the list; or the page everywhere. Either, but
one.

### 8. The sheet (medium; measured)

**The slide and the exits are fixed; the crossfade is open, and needs a choice.** The sheet's
content is replaced in one render, so there is no old content left to fade. The ways to build it:

- **Fade the new content in only** (100ms, from the sheet's ground). Cheap, but for a moment the
  sheet is blank, which is not a crossfade and may read as a flicker.
- **A view transition** on the navigation that changes the item (the router's `viewTransition`),
  naming only the sheet's content. A true crossfade, but the whole window is snapshotted and
  stops taking input while it runs, on pages as heavy as the calendar, and Back and Forward don't
  get it.
- **Keep the old content mounted** under the new for 100ms. A true crossfade, but two sheets'
  queries, editors and key scopes are live at once.

Or strike the row: at 100ms, the swap may not need it.

- **Showing another item doesn't crossfade.** The spec asks for 100ms. Measured: clicking a second
  card with the sheet open animated nothing but the cards' own hover.
- **The 16px slide doesn't play on opening.** Measured: the column's width ran its 250ms, but the
  sheet itself had no opacity or translate transition on the way in; both ran on the way out
  (200ms). Likely the same cause as finding 3: it mounts already open. Unverified as to cause.
- **A floating sheet's backdrop leaves slower than the sheet** (250ms against 200ms,
  `components/ui/Sheet/Sheet.module.css:14-19`), and the sidebar's drawer leaves as slowly as it
  arrives (`WorkspaceShell.module.css:340-345,384-392`). Read.

### 9. Create dialogs close in 200ms (medium; measured)

Every dialog should leave in 150ms. Measured: confirm dialogs and ⌘K do; New task's backdrop does,
but its box takes 200ms. `components/detail/CreateDialog/CreateDialog.module.css:19-25` sets the
whole `transition` in the `overrides` layer, which outranks Dialog's
`[data-ending-style] { transition-duration }`. The backdrop finishes before the box, on the app's
most used dialog.

**Fix.** Repeat the ending duration in the same rule's layer.

Also here: Expand and Collapse animate `font-size` and `line-height` over 250ms
(`CreateDialog.module.css:57-63`), which reflows the title every frame and is the largest motion
in the app. Let the title snap; move the box on `ease-move`, as the tokens say for a change of
size.

### 10. Focus rings (medium; read, measured on pills)

**Fixed, but for the rows' ring weight** (see the top).

The spec: the ring appears at once. In practice there are three behaviours:

- **Instant:** `Button` on arrival, the title bar's search, sidebar items, rows, the calendar's
  blocks.
- **Fades in over 100ms**, because the ring is a `box-shadow` and `box-shadow` is transitioned:
  `Badge` (measured), `Switch`, `Checkbox`, `Radio`, `SwatchPicker`, `Input`, `Textarea`,
  `DateRangePicker`, and the cards (`BoardCard`, `NoteCard`, `ProjectCard`, `CaptureBox`).
- **Instant in, fades out:** `Button`
  (`components/ui/Button/Button.module.css:36-40,62-69`).

**Fix.** One rule, in one place: `:focus-visible` drops `box-shadow` from the transition (or rings
are drawn as outlines). Decide whether a field's accent edge may fade and write it down. Ring
weight also differs on rows: 1px on most, 2px on `IntegrationRow`, `AccountRow`, the agenda and a
folded column.

### 11. Tooltip delay outside the shell (medium; read)

The only `TooltipProvider` (400ms, then instant between neighbours) is inside `WorkspaceShell`
(`WorkspaceShell.tsx:286`). `useModals` draws dialogs at the root, outside it, and onboarding and
Create workspace have no shell. There, tooltips fall back to Base UI's 600ms and never go instant
between neighbours. Measured inside the shell: 400ms, as specified.

**Fix.** Mount the provider once at the root.

### 12. A project's tabs don't slide (medium; unverified)

`features/projects/page/ProjectPage.tsx:111-141` renders the tabs inside a different parent per
tab, so the control remounts on each change and its thumb has nothing to slide from. The list
pages keep one instance and do slide. Hoist the tabs above the switch.

### 13. The calendar (medium; measured)

- **Changing view** is specified as a 150ms crossfade. Measured: a 100ms fade out on `linear` (the
  only curve in the app that isn't a token, `CalendarView.tsx:395`), then a 150ms fade in. 250ms
  with an empty frame between.
- **Stepping** can't be interrupted (`CalendarView.tsx:361`, "a move is never cut short"), against
  rule 8. Holding the key costs 250ms a step. Under reduced motion the shift goes but both fades
  and the wait stay.
- **Dragging** from To schedule has none of the board's feedback: no lift, no dimmed source, no
  settle (`CalendarAgenda.module.css:204-211`); events dragged in the grid use FullCalendar's own
  timings.
- A closed task's line is struck through here (`CalendarView.module.css:511`) and nowhere else.

### 14. Completing a task has no feedback of its own (medium; read)

**Fixed.** `StatusIcon` plays it (`complete-scale`), and rows, cards and the calendar's blocks
grey their titles in `duration-medium`.

The glyph swaps and the title greys in one frame (`StatusIcon.module.css` has no transition;
`TaskRow.module.css:339`). The spec asks for the glyph to fill and the title to grey over
150–200ms. This is the app's one earned moment of delight, and the right place to spend motion.
Put it in `StatusIcon`, so rows, cards, sheets and the calendar all get it.

### 15. The splash has no "working" state (medium; unverified)

`app/Splash.tsx:42` draws `<Progress value={null}>`, and `Progress` has no indeterminate style
(`components/ui/Progress/Progress.module.css`), so the bar should draw full and still, reading as
done. `Logomark`'s pulse, which its comment calls the splash's, is unused. Pick one and remove the
other.

`Progress` (250ms, `ease-out`) and `ProgressRing` (150ms, `ease-out`) also disagree with each
other and with the tokens (bars: `duration-medium`, `ease-move`).

### 16. Siblings that differ (medium; read)

| What                  | Variants found                                                                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Chevrons              | group headings 200ms `ease-move`; detail sections 100ms `ease-out`; sidebar 150ms; Schedule time 100ms, a 180° flip; the editor 100ms                                          |
| Card hover            | `NoteCard`, `ProjectCard`: the edge only; `BoardCard`: fill and edge; `TaskNoteCard`: fill only                                                                                |
| Press                 | `Button` shrinks, except when it opens a popup; `Badge` shrinks even then (so a pill shrinks as its popover grows); sidebar actions, the calendar's nav, editor toolbars: none |
| Menu open on a card   | every row and card keeps its highlight while its menu is open, except `NoteCard`                                                                                               |
| Hover on small parts  | a row's status and priority buttons, section triggers, a heading's chevron, the sidebar's "+" snap, inside rows that fade                                                      |
| A row's hover actions | `ListRow`'s appear by `display`, while the checkbox beside them fades                                                                                                          |
| Items in one popover  | the date picker's quick picks highlight at once; the days below them fade                                                                                                      |
| Disabled              | 45% everywhere; 50% on the calendar's nav buttons                                                                                                                              |
| A folded board column | a pointer cursor and no hover fill                                                                                                                                             |

None is large. Together they are what "consistent" means at this level. Most are one line each.

### 17. Feedback after actions (medium; read)

- **Creating:** a task toasts with Open; an event toasts, with Open only from some openers; a
  project and a note navigate with no toast; a subtask added inline says nothing, from the dialog
  "Subtask created"; "Create more" toasts once per task. A rule that fits the app: toast only when
  the new item isn't visible where you are.
- **Restoring:** the Trash list toasts "Restored · Open"; Restore on a trashed item's page or
  sheet is silent.
- **After trashing from a detail page:** a task and a note go back to where you came from; a
  project always goes to the Projects list (`ProjectPage.tsx:86`).
- **Duplicate** navigates to the copy at once, with no toast or undo.
- **Optimistic or not:** a task's star, status and dates change at once; a project's and a note's
  wait for the round trip. Small on local IPC, but the same star in the title bar should behave
  the same.
- **Bulk edits:** tasks are all-or-nothing; notes stop at the first failure and count; projects
  partly succeed with a generic error.
- **Words:** "Couldn't add" and "Couldn't create"; "Try again" and "Retry"; a title quoted in one
  toast and bare in the others; "Delete" on a trash row and "Delete forever" everywhere else;
  "Favorite" in row menus and "Add to favorites" in sheets.

### 18. Parity between views and entities (medium; read)

- **Cards lose the keyboard.** Notes' and Projects' card views have no key scope, no selection and
  no bar; the task board has all three. Switching Display to Cards silently removes j/k, x and ⌘A.
- **Selection bars** put the same actions in different places: Favorite and Move to trash are in
  "…" for tasks, split for projects, both on the bar for notes.
- **Menus differ by surface** for the same item: a task's row menu lacks Duplicate, Copy as
  Markdown, Schedule time and Convert, which its page has; a note's row menu lacks Duplicate; a
  project's lacks Copy as Markdown and colour. Calendar events and the sidebar's Favorites and
  Recents have no context menu.
- **Grouped lists:** tasks' and notes' groups fold, projects' don't; projects show nothing while
  loading more.

### 19. Keys (medium; read)

**Fixed in part** (see the top): Back and Forward, New project, and Home's list. The last two
bullets below are open.

- **No Back or Forward shortcut**, in an app where every sheet opened and closed is a history
  entry. Add ⌘[ and ⌘] (Alt+← and → elsewhere) and show them in the buttons' tooltips.
- **New project is registered and unbound** (`keyboard/default-keymap.ts:72`), so its empty
  state's key hint is blank; New event works on the calendar only; the New menu shows keys for two
  of its items.
- **Home's task list isn't ambient** (`features/home/components/HomeTaskList.tsx:68`): ↓ and j do
  nothing on arrival, unlike every other list.
- **Detail pages:** tasks and notes have ⌘D and ⌘⌫; projects have neither; an event's sheet has no
  delete key; Trash has no key for Restore.
- **Hints are patchy:** not on the sidebar's items, the sheet's Close and Open as page, or the
  page's star; and a few are hard-coded strings (`keys="C"`, `keys="⌘↵"`) that a remapped keymap
  will get wrong.

### 20. Error states that don't follow the pages' rule (medium; read)

**Fixed, but for Home and Search** (see the top).

- A sheet's failed read is one muted line with no Retry (`sheets/TaskSheet.tsx:84-89`,
  `NoteSheet.tsx:79`, `EventSheet.tsx:148`); pages use `LoadError`.
- In grouped views a group that fails disappears: notes drop it
  (`features/notes/components/views/NotesViews.tsx:147`), projects show an error only when all
  four fail. The list is just shorter.
- Home and Search hand-roll theirs from `EmptyState`; Home's Retry has no pending state.

### 21. The spec contradicts itself (low; read)

- `duration-slow`'s usage (tokens.json, README) lists dialogs at 250ms; the proposal's table, the
  README's "Today" paragraph and the code use `duration-medium`, 200ms.
- The README names a `toast-shift` token that doesn't exist.
- The tokens say chevrons are `duration-normal`; the proposal's fold row says 200ms `ease-move`.
- The proposal's calendar row says the clicked block's "ring fades in"; the code lifts it 1px with
  a shadow and says "no ring" (`EventBlock.module.css:44`), which matches the board. The row
  "Settings: an integration's page and back" (a crossfade) isn't built and conflicts with "pages
  don't transition": strike it.
- Rows that pills-spreading on hover adds (README) and Up next's card in the sidebar have no row
  in the proposal's table.

### 22. Small things (low)

- **Delays are scattered literals:** tooltip 400, hover card 400 and 200 (declared twice), sidebar
  peek 200 and 300, scrollbar 300, toasts 5000 and 8000, the editor's 80 and 250. They agree today;
  a `delays` group in tokens.json would keep them so.
- **Distances and scales outside the tokens:** the selection bar's 12px, the calendar's 12px, Up
  next's 6px, the board's 2% and 1.5°, the shell's 99%.
- **Overlay motion is copied,** not shared, across Popover, Tooltip, DropdownMenu and
  EntityHoverCard, and Dialog's into Command. Identical today; `composes` would keep it so.
  `Popover` lacks the `[data-instant]` rule the other two have.
- **Reduced motion:** the board's drop reads the media query itself and ignores
  `data-motion='reduce'` (`TasksBoard.tsx:391`); `data-motion` doesn't reach Motion at all in the
  app, which matters the day an in-app setting is added; `Logomark`'s pulse has no `data-motion`
  rule.
- `Select`'s chevron declares a rotation that nothing triggers (`Select.module.css:30`).
- Tooltips sit 6px from their trigger, every other overlay 4px.
- Hover never names a curve (the browser's `ease`), except four components that say `ease-out`.

## The proposal's rows, as built

| Row                                             | Status                                                                        |
| ----------------------------------------------- | ----------------------------------------------------------------------------- |
| Hover; press; views' thumb; segmented, switch   | built                                                                         |
| Focus ring instant                              | differs (10)                                                                  |
| Checkbox strip on a row                         | built (measured)                                                              |
| Menus, pickers, popovers, tooltips, hover cards | built (measured)                                                              |
| The calendar's cards                            | built (measured); lift in place of ring (21)                                  |
| "To schedule" while dragging                    | built                                                                         |
| Tooltip delay                                   | built in the shell (measured); not outside it (11)                            |
| Dialogs, the command palette                    | built (measured); create dialogs' exit differs (9)                            |
| A docked sheet                                  | built (measured)                                                              |
| A sheet showing another item                    | missing (8)                                                                   |
| The selection bar                               | built                                                                         |
| Toasts                                          | built (measured)                                                              |
| A group folding, subtasks showing               | sections, the editor, the sidebar: built; lists: missing (2)                  |
| Completing a task                               | in place: built (measured); the beat and the row closing: decided against (1) |
| A new row; a row leaving                        | decided against (1)                                                           |
| Board: pick up, drop, column fold               | built                                                                         |
| The sidebar collapsing                          | built (measured)                                                              |
| The calendar stepping                           | built; can't be interrupted (13)                                              |
| The calendar changing view                      | differs (13)                                                                  |
| Settings: an integration's page and back        | missing; strike it (21)                                                       |
| A project's tabs                                | likely not sliding (12)                                                       |

## Suggested order

1. **Quick, safe fixes** (an hour or two each, no decisions): 9, 11, 12, 15, the sheet's and
   drawer's exits in 8, `Badge`'s press on popup triggers, `NoteCard`'s open-menu highlight, the
   chevrons, the format toolbar's delay, and the spec's contradictions (21).
2. **The motion that's missing:** `DetailSection`'s fold (2), then rows leaving and arriving with
   the completion beat (1, 14), then the editor's overlays (3) and the sheet's crossfade (8).
3. **Trust:** drafts in create dialogs (6), undo for projects and notes with a spoken ⌘Z (5),
   trash without the double step (4).
4. **Decisions, then parity:** how a task opens from a list (7); the toast rule (17); focus rings
   (10); cards' keyboard and selection, menus and bars (18); keys (19); error states (20).
5. **Housekeeping** (22), as the files are touched.

Each component change lands with its story and guide, as the design system's rules say.
