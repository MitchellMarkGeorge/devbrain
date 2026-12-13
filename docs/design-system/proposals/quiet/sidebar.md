# The sidebar, second pass

The first pass restyled the stock sidebar: its grey, the current page's chip, the workspace given
the whole first row. Every page around it was then redesigned, and the sidebar became the one
surface that still only lists links. This pass changes what it says, not only how it looks.

Stories: **Proposals/Quiet/Tasks → Sidebar, second pass** (dark and light), **a meeting about to
start**, **Focus running** and **a quiet day**. Code: `QuietSidebarNext.tsx`.

![Before (left), then the second pass, a meeting about to start, Focus running and a quiet day](sidebar-next-dark.png)

![The same in light: before, the second pass, a meeting about to start](sidebar-next-light.png)

With Hugeicons ([icons](icons.md)): each pair is Lucide, then Hugeicons, dark then light.

![Lucide beside Hugeicons, dark and light](sidebar-next-icons.png)

Its items are capsules, like the views and pills (first pass, then second pass; dark, light):

![The sidebar's items as capsules](sidebar-capsules.png)

## What we looked at

- **Linear's 2026 refresh** made its sidebar quieter rather than richer: smaller icons, muted
  inactive labels, more vertical padding. The page leads; the sidebar recedes.
- **Todoist, ClickUp, Evernote** put a count beside Today and My Tasks, and nothing else. A
  number at a row's end is the convention for "something is waiting here".
- **Notion and Linear** put New beside the workspace: the one action every page shares.
- **Asana, Sana, Notion** use the space above the footer for one card at a time (a trial, an
  invite). Nearly always it's a sales message; DevBrain can use the slot for the next meeting.
- **Recents** is common (Notion, Tines, Evernote), and stays.

## What changes

1. **The pages say something.** A quiet, tabular figure at a row's end: on Focus, how many tasks
   are in focus (the page for what you're working on); on Calendar, the next meeting's time. While
   a Focus session runs, its clock takes the count's place, in the accent with a breathing dot (the
   only figure in colour). A figure that is zero isn't drawn. Tasks carries none: its count would
   only repeat the page's own.
2. **Favorites, then Recents**, as before. A section of tasks in progress was tried and dropped: it
   repeated Focus.
3. **A meeting about to start rises above the footer**, 15 minutes before: its colour, title, "in
   8 min · 9:30" and Join (a default button). It goes when the meeting starts. No other card uses the slot.
4. **New (N) beside the workspace.** It opens the Home composer's menu (Task, Note, Event).
   _Not built (3.11): New stays in the title bar, where it is reachable while the sidebar is
   hidden; the header holds the workspace alone._
5. **Quieter rows.** Capsules, as every control is (the current page's chip and a row pointed at), 30px, a 16px icon in the label's colour (Hugeicons' lighter line already quiets it; smaller and dimmer as well read faint), groups parted by 20px of space
   rather than labels alone. Pointing at a row is a step under the current page's chip in both
   themes (in light the old hover was darker than the chip).
6. **Favorites** keep their place, with their "+" and chevron shown only on hover.

Unchanged: the workspace switcher, the current page's chip, the footer's Trash, Settings and Help,
and the sync line, which shows only when a sync needs attention.

_Changed in 3.11: the footer's row puts Trash, Settings and Help at its start and the sync line
after them. With the actions at the end, the row held an empty stretch before them whenever
nothing needed attention, which is most of the time._

## Open questions

- Should the Focus count become a progress figure ("2 of 5") once tasks in focus are done today?
  (Proposed: no, the count of what is left. Built that way in 3.11.)
- **A Focus session's clock** (`live`): the app has no Focus session to time, so 3.11 shows the
  count only and nothing in the app passes `metaTone="live"`. The component keeps the tone for a
  session feature, which would be a step of its own.
- A collapsed icon rail for narrow windows is a shell change (`WorkspaceShell` hides the sidebar
  outright today) and is left for later.

Building it: the [implementation plan](implementation-plan.md), steps 2.2 (the component) and 3.11
(its figures and card in the app).
