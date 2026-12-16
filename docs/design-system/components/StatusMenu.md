# StatusMenu

The menu a row's status icon opens: a "Status" label, then Not started, In progress and Completed with their `StatusIcon`s. The current status is checked at its end (in `foreground-strong`), not highlighted, so the highlight stays with the pointer and the keys; the others show their shortcut (`1`, `2`, `3`), which picks them while the menu is open. Each status draws its own icon in its colour: a glyph that is state keeps it. 200px wide, on the menu's glass (see `DropdownMenu`), 28px items.

- Takes the task's `status: TaskStatus`; `onStatusChange` gets one of the three it offers. An overdue task is checked by its status (Not started, or In progress); a cancelled task has nothing checked, since the menu does not offer it.
- Also the task right-click menu's Status › submenu (`StatusMenuContent submenu`).
- `ValueMenuContent` draws any single-value picker of this shape; `PriorityMenu` is the other one.

**Motion:** the menu's (see `DropdownMenu`); under reduced motion it only appears and goes (story `ReducedMotion`).
