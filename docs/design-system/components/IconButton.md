# IconButton

A `Button` that is only an icon: a circle of a button's height, with a name it can't do without: `label` is read out and shown in a `Tooltip` ("Close", "More actions", "Open as page"). `ghost` by default, as icon buttons are in toolbars, panel headers and rows; `default` puts it on the control surface (the title bar's sidebar toggle, Favorite beside a primary); every Button variant works.

- `size`: `default` 28px with a 14px icon (the title bar, toolbars, a sheet's header, a dialog's × and Expand, the calendar's header), `sm` 24px with a 12px icon (the sidebar, rows and group headings, beside 24px pills, the editor toolbar, a toast's ×).
- `tone="muted"`: rests in `muted-foreground` and lifts to `foreground-strong` on hover, while its menu is open or while on, whatever the variant (a ghost icon button already does).
- `tooltip`: the label by default; other content (a shortcut, "Bold ⌘B"), or `false` when something nearby already names the button, such as a dialog's ×, which takes focus as the dialog opens.
- A toggle (the detail page's star) sets `aria-pressed` and changes its label with its state; on, it keeps the pressed fill.
- States as `Button`'s: hover, pressed at 97%, the focus ring outside the edge, 45% disabled.

**Base UI:** `Button`, wrapped in a `Tooltip`. It forwards its ref, so it can be a trigger through `render`: `<Menu.Trigger render={<IconButton icon={More} label="More actions" />} />`.

**Motion:** `Button`'s: hover fades in 100ms, a press scales to 97% in 80ms, none under reduced motion (story `ReducedMotion`).
