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
- **One panel, the week at its full width** (revised three times, see "Decided"): no column
  beside the week.
  - **A bar over the week:** the task as the title (its status and title, 15px semibold, on one
    line), then a synced task's key and when it's due in the secondary grey. At the bar's end, its
    total as a ghost button ⌄ ("5h scheduled", or "Nothing scheduled") and **Done**; the dialog's
    × after them. A hairline under the bar.
  - **The week**, under the calendar page's own header in its order: the month as a button ⌄ (its
    popover is the month, the week on a band), then ‹ Today ›; at the header's end, "Click or
    drag to add time" in the secondary grey.
  - **The next free hours are on the week itself:** today's and tomorrow's, each a dashed outline
    with a "+", "Add time" and its hours (`CalendarView`'s `suggested` hint). A click takes one.
  - **The total opens the task's times** (a popover, 304px): two sections under small labels,
    the second under a hairline. Every row is plain text, one line on one grid: the day
    ("Tomorrow", "Wed 24", "Tue 30"), the hours with tabular numbers, then what the row does at
    its end: × on a time (on hover or focus), "+" on a free hour, ⌄ on "Pick a time…".
- **What's the task's own is told apart:**
  - its times are lifted, as the calendar draws a selected item (`shadow-lift`, `selectedEventId`),
    each with its × on hover or focus;
  - **other tasks' time is dimmed** (50%, as a declined event): taken, but not this task's;
  - **the day it's due is in the all-day row,** as its pill, so you plan before it (today's dialog
    leaves every due date off).
- **Scheduled**, in the total's popover, lists every time the task has, in any week, soonest
  first: the day in the strong text colour, medium, then the hours. A free hour is a step quieter
  (regular weight, its hours in the secondary grey), as it isn't the task's yet. Every row has a
  list row's hover (`item-hover`). A time's row shows its week (the popover shuts over it) and
  keeps the hover while that week is shown; its × unschedules it. A past time is dimmed. The
  total is the time ("5h", "3h 30m"), not the blocks. With none: "Nothing scheduled yet".
- **Add time**, under it, offers what the week draws dashed, from the free time (9 AM to 6 PM, clear of events and every task's
  time, on the quarter hour):
  - **the next free hour today** ("Today 11:00 AM – 12:00 PM"), which takes ↵;
  - **the first free hour tomorrow;**
  - **Pick a time…**, which opens the day, the start and the end as pills (the same date and time
    pickers as elsewhere) and Add.
  - A busy week is where this pays: the free hour is found for you.
- **Click or drag on the week** adds time, as today: a click an hour, a drag what's dragged. The
  new time is lifted with the others and added to the total.
- **Only the task's own times move** (decided by the user): each is dragged to another hour or day,
  or resized from its end, as on the calendar, and saved as it's let go. The week's events and
  other tasks' time are there to plan around and stay where they are: they don't move or resize,
  and a click on one does nothing.
- **Done** is the one primary. Every change is saved as it's made, so ×, Esc and Done all just
  close.

| Its times, from the total, light            | That week's time, shown                         | Pick a time…, light                          |
| ------------------------------------------- | ----------------------------------------------- | -------------------------------------------- |
| ![Its times](schedule-time-times-light.png) | ![Another week](schedule-time-another-week.png) | ![Pick a time](schedule-time-pick-light.png) |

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

The dialog is 928 × 608. The bar and the calendar's header take 96px, and with no column the week
has the dialog's whole width: all seven days at about 125px each, where the column left room for
five. So the work week under 1,000px (decided earlier, question 4) is no longer needed; the week
follows the calendar's own Hide weekends setting.

### The keyboard

You can schedule without the mouse:

- Opened from the keyboard (↵ on the pill, the menu item or Schedule), focus starts on **the
  total**: ↵ opens the task's times with the next free hour focused, and ↵ again schedules it
  ([capture](schedule-time-keyboard.png)). Opened with a pointer, the task's heading takes focus,
  so nothing shows a ring (`initialFocus` as a function of how it opened).
- **Tab** goes on through: Done, ×, the month, ‹ Today ›, then the free hours drawn on the week
  (each takes ↵). In the popover: each time's row and its ×, the free hours, Pick a time… (its
  day, start, end and Add).
- **On a time's focused row:** ⌫ unschedules it, as its × does.
- **T** today's week, **← →** the week before and after: the calendar's own keys, in the dialog's
  key scope. Esc closes.

![Keyboard focus](schedule-time-keyboard.png)

## What it reuses, and what Part B adds

Nothing new in tokens or icons: `picker-width` and `space-8` for the popover, `border` for the
bar's and the sections' hairlines, `border-strong` for a free hour's dashed outline, `shadow-lift`
and `item-hover` as the calendar and lists use them, and the icons `Calendar`, `ChevronDown`,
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
grid, the sections sit under hairlines, and each row's action (×, +) is at its end. "Free time"
became "Add time", as "Pick a time…" is under it too.

Asked what pushing it further would do, the user then chose **no column at all**: the task in a
bar over the week, its total opening the list of times, and the next free hours drawn on the week.
What it gives: the week at the dialog's full width (seven days at 960 × 640), one surface, and
nothing borrowed from the app's frame. What it costs: time in another week is behind the total
until it's opened, and the free hours are only on the grid while this week is shown (the popover
has them always). Decision 4 (Monday to Friday under 1,000px) lapsed with the column.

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
