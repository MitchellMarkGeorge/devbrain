# Quiet: Schedule time

The dialog that gives a task time on the calendar (`ScheduleTimeDialog`,
`features/calendar/components/scheduling/`), redesigned for the "Quiet" pages around it. A
proposal: **no app code changes here.** Stories under **Proposals/Quiet/Schedule time**, built from
the real components (`Dialog`, `CalendarView`, `EntityPill`, `Button`, `Popover`, `CalendarCard`,
the sheet's parts); only the dialog's layout is drawn in the story.

| Today (captured from the app, 1440 × 900) | Proposed, dark                         | Proposed, light                                     |
| ----------------------------------------- | -------------------------------------- | --------------------------------------------------- |
| ![Today](schedule-time-before.png)        | ![Proposed](schedule-time-several.png) | ![Proposed, light](schedule-time-several-light.png) |

| Today at 960 × 640 (captured)                           | Proposed at 960 × 640               | Proposed at 960 × 640, light                     |
| ------------------------------------------------------- | ----------------------------------- | ------------------------------------------------ |
| ![Today, 960 × 640](schedule-time-before-960-light.png) | ![960 × 640](schedule-time-960.png) | ![960 × 640, light](schedule-time-960-light.png) |

"Today" was captured from the built app over the showcase workspace, driven as
`e2e/screenshots/website.screens.ts` drives it (the task "Ship proration for mid-cycle plan
changes", opened from its Scheduled pill), at 1x. The proposal's captures are its stories, at 1x.

> **Superseded in the code (Dec 18, 2026).** The dialog as built from this proposal still looked
> off: a framed panel inside the dialog's own frame, five boxes of two kinds stacked in a wide
> column, the month larger than anything naming the dialog, and Done alone in an empty corner. It
> keeps this proposal's parts and behaviour, redrawn: one surface with no inner frame (the column on
> the `canvas`, the week on the `panel`, flush, a hairline between); "Schedule time" as the title on
> the week's header's line, the task under it; times and free hours as the sidebar's one-line rows
> (day at the start, hours at the end, × or + in one slot), the chosen one marked as the sidebar's
> current page; and the grid's hint beside Done at the column's foot. The code and the
> `Screens/Calendar/Planning` story are what it is now; the captures below are the proposal's.

## What's wrong with it today

- **You can't tell your time from anyone else's.** The task's own blocks are "selected" (lifted),
  but so is every other task's time drawn on the control surface, at the same weight. In the
  capture, "Ship proration…" on Tuesday and Friday is the task's; "Design API key scopes" and "Rate
  limit by key" aren't. Nothing says which.
- **Time in another week is invisible.** The footer counts "2 scheduled", but only the week shown
  draws them; a third next week can only be found by stepping.
- **"2 scheduled" counts blocks, not time,** and the day it's due isn't on the grid (the dialog
  leaves every due date off).
- **No keyboard path.** Adding time is a click or a drag on FullCalendar's grid. The only thing a
  keyboard can do is step weeks and press Done.
- **At 960 × 640 the grid shows 8 AM to 3 PM.** The header (two lines and the controls) and the
  footer (hint, count, Done) take 140px of a 608px dialog.
- **Its header isn't the calendar's.** "December 2026" as plain text, then Today, then ‹ ›; the
  calendar page has the month as a button (its popover is the month), then ‹ Today ›.
- **Two steps from the task page.** With any time scheduled, the Scheduled pill opens the list of
  times, whose "Schedule time…" opens the dialog
  ([capture](schedule-time-before-pill.png)). With none, the pill opens the dialog at once.

What it does well, and keeps: the week's events and every task's time are there to plan around; a
click adds an hour and a drag adds what's dragged; each change saves as it's made; × on a time
unschedules it.

## Alternatives considered

| Option                                                                                                          | For                                                            | Against                                                                                                                                                                | Verdict                                                        |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| **A large popover** anchored to the Scheduled pill                                                              | Stays beside the task; nothing covers the page                 | A week doesn't fit beside a 272px rail, least of all at 960 × 640; two of the three openers (the "…" menu, the calendar card) have nothing on the page to hang it from | No                                                             |
| **Schedule on the calendar itself** (the card's Schedule)                                                       | On the calendar the week is already there; no second grid      | A mode on the calendar page (a bar saying whose time a click adds) that only one opener can use; from a task page it means leaving the page. Two ways to do one thing  | Not now; a later step for the calendar (question 3)            |
| **A day or 3-day grid** with a week switch                                                                      | Wide columns in a small window                                 | Planning a week is the point: "is Thursday freer than Tuesday?" A 3-day grid hides that. `CalendarView` has no 3-day view (a new FullCalendar view and adapter change) | No; the work week at 960 × 640 instead                         |
| **Quick picks first** ("Today 2–3 PM", "Tomorrow morning", "Pick a time…"), the grid behind "Pick on the week…" | Fast for the common case; works from the keyboard              | On its own it hides the events you plan around, and "morning" guesses wrong in a busy week                                                                             | **Yes, folded in:** beside the week, and in the pill's popover |
| **Keep the dialog, redesigned** (chosen)                                                                        | One place, from every opener; the week is the planning surface | Still covers the page (it always did; every change is saved, so closing loses nothing)                                                                                 | **Yes**                                                        |

## The proposal

| Nothing scheduled yet                         | Nothing scheduled yet, light                               | A busy week                            |
| --------------------------------------------- | ---------------------------------------------------------- | -------------------------------------- |
| ![Nothing scheduled](schedule-time-empty.png) | ![Nothing scheduled, light](schedule-time-empty-light.png) | ![A busy week](schedule-time-busy.png) |

- **Still a dialog, as large as the window allows:** the window less 16px all round, at most
  1200 × 800, in the middle (as today). One for every opener, on the week of the task's next time
  (else today's; from the calendar, the week the calendar shows).
- **The app's own frame, small** (revised after the first review): the task's column sits on the
  `canvas`, as the app's sidebar does, and the week on a `panel` inset 8px and lifted
  (`shadow-panel`, `radius-xl`), as the app's page is. The first draft put both on the dialog's
  fill, so in light the column ran straight into the white grid. Now the two read apart in both
  themes, with no line or band between them.
  - **The task's column** (308px: a picker's width and 48px, so a time fits on one line): a muted
    "Schedule time", then the task as the title (its status and title, 15px semibold,
    `DialogTitle`) and a quiet line under it: a synced task's key and when it's due.
    Then two sections, each under a hairline and a small label (**Scheduled**, its total at the
    label's end; **Add time**), and **Done** at the foot.
  - **Each time is a card** (revised three times: two-line rows of different shapes, then the
    sidebar's chip with a glyph on every row, then plain rows): drawn as its block is on the week
    (`control-fill` over the panel, `control-edge`, `shadow-control`), with the day
    ("Tomorrow", "Wed 24", "Tue 30") and the hours under it in the secondary grey, and × at its
    end on hover or focus. **A free hour is the same card, dashed and empty,** with "+" at its
    end, as it is drawn on the week. "Pick a time…" is a plain row under them, with ⌄.
  - **The week**, under the calendar page's own header in its order: the month as a button ⌄ (its
    popover is the month, the week on a band), then ‹ Today ›, then "Click or drag to add time"
    in the secondary grey. The dialog's × at the top right.
- **What's the task's own is told apart:**
  - its times are lifted, as the calendar draws a selected item (`shadow-lift`, `selectedEventId`),
    each with its × on hover or focus;
  - **other tasks' time is drawn as the calendar draws it:** flat, where this task's is lifted
    (it was dimmed to 50% at first; the user found the dimming odd, so it went);
  - **the day it's due is in the all-day row,** as its pill, so you plan before it (today's dialog
    leaves every due date off).
- **Scheduled** lists every time the task has, in any week, soonest first, each a card. Pointed
  at, the card takes its block's hover; chosen, it shows its week and is lifted (`shadow-lift`),
  as the selected block is. Its × unschedules it. A past time is dimmed. The label's end totals
  the time ("5h", "3h 30m"), not the blocks. With none: "Nothing yet".
- **Add time** offers, from the week's free time (9 AM to 6 PM, clear of events and every task's
  time, on the quarter hour):
  - **the next free hour today** ("Today 11:00 AM – 12:00 PM"), which takes ↵;
  - **the first free hour tomorrow;**
  - **Pick a time…**, which opens the day, the start and the end as pills (the same date and time
    pickers as elsewhere) and Add.
  - **The two free hours are on the week too,** as dashed "Add time" items where they fall
    (`CalendarView`'s `suggested` hint): a click there takes one, and the dashed card in the
    column and the dashed slot on the week read as the same thing.
  - A busy week is where this pays: the free hour is found for you.
- **Click or drag on the week** adds time, as today: a click an hour, a drag what's dragged. The
  new time is lifted with the others and listed.
- **Only the task's own times move** (decided by the user): each is dragged to another hour or day,
  or resized from its end, as on the calendar, and saved as it's let go. The week's events and
  other tasks' time are there to plan around and stay where they are: they don't move or resize,
  and a click on one does nothing.
- **Done** is the one primary. Every change is saved as it's made, so ×, Esc and Done all just
  close.

| Several times, one next week          | That week's time, shown                         | Pick a time…, light                          |
| ------------------------------------- | ----------------------------------------------- | -------------------------------------------- |
| ![Several](schedule-time-several.png) | ![Another week](schedule-time-another-week.png) | ![Pick a time](schedule-time-pick-light.png) |

| Adding by drag (Thursday, mid-drag) | Adding by click (Wednesday 3 PM)    | Unscheduling: a row's ×, the grid's ×         |
| ----------------------------------- | ----------------------------------- | --------------------------------------------- |
| ![Dragging](schedule-time-drag.png) | ![Clicked](schedule-time-click.png) | ![Unscheduling](schedule-time-unschedule.png) |

### A synced (Linear) task

Its key (Linear's mark) beside "Due …". Its time is DevBrain's own and nothing is sent to Linear,
so it's scheduled exactly as a local task is (as today).

| A synced task, light                             | A synced task, dark                 |
| ------------------------------------------------ | ----------------------------------- |
| ![Synced, light](schedule-time-synced-light.png) | ![Synced](schedule-time-synced.png) |

### Where it opens from

- **The Scheduled pill** (the task page's rail, a sheet, a row): with time, its popover lists the
  times as today, then **the same two suggestions** (so the next free hour is one click, or ↵,
  from the page), then **Pick on the week…** (today's "Schedule time…") and Show on calendar. With
  none, the pill says "Schedule time" and opens the same popover (proposed; today it opens the
  dialog at once: question 1).
- **The task's "…" menu, Schedule time…:** the dialog at once, on the next time's week.
- **The calendar card's Schedule:** the card closes and the dialog opens on the week the calendar
  shows.

Focus returns to the opener when it closes (`useModals`' `finalFocus`); from the card, which has
closed, it stays where it was.

| The pill's popover, proposed             | Its "Pick on the week…"                                 | From a sheet (a synced task), light                   |
| ---------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------- |
| ![The pill](schedule-time-from-pill.png) | ![From the task page](schedule-time-from-task-page.png) | ![From the sheet](schedule-time-from-sheet-light.png) |

| The calendar card                        | Its Schedule                                      |
| ---------------------------------------- | ------------------------------------------------- |
| ![The card](schedule-time-from-card.png) | ![The dialog](schedule-time-from-card-dialog.png) |

### 960 × 640

The dialog is 928 × 608. Its header and footer are gone into the side column, so the grid has all
but its 52px header: 8 AM to 5 PM shows. **Under 1,000px the week shows Monday to Friday** (as
the calendar's Hide weekends does), so each day keeps about 120px; seven would leave 85px and cut
every title. A weekend time stays in the list, and its row shows its week whole (question 4).

### The keyboard

You can schedule without the mouse:

- Opened from the keyboard (↵ on the pill, the menu item or Schedule), focus starts on **the next
  free hour**, so ↵ again schedules it ([capture](schedule-time-keyboard.png)). Opened with a
  pointer, the dialog itself takes focus (`initialFocus` as a function of how it opened).
- **Tab** goes on through: the other suggestion, Pick a time… (its day, start, end and Add), each
  time's row and its ×, the month, ‹ Today ›, the times on the grid, Done and ×.
- **On a focused time** (its row or its block): ⌫ unschedules it, as its × does.
- **T** today's week, **← →** the week before and after: the calendar's own keys, in the dialog's
  key scope. Esc closes.

![Keyboard focus](schedule-time-keyboard.png)

## What it reuses, and what Part B adds

Nothing new in tokens or icons: `picker-width` and `space-12` for the column, `canvas`, `panel`,
`shadow-panel` and `radius-xl` for the frame, `border` for the sections' hairlines, `control-fill`,
`control-edge` and `shadow-control` for a time's card (a task's block's own), `border-strong` for a
free hour's dashes, `shadow-lift` and `item-hover` as the calendar and lists use them, and the icons `Scheduled`, `Time`, `Calendar`, `ChevronDown`,
`ChevronLeft`, `ChevronRight`, `Close`, `Add` from `ui/icons.ts`.

Part B, as stacked PRs once this is approved:

1. **The dialog:** the two columns, the calendar's header, Scheduled (reusing `ScheduledPill`'s
   rows' data, `timeBlocks.listForTask`), the all-day due pill, other tasks' time dimmed (a
   `muted` hint on `CalendarViewEventProps`, drawn as `declined` is, so an event's meaning isn't
   borrowed), the work week under 1,000px; Done stays the primary. Its guide and stories; the
   `Planning` screen story built from the real component.
2. **Adding without the grid:** the free-time finder (a pure function in `features/calendar/lib`,
   over the week's events and every task's time, tested), the two suggestions, Pick a time…, ⌫
   on a focused time, focus by how it opened; the suggestions in the pill's popover.
3. **Tests and docs:** routing tests for opening it from each entry point, scheduling and
   unscheduling; the keyboard paths; the `calendar-scheduling` e2e flows; the user docs where
   they describe scheduling time. `docs/calendar/fullcalendar-adapter.md` if the grid's use
   changes (the `muted` hint).

Other open work it touches: the OKLCH tokens (#466) change no token it names; "load what you draw"
(#460–#463) changes the calendar's task reads (`tasks.listDueBetween`), which the due pill would
read through, so Part B waits for it or reads `tasks.get` alone.

## Decided (the user, on the proposal)

Approved, with the proposed answers but for the first:

1. **The empty pill opens the dialog at once,** as today. With time scheduled, its popover lists the
   times, the two suggestions and "Pick on the week…", as proposed.
2. Two suggestions, from 9 AM to 6 PM, an hour long.
3. No scheduling mode on the calendar for now.
4. Monday to Friday under 1,000px.
5. Other tasks' time dimmed.

Also decided: only the task's own times move on the grid.

The user then found the column's chips "a bit gimmicky" (each time drawn as the sidebar's current
page, a glyph on every row). The column was redrawn after looking at how other tools lay out the
panel beside a schedule:

- Cal.com's and Zoom's booking pages: the panel is a plain summary of what is being scheduled (a
  small line, the title, quiet facts under it), with hairlines between its parts and no chrome
  borrowed from elsewhere.
- Motion's agenda and Discord's "Events in series": scheduled items are plain rows of text (the
  day, the time), with a row's action at its end.
- Fresha's and Time2book's side panels: sections under a small label and a hairline, a total at
  the section's end.

So the chips, the per-row glyphs and the sidebar's label style went. The rows are text on one
grid, the sections sit under hairlines, the total is at the Scheduled label's end, and each row's
action (×, +) is at its end. "Free time" became "Add time", as "Pick a time…" is under it too.

Two more rounds followed. First the user asked what pushing it further would do, and chose **no
column**: the task in a bar over a full-width week, the times in a popover from a total, and the
next free hours drawn on the week as dashed items. That was built, then looked at in the app, and
the user asked for **the column back, with cards for the scheduled times**. So the column stands,
and from the no-column build it keeps two things: the dashed "Add time" items on the week, and
`CalendarView`'s `suggested` hint that draws them. Decision 5 was reversed in the same round:
other tasks' time is no longer dimmed (the `muted` hint is gone); the task's own times are told
apart by being lifted, and by their ×.

## Questions for the user

1. **The empty pill:** should "Schedule time" (no time yet) open the popover with the suggestions
   (one click for the next free hour, one more for the week), or the dialog at once, as today?
2. **The suggestions:** are two right (the next free hour today, the first tomorrow)? Their
   window (9 AM to 6 PM) and length (an hour) could come from settings later; for now, fixed.
3. **Schedule on the calendar itself:** from the calendar card, a later step could put the
   calendar into scheduling (a bar: "Click or drag to add time for …", Done) instead of a second
   grid in a dialog. Worth doing after this, or not at all?
4. **The work week at 960 × 640:** Monday to Friday under 1,000px, or keep seven narrow days?
5. **Other tasks' time dimmed:** right, or should it be left as the calendar draws it?
