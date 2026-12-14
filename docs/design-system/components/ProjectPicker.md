# ProjectPicker

A 260px picker (`picker-width`) that opens with its search as the first row ("Search projects…", a field with no box over a hairline), then the projects, each with its 8px dot in its colour (`ProjectGlyph`, a `SwatchDot`), the current one(s) checked at the end, a separator and "No project" (circle-slash icon) last.

- **Single** (`value: string`): the task's Project property and a note's "Change project ›"; picking closes the menu. `NO_PROJECT` is the "No project" value.
- **Multiple** (`multiple`, `value: string[]`): Filter › Project; each ticked project is kept.
- Typing filters the list by name; ↑ ↓ and Enter still drive the menu. The app may search instead (its pickers do, as it loads a page of projects, not every one): it turns the menu's own filtering off (`DropdownMenuFilter filter={null}`) and passes what search found as `projects`, with `searching` while a search hasn't answered, when the empty list says "Searching…" in place of "No projects match".

`ProjectPicker` takes a `trigger` and opens the menu; inside another menu use `ProjectPickerItems` in a `DropdownMenuSubContent width="lg"`, with the `DropdownMenuSub` wrapped in a `DropdownMenuFilter`.

**Base UI:** `Menu` with `Menu.FilterProvider`, `Menu.Input`, `Menu.List`, `Menu.Empty`, and radio or checkbox items.

**Motion:** the menu's (see `DropdownMenu`); under reduced motion it only appears and goes (story `ReducedMotion`).
