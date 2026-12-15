# Quiet: filter chips

A proposal for the chips on the filters' row (`ListFilterRow`, `lists/ListToolbar`), which the
user finds plain. Today a chip is the field's name in `muted-foreground`, its value in
`foreground-strong` medium, then ×, on a 26px capsule on the control surface: "Priority **High**
×". Of the three ways to add icons, the user picked **C**: the field's icon and name, a thin line,
then the value's glyph and value, then ×.

Stories: **Proposals/Quiet/Filter chips** (`screens/Proposals/QuietFilterChips.stories.tsx`),
built from the real menu, icons and glyphs, in dark and light. **Before and after** draws today's
row with the real `ListFilterRow`; **Tasks, 1440, today** and **Tasks, 960, today** put today's
row in the page beside the proposed one.

![Today's row over the proposed one, dark](filter-chips-before-after-dark.png)
![The same, light](filter-chips-before-after-light.png)

## The chip

`[icon] Field │ [glyph] Value ×`, one capsule as today's (26px, the control surface,
`control-fill-hover` and `control-edge-hover` on hover and while its menu is open):

- **The field:** its icon (`ListFilterField.icon`) at 12px and its name, both in
  `muted-foreground`, 4px apart. 8px in from the capsule's edge (today's words start at 12px; the
  icon stands in for the extra room).
- **A line,** 1px wide and 12px tall, in `control-edge`, 8px either side.
- **The value:** its glyphs (below) at 12px, 2px apart, then 4px, then its words in
  `foreground-strong` medium. Overdue's glyph takes `status-overdue`, as Focus's Overdue group
  does; due dates take their tone.
- **The ×,** as today: a 24px `IconButton`, `muted`.

![Every field each page offers, dark](filter-chips-every-field-dark.png)
![Every field, light](filter-chips-every-field-light.png)

## The details

![The mock's weak spots, each beside what is proposed](filter-chips-details-dark.png)
![The same, light](filter-chips-details-light.png)

### Repeated icons: a glyph is drawn once

A value whose glyph is its field's icon draws none: **Source │ Synced** (one cloud),
**Scheduled │ Scheduled**, **Due │ Today** and **Due │ This week** (one calendar). The check is
the chip's: `option.icon === field.icon`, so no page has to say it, and a page that wants a glyph
there gives the value a glyph of its own.

One field needs a page change: Notes' **Edited** gives every value the same calendar, which says
nothing the pencil and the words don't. Its values drop their icon (in the chip and the menu,
where it was as repeated): **Edited │ Past 7 days**.

The alternative, a different glyph for the value (Today's `Today`, a cloud with a tick for
Synced), was weighed and left: it adds a second picture of the same idea, and Hugeicons has no
"synced" cloud distinct from `Synced` itself.

### Several values: a glyph per value named

The words are today's: one value's label, two side by side ("Not started, In progress"), from
three the first and how many more ("High +2"). The glyphs follow the words: **one per value
named**, so two values draw two glyphs and "High +2" draws one; "+2" stands for the rest, glyphs
and all. The most a chip draws is two.

Every glyph (the mock) puts three or four in a row, which reads as a second, unlabelled list;
overlapped (Linear's way for avatars and statuses) works for circles but turns priority's bars
into noise. Both are in the story for comparison.

### The line, or room alone

The line stays. With an icon on each side, room alone reads as four things in a row ("▮ Priority
▮ High"); the line makes them two, the field and its value. It is `control-edge`, the capsule's own
edge colour, so it is no louder than the capsule. `control-edge-hover` was tried and is a shade
heavier in dark; it is in the story.

The line is not a seam between two buttons: the chip stays one target (below), and the line spans
12px of the 26px capsule, not its height, so it doesn't draw a segment.

### Truncation: the value's words give way first

In order:

1. **The value's words** are cut with "…" past 200px (a long project name, two long names side by
   side). "+2" never is.
2. **The field's name and icon** and **the glyphs** are never cut.
3. **The row wraps** rather than squeezing a chip, as today.

Today's code says a chip short of room drops the second of two values for "+1" before cutting
(`[data-compact]`, in `FieldSummary`'s comment), but nothing sets `data-compact`: the comment is
stale. With a 200px cap and a wrapping row, a chip is never short of room except in a window
narrower than one chip, so Part B drops the comment rather than building the measuring.

### Width

The icons make each chip about 40px wider (the six filters in **Tasks, 1440**: 1063px today,
1321px proposed, +24%). The row wraps no sooner in practice: with all six set it takes two lines
at 1440 and at 960, today and proposed; with the usual two or three it takes one. At 200% zoom it
takes three, every chip whole.

![The Tasks page at 1440, proposed](filter-chips-page-1440.png)
![The Tasks page at 960, today](filter-chips-page-960-today.png)
![The Tasks page at 960, proposed](filter-chips-page-960.png)
![200% zoom (a 1440 window at 720 CSS pixels), light](filter-chips-zoom-200.png)

### One target

The field and the value are one button, opening the field's values, as today; × removes the
filter. Linear splits its chip because each part changes something different (the field, the
operator "is"/"is not", the values); DevBrain's filters have no operator and a chip's field never
changes (remove it and add another), so a second target would open the same menu or nothing.

![Priority hovered](filter-chips-hover.png)
![Project's menu open, light](filter-chips-menu-open-light.png)

### Screen readers

Unchanged: the chip is a group named "Priority filter", its button "Priority High" (the icons and
the line are `aria-hidden`, and a space between the field and the value keeps the words apart),
the × "Remove Priority filter". `list-filters.test.ts` keeps passing as it is.

### Contrast and hit areas

Nothing new to check against [review 4.2–4.4](review-4.2-4.4.md): the words keep their colours on
the same surface, the glyphs are the ones the menus and rows already draw (3:1 for a glyph), and
the line is decoration. The button is the capsule's 26px height; the × keeps its 24px.

## Every field

Tasks: Status, Priority, Due, Source, Scheduled, Project. Focus: the same but Status (its period
decides). Projects: Due, Source. Notes: Type, Edited, Has tasks, Project. Trash has no filters.

| Field     | Icon        | Value glyphs                                                                                              |
| --------- | ----------- | --------------------------------------------------------------------------------------------------------- |
| Status    | `Status`    | `StatusIcon`                                                                                              |
| Priority  | `Priority`  | `PriorityIcon`                                                                                            |
| Due       | `Calendar`  | Overdue `Alert` in `status-overdue`; Today, This week, This month: none (the field's); No due date `None` |
| Source    | `Synced`    | Local `Circle`; Synced: none (the field's)                                                                |
| Scheduled | `Scheduled` | Scheduled: none (the field's); Not scheduled `NotScheduled`                                               |
| Project   | `Projects`  | `ProjectGlyph` in the project's colour; No project `None`                                                 |
| Type      | `Kind`      | Standalone `None`, Task notes `Tasks`, Event notes `CalendarDate`                                         |
| Edited    | `Edited`    | none (proposed; every value was the same calendar)                                                        |
| Has tasks | `Checklist` | Yes `Tasks`, No `None`                                                                                    |

Every page already gives these through `ListToolbarOption.icon` but two: Edited (above), and
Overdue's tone, which no page gives today (its menu item draws `Alert` in `muted-foreground`).

## Part B: what changes

- **`ListFilterRow`'s chip** (`ListToolbar.tsx`, `.module.css`): the field's icon, the line, the
  glyphs per value named, the 200px cap; the stale `data-compact` comment goes. Its stories in
  `Lists/ListToolbar`, its guide (`components/ListToolbar.md`), and the screen stories that show
  filters (`Screens/Tasks`, `Screens/Lists`).
- **`ListToolbarOption`** gains `color` (a CSS colour for its glyph, drawn by `renderIcon`'s
  colour), so Due's Overdue takes `status-overdue` in the chip and the menu alike, on Tasks, Focus
  and Projects.
- **Notes' Edited** values lose their icon.
- **Website:** the user docs say "each filter you set shows as a chip" (Tasks, Notes, Projects),
  which stays true. The website's screenshots (`e2e/screenshots/website.screens.ts`) set no
  filters, so none changes.
- **Tests:** the accessible names are unchanged; a case for the glyphs (none repeated, one per
  value named). The e2e flows that filter.

## Decided (the user, on the proposal)

Built in Part B: the chip is `ListFilterRow`'s, described in its guide (`components/ListToolbar.md`).

- **The line stays,** in `control-edge`, as proposed (not `control-edge-hover`, and not room
  alone).
- **Overdue is red** in the Filter menus (`status-overdue`), through a `color` on
  `ListToolbarOption`, on Tasks, Focus and Projects.
- **No value glyphs** (the user, after seeing it built): the chip draws the field's icon alone,
  "[icon] Priority │ **High**". The value's glyphs (status, priority, project colour, Overdue's red)
  stay in the menus. What this page says below about glyphs per value, repeated icons and several
  values was the proposal; it is not built.
