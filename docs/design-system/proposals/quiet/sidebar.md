# The sidebar, second pass

The first pass restyled the stock sidebar: its grey, the current page's chip, the workspace given
the whole first row. Every page around it was then redesigned, and the sidebar became the one
surface that still only lists links. This pass changes what it says, not only how it looks.

Stories: **Proposals/Quiet/Tasks → Sidebar, second pass** (dark and light), **a meeting about to
start**, **Focus running** and **a quiet day**. Code: `QuietSidebarNext.tsx`.

![Before (left), then the second pass, a meeting about to start, Focus running and a quiet day](sidebar-next-dark.png)

![The same in light: before, the second pass, a meeting about to start](sidebar-next-light.png)

## What we looked at

- **Linear's 2026 refresh** made its sidebar quieter rather than richer: smaller icons, muted
  inactive labels, more vertical padding. The page leads; the sidebar recedes.
- **Todoist, ClickUp, Evernote** put a count beside Today and My Tasks, and nothing else. A
  number at a row's end is the convention for "something is waiting here".
- **Notion and Linear** put New beside the workspace: the one action every page shares.
- **Asana, Sana, Notion** use the space above the footer for one card at a time (a trial, an
  invite). Nearly always it's a sales message; DevBrain can use the slot for the next meeting.
- **Recents** is common (Notion, Tines, Evernote), but in DevBrain it repeats the command palette,
  which already opens on recent items. What you come back to is the work in progress.

## What changes

1. **The pages say something.** A quiet, tabular figure at a row's end: tasks due today on Tasks,
   the next meeting's time on Calendar, a running Focus session's clock on Focus (the only one in
   colour, the accent, with a breathing dot). A figure that is zero isn't drawn.
2. **Working on replaces Recents.** The tasks in progress, in their status colour, so the sidebar
   answers "what was I doing?", the question DevBrain is for. With none, one line says what it
   will hold. Recents stay in ⌘K.
3. **A meeting about to start rises above the footer**, 15 minutes before: its colour, title, "in
   8 min · 9:30" and Join. It goes when the meeting starts. No other card uses the slot.
4. **New (N) beside the workspace.** It opens the Home composer's menu (Task, Note, Event).
5. **Quieter rows.** 30px, a 15px icon a step dimmer than the label, groups parted by 20px of space
   rather than labels alone. Pointing at a row is a step under the current page's chip in both
   themes (in light the old hover was darker than the chip).
6. **Favorites** keep their place, with their "+" and chevron shown only on hover.

Unchanged: the workspace switcher, the current page's chip, the footer's Trash, Settings and Help,
and the sync line, which shows only when a sync needs attention.

## Open questions

- Is the Tasks figure today's tasks, or today's and overdue? (Proposed: both, as Home counts them.)
- Should Working on hold projects in progress as well as tasks? (Proposed: tasks only; projects
  belong in Favorites.)
- A collapsed icon rail for narrow windows is a shell change (`WorkspaceShell` hides the sidebar
  outright today) and is left for later.
