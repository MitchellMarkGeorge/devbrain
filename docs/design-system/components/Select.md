# Select

Picks one value from a list: Settings values (week starts on, start page, time zone), a Display popover's sort and grouping, the date picker's time row. The trigger is a default `Button` (the control surface, a capsule) with a chevron at its end; the list is the menu surface (see `DropdownMenu`).

- **SelectTrigger**: `buttonVariants`' default button at 28px (`sm` 24px, 12px text), 13px regular text. It shows the chosen value, or the `placeholder` in `placeholder-foreground`, cut with "…", then a 12px `muted-foreground` down chevron, 6px apart (in `foreground` while open). Hover, focus and disabled are the button's; it doesn't shrink when pressed, as its menu is what opens. Children replace the value.
- **Labels.** Pass `items` (value and label pairs) to `Select` so the trigger shows the label rather than the raw value.
- **SelectContent**: the menu surface, opened below the trigger (not over it), aligned to its start edge, 4px away, and at least as wide as the trigger (`width="trigger"`; any menu width can be passed instead). The items sit in a list inside it.
- **SelectItem**: a menu item: an optional 16px `icon`, the label (cut with "…"), and at its end a tick while it is the chosen one, as a dropdown menu's checked items. Highlighted: `item-hover` / `foreground-strong`.
- **SelectGroup** + **SelectGroupLabel**: a group's 12px medium `muted-foreground` label, lined up with the items. **SelectSeparator**: the menu's separator.

**Base UI:** `Select.Root`, `Select.Trigger`, `Select.Value`, `Select.Icon`, `Select.Portal`, `Select.Positioner` (with `alignItemWithTrigger={false}`), `Select.Popup`, `Select.List`, `Select.Item`, `Select.ItemIndicator`, `Select.ItemText`, `Select.Group`, `Select.GroupLabel`, and `Separator`. Styles key off `data-placeholder` on the value, `data-popup-open` and `data-disabled` on the trigger and `data-highlighted` on items.

**Motion:** the trigger's hover is the button's (100ms); the list opens as every menu does (see `DropdownMenu`). Under reduced motion nothing moves (story `ReducedMotion`).
