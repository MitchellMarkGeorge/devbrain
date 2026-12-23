# GroupHeading

A group in the grouped list, as a neutral band inset and rounded like the rows: `group-height` (32px) with `radius-lg` (8px) corners, `group-gap` (8px) above it and `space-0-5` under it. The band has no margins of its own: the list's heading row gives it that space as padding, so the row measures whole. In one line: a 14px chevron in `muted-foreground`, the group's 14px icon in its colour (or an event's colour bar), the title (13px medium, `foreground-strong`), an optional subtitle and the count (13px, `muted-foreground`). With `onAddTask`, a quiet xs "+" sits at the far right; leave it out where the group is a date.

## Colour only on the glyph

The band is `group-band` (`foreground` at 4% in dark, 5% in light) for every group: a coloured band read as stripes across the page. The group's colour (`color`, any swatch or CSS colour, or an event's `bar`) goes only on its 14px icon or bar. In a grouped `TaskList` the band sits on the list's ground (`--list-ground`), so a stuck band still covers the rows scrolling under it.

- One heading for every way a list groups: by Focus (In progress with its `StatusIcon` and `status-in-progress`, Overdue with an alert in `status-overdue`; To do and Completed with their `StatusIcon`s), by project (a folder in the project's swatch, through `glyphColor` so it darkens in light as every coloured glyph does), status (the `StatusIcon`, with `color` its `status-*` token), priority (the `PriorityIcon`, which colours itself), due date (Overdue in `status-overdue`, Today in `date-today`, later buckets muted) and what tasks link to (an event's `ColourBar`, a note's muted file icon). Pass a `StatusIcon` or `PriorityIcon` at `size={14}`; they colour themselves.
- **No glyph** (`icon={null}`) for a group that is only a date, as the notes' Today, Yesterday,
  This week and Earlier: the chevron, then the title and count (story **Date only**). With no
  glyph and no "+", nothing on the band claims a colour or an action a date doesn't have.
- `subtitle` is for an event's time ("Today, 10:00 AM"), read after its title. Keep other groups to a title and a count: no progress, no due date.
- In a grouped `TaskList` the band sticks to the top of the list while its group scrolls under it, and leaves with it: the next group's band pushes it out, a `group-gap` behind, and never slides over it (`TaskList` does the sticking, as `NoteList` and `ProjectList` do, each drawing a group's heading and rows in one `rowgroup`). It is `group-height` (32px) tall with 2px (`space-0-5`) under it, which `TaskList` uses to place headings before it measures them.
- `collapsed` turns the chevron a quarter, to point right, and hides the "+". `onCollapsedChange` makes the chevron a button.
- **`GroupHeadingSkeleton`**: the band while a grouped list loads, the same height, with that space as its own margins (it is drawn outside a list), with an empty chevron slot, a 14px pulsing circle for the glyph and 12px bars for the label (`labelWidth`, 88px by default) and the count, so the groups arrive where their placeholders were. The tasks page draws two over their rows' skeletons (story `Skeleton`).
- **Motion.** The chevron turns in `duration-medium` on `ease-move` as the group folds; under reduced motion it turns at once (story **Reduced motion**, on the Motion toolbar's `reduce`). The rows' fold is the list's.
