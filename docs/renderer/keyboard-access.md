# Keyboard access

Every part of DevBrain should work properly from the keyboard alone. This note records what each
part of the app offers today (audited 5 December 2026, after the list and board keys, range
selection and the context-aware shortcuts dialog), what still needs the mouse, and the order to fix
it in. The keyboard layer itself is described in `src/renderer/keyboard/README.md`.

The audit was done by reading the keymap, the components and their tests, not by trying every page
in the built app, so items marked _verify_ need a check there.

## Summary

DevBrain is mostly usable from the keyboard, but about a dozen everyday actions still need the
mouse, mostly on a row: its priority, its due date and its menu.

- **Strong:** going to pages (`g` keys), search (⌘K, `/`), creating tasks and notes (`c`, `n`),
  dialogs (⌘↵, Esc), the editor, lists and the board (moving, opening, status, selecting, trash),
  the calendar's range and view.
- **Weak:** a row's own controls (priority, due date, pills, menu), Back and Forward, moving between
  the sidebar, the page and a sheet, toolbars, card views, Home's rows, and moving or creating
  events without dragging.
- **Missing outright:** a key for New project, and a keyboard way to drag a task onto the calendar.

## How to read it

Each action gets one of three levels, from best to worst:

| Level     | Means                                                                                                       |
| --------- | ----------------------------------------------------------------------------------------------------------- |
| **Key**   | A shortcut does it, from wherever focus is on that page (or once focus is in the region, where noted).      |
| **Tab**   | No shortcut, but Tab and Enter (or the arrow keys inside a menu) get there. Usable, but slow if done often. |
| **Mouse** | No keyboard path at all: a control Tab skips, a drag, a hover or a right-click.                             |

A control drawn with `tabIndex={-1}` counts as Mouse unless a key covers it. Rows in lists skip
their inner controls on purpose, so a list is one Tab stop, which is why so many row actions land
in Mouse.

## App-wide

Getting around the app works well from the keyboard; moving between its parts and going Back do
not.

| Action                                                     | Keyboard today                                                                                        | Level |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----- |
| Go to a page                                               | `g h`, `g t`, `g p`, `g n`, `g c`, `g i`, `g s`, `g x`; also the View › Go to menu                    | Key   |
| Search                                                     | ⌘K or `/`; Tab and ⇧Tab change the type, ↑ ↓ ↵ pick a result                                          | Key   |
| New task, New note                                         | `c`, `n`                                                                                              | Key   |
| New project                                                | Only the title bar's + menu                                                                           | Tab   |
| Show or hide the sidebar                                   | ⌘\                                                                                                    | Key   |
| Undo the last move to trash or drag                        | ⌘Z                                                                                                    | Key   |
| Keyboard shortcuts                                         | `?`, or Help in the sidebar                                                                           | Key   |
| Settings, open a workspace folder, sync                    | ⌘, ⌘O ⌘⇧S (app menu)                                                                                  | Key   |
| Back and Forward                                           | Only the title bar's arrows                                                                           | Tab   |
| Switch workspace                                           | Only the workspace menu at the top of the sidebar                                                     | Tab   |
| Open a Recent or a Favorite                                | Tab through the sidebar's links                                                                       | Tab   |
| Move focus between the sidebar, the page and an open sheet | No key; Tab through everything in between                                                             | Tab   |
| Close a sheet                                              | Esc, or its ×                                                                                         | Key   |
| A row's or card's right-click menu                         | Right-click. Shift+F10 or the menu key may open it, as Chromium sends them as a right-click; _verify_ | Mouse |
| Dialogs (New task, New event, confirms)                    | Tab through fields, ⌘↵ to create, Esc to close                                                        | Key   |
| A title being edited                                       | ↵ saves, Esc puts it back                                                                             | Key   |
| An event's changes in its sheet                            | ⌘↵ saves them (↵ in a one-line field too), Esc puts the field back, then asks before closing          | Key   |

The app menu also offers its items from the keyboard on Windows and Linux (Alt), and through the
menu bar's own keys on macOS.

## Page by page

The lists and the board are the strongest parts; Home, card views and a row's own controls are the
weakest.

### Tasks, Projects, Notes and Trash lists

These keys work as soon as the page opens, without a click into the list.

| Action                                                         | Keyboard today                                                                        | Level |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ----- |
| Move between rows                                              | ↓ ↑ `j` `k`, Home End                                                                 | Key   |
| Open                                                           | ↵ or `o`                                                                              | Key   |
| Select one, a range, all; clear                                | `x`, ⇧↓ ⇧↑ ⇧J ⇧K, ⌘A (_verify_ in the built app, as the Edit menu also binds it), Esc | Key   |
| Status                                                         | `s` for the menu, 1 2 3                                                               | Key   |
| Favorite, move to trash                                        | `f`, ⌘⌫                                                                               | Key   |
| Show or hide subtasks                                          | → ←                                                                                   | Key   |
| Act on a selection (status, priority, due date, move, restore) | Tab to the selection bar                                                              | Tab   |
| A row's priority                                               | The priority icon, which Tab skips                                                    | Mouse |
| A row's "Set due date"                                         | A button in the row, which Tab skips                                                  | Mouse |
| A row's pills (project, parent, linked note or event)          | Click; Tab skips them                                                                 | Mouse |
| A row's menu (duplicate, dates, open parent or project)        | Right-click                                                                           | Mouse |
| Filter, Display, Sort, the view switch                         | Tab to the toolbar, then the menu's arrows                                            | Tab   |
| Trash: restore or delete one row                               | Shown on pointing; or select it and use the bar                                       | Tab   |

### Card views (Projects and Notes as cards)

| Action                          | Keyboard today                               | Level |
| ------------------------------- | -------------------------------------------- | ----- |
| Move between cards              | Tab, one card at a time; no arrows           | Tab   |
| Open                            | ↵ on a card                                  | Tab   |
| Status, favorite, trash, select | None of the list keys; right-click menu only | Mouse |

### The board

| Action                         | Keyboard today                            | Level |
| ------------------------------ | ----------------------------------------- | ----- |
| Move between cards and columns | ↓ ↑ `j` `k`, → ←, Home End, from arriving | Key   |
| Open, status, favorite, trash  | ↵ `o`, 1 2 3, `f`, ⌘⌫ on the focused card | Key   |
| Move a card to another column  | Space, ← →, Space; Esc puts it back       | Key   |
| Add a task to a column         | The column's + or Add task                | Tab   |
| Select several cards           | No selection on the board                 | Mouse |

### A task (its page and its sheet)

| Action                                  | Keyboard today                                 | Level |
| --------------------------------------- | ---------------------------------------------- | ----- |
| Edit the title and description          | Tab to them; ↵ or Esc on the title             | Tab   |
| Status, priority, dates, project, links | Each field is a button Tab reaches             | Tab   |
| Duplicate                               | ⌘D (on the page)                               | Key   |
| Subtasks                                | The list keys, once you click or tab into them | Key   |
| The page's … menu, star                 | Tab                                            | Tab   |
| Back to where you came from             | The page's back arrow, or the title bar's      | Tab   |

### A project's page

| Action                              | Keyboard today                   | Level |
| ----------------------------------- | -------------------------------- | ----- |
| Switch tab (Overview, Tasks, Notes) | Tab to the tabs, then ← →        | Tab   |
| The Tasks tab                       | As the Tasks page, keys included | Key   |
| Progress card's rows, latest notes  | Tab                              | Tab   |

### A note

| Action                    | Keyboard today         | Level |
| ------------------------- | ---------------------- | ----- |
| Write                     | The editor (below)     | Key   |
| Title, ↵ into the body    | Tab to the title       | Key   |
| Linked items and mentions | Tab, or `@` to add one | Tab   |
| Duplicate                 | ⌘D                     | Key   |

### Calendar

| Action                                              | Keyboard today                                        | Level |
| --------------------------------------------------- | ----------------------------------------------------- | ----- |
| Today, previous and next, day/week/month, new event | `t`, ← → `k` `j`, `d` `w` `m`, `e`, from arriving     | Key   |
| Open an event                                       | Tab to it, then ↵                                     | Tab   |
| Move between events                                 | Tab, one event at a time in page order; no arrows     | Tab   |
| Move or resize an event                             | Drag; or edit its time in the sheet                   | Tab   |
| Schedule a task by dropping it on a day             | Drag from the side panel; or set its date on the task | Tab   |
| Create an event at a time                           | Drag on the grid; or `e`, then type the time          | Tab   |
| Side panel's month and lists                        | Tab, ↵ or Space opens an item                         | Tab   |
| Move through To schedule, and schedule a task       | ↓ ↑ `j` `k` once open, ↵; ↓ from its search           | Key   |

### Schedule time (the dialog)

| Action                                 | Keyboard today                                                                                                        | Level |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----- |
| Schedule the next free hour            | Opened from the keyboard, focus starts on it: ↵                                                                       | Key   |
| Schedule another free hour, or a time  | Tab to its card (or its dashed slot on the week), ↵; Pick a time…: Tab through the day, start and end pills, then Add | Tab   |
| Show a scheduled time's week           | Tab to its card, ↵                                                                                                    | Tab   |
| Unschedule a time                      | ⌫ on its card; orTab to its ×                                                                                         | Key   |
| Today, the week before and after       | `t`, ← →, anywhere in the dialog                                                                                      | Key   |
| Move or resize the task's time on grid | Drag (only the task's own times move); or unschedule it and pick the time anew                                        | Mouse |

### Home

| Action                                   | Keyboard today                                        | Level |
| ---------------------------------------- | ----------------------------------------------------- | ----- |
| Capture a task, note or event            | Tab to the composer; ↵ adds                           | Tab   |
| Schedule, tasks, projects and notes rows | Tab, one stop per row; ↵ opens; no arrows or row keys | Tab   |
| A task row's status                      | Its status icon, which Tab skips                      | Mouse |

### Settings, Integrations and onboarding

Forms: every control is reachable with Tab, and `g s` and `g i` go there. Nothing in them needs a
shortcut of its own.

## Editor

Writing is fully keyboard-driven; getting out of the editor and following a link are the open
points.

| Action                                                           | Keyboard today                                                                                | Level |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----- |
| Blocks (headings, lists, callouts, tables, collapsible sections) | `/` menu, or the Markdown shortcuts                                                           | Key   |
| Link a task, note or event                                       | `@`, or the `/` menu's DevBrain section                                                       | Key   |
| Bold, italic, underline, strikethrough, code, link               | ⌘B ⌘I ⌘U ⌘⇧X ⌘E ⌘K                                                                            | Key   |
| Tables                                                           | Tab ⇧Tab, ↵, ⌘↵, ⌘⌥← →, ⌥⇧ arrows                                                             | Key   |
| Turn selected text into a task                                   | The format toolbar's button, after selecting with ⇧ arrows                                    | Tab   |
| Open a link in the browser                                       | ⌘-click; no key on the link under the caret (_verify_)                                        | Mouse |
| Leave the editor                                                 | Tab moves on except where the editor takes it (tables, lists); Esc doesn't blur it (_verify_) | Tab   |

The app's shortcuts stay quiet inside the editor (only ⌘\ works there), which is right for typing,
but nothing takes you from the editor back to the page's keys.

## Gaps, in order

Fix a row's own controls first: they are used many times a day and are the only Mouse items in the
lists. The keys below are proposals; where Linear or Gmail has a convention, they follow it, and a
letter already taken in that scope is avoided.

**First: everyday actions that need the mouse**

- [ ] **A row's priority:** `p` opens the priority menu on the focused row or the selection, as `s`
      does for status (Linear's `p`).
- [ ] **A row's due date:** `d` opens the date picker for the focused row or the selection. The
      calendar's `d` is in its own scope, so they don't clash.
- [ ] **A row's or card's menu:** Shift+F10 and the menu key open the focused row's right-click
      menu, the platform convention. Check first whether they already do.
- [ ] **Back and Forward:** ⌘[ and ⌘] on macOS, Alt+← and Alt+→ on Windows and Linux, as in
      browsers and Linear.

**Next: getting around faster**

- [ ] **Move between the sidebar, the page and a sheet:** F6 and ⇧F6 cycle through them, the
      convention in browsers and desktop apps.
- [ ] **Home's rows:** give its sections a list scope, so ↓ ↑ ↵ and the row keys work there too,
      from arriving.
- [ ] **Card views:** arrows between cards, and the list keys on the focused card (open, favorite,
      trash, select), so a card grid works like a list.
- [ ] **New project:** a key of its own, for example ⇧P (`p` is the row's priority).
- [ ] **Filter and Display:** a key each (Linear's `f` is our favorite, so for example ⇧F and ⇧D).
- [ ] **Move a row to a project:** `m` for the project menu on the focused row or the selection
      (Gmail's "move to" is `v`).

**Then: rarer, or with a workable Tab path**

- [ ] **Leave the editor:** Esc moves focus from the editor back to its page, so the page's keys
      work again.
- [ ] **Open a link from the editor:** a key on the link under the caret (for example ⌘↵).
- [ ] **Calendar events:** ↓ ↑ between the day's events, and a way to move the focused event by a
      step without opening it.
- [ ] **Board selection:** `x` and ⇧ arrows on cards, as in the lists.

**Check in the built app**

- [ ] ⌘A reaches the list rather than the Edit menu's Select All.
- [ ] Shift+F10 and the menu key on a focused row.
- [ ] Esc and Tab inside the editor.

## Keeping it that way

A short checklist, run for every feature, stops new Mouse items appearing:

1. Every action the feature adds is Key or Tab; one done often is Key.
2. A region with rows or cards uses the keyboard layer's list or board keys, in an ambient scope if
   it is the page's main content.
3. A control a row hides from Tab has a key, and the shortcuts dialog lists it.
4. A drag has a keyboard path (a key, or a field in the sheet).
5. New keys follow Linear's or Gmail's where one exists, are lowercase as typed, and don't clash in
   their scope.
6. A routing test does the feature's main action without a pointer.

A broader safety net: one routing test per page that tabs through it and checks that every button,
link and field it shows is reached or has a key.
