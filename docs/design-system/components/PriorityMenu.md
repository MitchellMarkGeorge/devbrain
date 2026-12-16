# PriorityMenu

The menu a priority badge or icon opens, the twin of `StatusMenu`: a "Priority" label, then High, Medium and Low with their `PriorityIcon`s. The current priority is checked at its end, not highlighted; the others show their shortcut (`⇧1`, `⇧2`, `⇧3`), which picks them while the menu is open. 200px wide, on the menu's glass (see `DropdownMenu`), 28px items.

- Takes `priority: TaskPriority | undefined` (nothing checked for none, or for `NONE`); `onPriorityChange` gets a `SettablePriority`. No priority (`TaskPriority.NONE`) is never offered: only sync sets it, so a synced task's "No priority" turns into a priority only when the user picks one, on a task they have detached.

Built on `ValueMenuContent` (exported by `StatusMenu`), which draws any single-value picker of this shape.

**Motion:** the menu's (see `DropdownMenu`); under reduced motion it only appears and goes (story `ReducedMotion`).
