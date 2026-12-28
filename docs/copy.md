# Copy

The words DevBrain shows: titles, buttons, menus, dialogs, empty states, errors, placeholders,
toasts. The voice is CLAUDE.md's ("Website › Voice"): personal, quiet and direct, short sentences,
plain words, no hype, no exclamation marks. Say what it does, then stop. The design system's
"Content" (`docs/design-system/README.md`) covers the user's terms, platform words and dates;
this note holds the rest.

## Characters

- **Quotes are straight (`'` and `"`), never curly.** `scripts/tests/copy.test.mts` fails on a
  curly one anywhere in `src`, `e2e`, `scripts` or the website.
- An item's name inside a sentence goes in double quotes: Delete "Standup"?
- The ellipsis is one character (`…`), never three dots.
- American spelling: color, canceled, favorite, gray, center. (Code and design notes may spell
  otherwise; what the user reads doesn't.)
- No exclamation marks, no emoji, "and" rather than "&".

## Case and punctuation

- Sentence case everywhere. Only the native app menu takes the platform's title case
  ("Open Workspace Folder…", "Go To").
- A title, label, button, menu item, tooltip or placeholder has no full stop. A description or
  any other whole sentence ends with one.
- A button or menu item that asks for more before it acts (a form, a picker, a file dialog) ends
  in "…": "Export…", "Pick a date…". One that acts at once, or only confirms, doesn't:
  "Move to trash", "Delete event".
- **A button never shows its shortcut.** No `Kbd`, "↵" or "⌘K" inside a button, whatever its
  kind (dialog actions, toolbars, the selection bar, toasts). The key still works and is the
  button's `aria-keyshortcuts`; menus, tooltips, the ⌘K search and the shortcuts list show keys.
- A placeholder that invites ends in "…" ("Search…", "Add a description…"); one that names its
  field doesn't ("Task title", "Untitled").

## One name per thing

| Say                                                 | Not                                                  |
| --------------------------------------------------- | ---------------------------------------------------- |
| Favorite / Unfavorite; Favorites                    | Star, Add to favorites, Pin                          |
| Move to trash; Trash (the place); Restore           | Delete, Remove or Archive, for something recoverable |
| Delete forever (from Trash only)                    | Delete permanently, Remove for good                  |
| Delete (an event, a calendar's time: gone)          | Remove                                               |
| Event; an occurrence (one of a repeating event)     | Meeting ("Meeting link", the call's URL, excepted)   |
| Workspace; its folder                               | Folder, for the workspace itself                     |
| Settings                                            | Preferences, Options                                 |
| Search                                              | Find (the native Edit menu's "Find…" excepted)       |
| Connect / Disconnect (an account)                   | Link, Log in                                         |
| Link to / Change link (an item to another)          | Attach, Connect                                      |
| Detach / Reattach (a synced task)                   | Unlink, Unsync                                       |
| Sync                                                | Refresh, Update                                      |
| Retry                                               | Try again, as a button                               |
| Cancel (leaves a dialog), Close (nothing to cancel) | Dismiss, Never mind                                  |

A button is named in the words of what opened it: the "Move to trash" item opens a dialog whose
action is "Move to trash". One label per action in every menu and bar (the design system's
"One label per action").

## Dialogs

`Dialog.md`'s checklist. The title is a question, naming the one item in double quotes when there
is one. The body says what happens, in the present tense. "This can't be undone." only when true.
Cancel, then one action.

## Errors

- A write that failed: **"Couldn't <verb> the <thing>"** ("Couldn't create the task"), without
  the item's name. Why, and what to do, follow as the description.
- A read that failed: **"<Things> couldn't be loaded"** ("Tasks couldn't be loaded", "This note
  couldn't be loaded"), with Retry (`LoadError`).
- Nothing known: "Something went wrong. Try again.", as the description.
- Why a call failed is `errorCause`'s sentence for the error's code (`CAUSES` in
  `shared/lib/mutation-errors.ts`, one line per code main can answer with). Core's own message
  is shown only for the codes marked there as written for the user (a file that can't be
  imported, a task that can't be reattached, an account already connected); any other is for the
  log, and the user reads "Something went wrong. Try again." A new code gets its words there.
- Never "Failed to", "Unable to", "Error:", an error code, or blame. Say what the user can do.

## Empty states

`EmptyState.md`. The title says what isn't here: "No <things> yet", "No <things> match these
filters". One line says how they get here or what to try. One action.

A picker or menu that finds nothing says "No <things> match" ("No projects match"), or
"Nothing matches" when it lists several kinds. The ⌘K search says "No results".

## Counts and dates

- A count agrees with its noun ("1 task", "3 tasks"); never "task(s)".
- Dates, times and shortcuts go through `useFormat()` and `useCommandShortcut`, never written by
  hand.

## Toasts

`docs/design-system/components/Toast.md`, "When to toast": toast only what the user can't see,
with the title saying what happened and the description saying which.
