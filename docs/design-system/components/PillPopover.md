# PillPopover

A pill on a page that opens a short list in a popover under it: a note's tasks ("1/3" after a ring), "@ 7 mentions" on a task's links line, a note's header or a project's. A page shows these lists this way, so the page doesn't grow by them; a sheet shows the same lists as folded sections instead (`MentionsSection`).

- **Pill**: an interactive `EntityPill` (24px, on the control surface) with the list's glyph (`AtSign`, `CircleCheck`) and its label. Extra props go to the pill (`data-testid`, `aria-label`).
- **Popover**: 380px (`pill-popover-width`), room for a row's title beside a synced task's key, with 4px padding, under the pill and aligned to its start (`Popover`, `size="auto"`), not taking focus as it opens.
- **Heading**: 24px, the list's name in 12px medium `muted-foreground`, as a menu's group label ("Tasks", "Mentioned in", as the `PopoverTitle` that names the popover), then `action` on the right: small ghost buttons (a note's tasks have "New"; an existing task is linked from the note's "+ Link").
- **Body**: the list (`MentionList`, `LinkedTaskRow`s), scrolling past 360px. The popover is glass, so it sets `--row-hover` to `item-hover`, which its rows hover with in place of the panel's `hover`.
- Uncontrolled through `defaultOpen` (closed), or controlled with `open` and `onOpenChange`: a page closes it when a row opens something (the task sheet, another page) or a button opens a dialog.

- Stories: `Tasks` (open), `Closed`.

**Base UI:** `Popover` (`Root`, `Trigger`, `Popup`, `Title`).

**Motion:** the pill's, as `EntityPill`'s; the popover's, as `Popover`'s (it grows from the pill).
