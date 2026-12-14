# CalendarCard

The card an event or a task on the calendar opens beside itself when clicked: most clicks are a
look, so a card is enough, and nothing docks or moves. The page puts it in a `Popover` anchored to
the block (`side="right"`, 8px off), which gives it the overlay's glass and its movement; the block
is drawn `selected` meanwhile (an event ringed in its colour, a task in the accent).

- **320px**, 8px padding (12px at the start), its parts 8px apart.
- **The head:** the `glyph` (an event's 16px `ColourBar`, a task's 14px `StatusIcon`), the title
  (14px semibold `foreground-strong`, one line), then the trash (`onDelete`, named by
  `deleteLabel`) as a 24px `destructive-ghost` icon button, and × (`onClose`) as a 24px ghost icon
  button. The trash deletes an event ("Delete event", asked first, as the sheet's) or unschedules
  the time of a task that was clicked ("Unschedule"); it's left out where there's nothing to remove
  (a synced event, a task on its due day). The sheet opens from "Open ↵" in the foot alone.
- **`when`,** 4px under the title, 12px `muted-foreground`: for an event, when, how soon and
  whether it repeats ("Today, 10:30 – 11:00 AM · **In 1h 44m** · Every Monday"); for a task, its
  status, due date and time scheduled. A `<b>` in it is drawn in `date-today`, and one with `data-tone="overdue"` in `date-overdue` (a task's due date, as every due date takes its tone).
- **Rows** (`CalendarCardRow`), 28px each: a 14px icon in the secondary grey (or a node: a status,
  a `SwatchDot`, a provider's logo), then what it says (13px `foreground`, one line).
  - An event: who, the calendar, its task and its last note.
  - A task: its key, project, priority and the times blocked for it.
- **The foot,** over a `border` hairline: the `actions` at its start (Join; Mark done and
  Schedule), then "Open ↵" (a ghost button with its key) at its end, when `onOpen` is given.

Esc and a click elsewhere close it, as any popover; ↵ opens the sheet (the page's key). A page
may focus the card itself when it opens, for ↵: like a popover's popup, it draws no focus ring.
In the calendar it has no trigger, so Tab out of it (past its last button, or back past its start)
closes it and puts focus back on the block it opened from (`CalendarItemCard`).

**Motion:** as a popover: it grows from the clicked block (96% to full, 4px toward it) as it fades,
150ms `ease-out` in, 100ms out; the block's ring fades in at `duration-fast`. Under reduced motion
it appears and goes at once.

**Base UI:** No Base UI part of its own: the page's `Popover` holds it.

**Names.** "Open ↵" is named "Open", with Enter as its `aria-keyshortcuts` (the ↵ is drawn only). `titleId` sets the title's `id`, so the popover holding the card can be named by it (`aria-labelledby`): the calendar's card is announced as the event's or task's title.
