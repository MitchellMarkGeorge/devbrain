# CaptureBox

Home's composer, for adding a task, note or event. It holds the slot an AI prompt will take later, at the same footprint, so it spans Home's column (`home-max-width`). A panel of glass over the time of day's light: the panel's colour at 72% (`capture-fill`), blurred 24px behind it, with the control's edge and shine and a long soft drop (`shadow-capture`). It is a rectangle, as it holds what you type, with 14px corners (`radius-capture`) and 12px of padding. Three rows, 4px apart:

- **Top (28px):** what to add, Task / Note / Event, as views (`ToggleGroup variant="views"`, with their icons): the chosen one on the control surface, whose thumb slides to the next. The box adds nothing to the control's look. There is no command menu, so the box shows no "/ for commands" hint: only Enter is handled.
- **Field (52px):** free text at 15px (`text-md`) in `foreground-strong`, 8px in, so it lines up with the views' first label; the placeholder follows the kind ("What needs doing?") in `placeholder-foreground`.
- **Details (28px):** the kind's pickers as pills 8px apart, 4px in (`CaptureBoxPicker`, an interactive outline `Badge`: 24px, a 12px icon and a 12px label; project, due date and priority for a task; calendar, time and length for an event; the project for a note). An unset one is `muted` ("No project", "No date"). At the end, **Add task** / **Add note** / **Add event** with Enter after it (`keys="↵"`): the `primary` button, Home's one primary.

Typing is read as you go, by the page: a date ("tomorrow") and, for an event, a time ("at 3pm") fill their pickers (the caller passes the filled `pickers`) and leave the title. Nothing is marked in the field. A project is picked, not typed. Enter, or the button, adds the item and clears the field. While the field has the keyboard the box takes a field's focus: the accent edge and its 3px ring, as `Input` does.

`tip`: the one-line tip 10px under the box, centred in 12px `muted-foreground` ("Type a day, like “tomorrow”, and the date fills in. Press Enter to add."; in a new workspace, "Try “Draft Q3 roadmap tomorrow”. Press Enter to add it.").

**Motion:** the views' thumb slides (`ToggleGroup`); under reduced motion it moves at once. The focus edge fades in `duration-fast`.

**Base UI:** `ToggleGroup` for the kind; the pickers are `Badge`s that open their menus.
