# CalendarCard

The card an event or a task on the calendar opens beside itself when clicked: most clicks are a
look, so a card is enough, and nothing docks or moves. The page puts it in a `Popover` anchored to
the block (`side="right"`, 8px off), which gives it the overlay's glass and its movement; the block
is drawn `selected` meanwhile (an event ringed in its colour, a task in the accent).

- **320px**, 8px padding (12px at the start), its parts 8px apart.
- **The head:** the `glyph` (an event's 16px `ColourBar`, a task's 14px `StatusIcon`), the title
  (14px semibold `foreground-strong`, one line), then ⤢ (open the full sheet, `onOpen`) and ×
  (`onClose`) as 24px ghost icon buttons.
- **`when`,** 4px under the title, 12px `muted-foreground`: for an event, when, how soon and
  whether it repeats ("Today, 10:30 – 11:00 AM · **In 1h 44m** · Every Monday"); for a task, its
  status, due date and time scheduled. A `<b>` in it is drawn in `date-today`.
- **Rows** (`CalendarCardRow`), 28px each: a 14px icon in the secondary grey (or a node: a status,
  a `SwatchDot`, a provider's logo), then what it says (13px `foreground`, one line).
  - An event: who, the calendar, its task and its last note.
  - A task: its key, project, priority and the times blocked for it.
- **The foot,** over a `border` hairline: the `actions` at its start (Join; Mark done and
  Schedule), then "Open ↵" (a ghost button with its key) at its end, when `onOpen` is given.

Esc and a click elsewhere close it, as any popover; ↵ opens the sheet (the page's key).

**Motion:** as a popover: it grows from the clicked block (96% to full, 4px toward it) as it fades,
150ms `ease-out` in, 100ms out; the block's ring fades in at `duration-fast`. Under reduced motion
it appears and goes at once.

**Base UI:** No Base UI part of its own: the page's `Popover` holds it.
