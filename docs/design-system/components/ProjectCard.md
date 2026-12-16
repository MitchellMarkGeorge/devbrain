# ProjectCard

A project in the Projects cards view. A card holds something, so it is a rectangle: the field's fill (`field-fill`) with the control's edge (`control-edge`, as an inset shadow) and its soft drop (`shadow-control`), 12px corners (`radius-xl`) and 12px padding. Pointing at it lifts the edge to `control-edge-hover`; keyboard focus adds the focus ring.

- **Inside, 6px apart:** the 14px folder in the project's colour and its name (13px medium `foreground-strong`); two lines of its `description` in 12px `muted-foreground` ("No description" without one), held at two lines so the cards in a row line up; then the foot: the status pill (`EntityPill` at `size="sm"` with the 12px `ProjectStatusIcon`, or `statusPill`), and at the end its tasks done, a 14px `ProgressRing`, the percent and "3/12" in 12px tabular `muted-foreground`. Health is not shown for now.
- Props: `project`, core's `Project` as it is (`ProjectCardData`: `title`, `color`, `status`, `dueDate`, `completedAt`, `description`); `stats`, its `ProjectStats` (`numOfCompleted`, `totalTasks`; no progress drawn without them, while they load); `statusPill` (a StatusMenu trigger in place of the plain pill); `render`.
- The folder takes the project's colour through `resolveColor` (a swatch name or a `#rrggbb`; blue without one), mixed as `glyphColor` does (`entity-glyph-amount`: darkened on white so green and amber keep 3:1). The percent is done of total, rounded, 0 with no tasks.
- Grid: columns of at least 300px, 16px apart (three across at 1440px).
- **Motion.** The edge on hover in `duration-fast`; nothing else moves. Story **Reduced motion**, on the Motion toolbar's `reduce`.

**Base UI:** No Base UI part: `useRender`, so `render={<a href=… />}` makes the card a link.

**Opening it.** `onOpen` makes the name the button that opens the project, stretched over the card (its `::after`), so a click anywhere on the card opens it and the name is the Tab stop (Enter or Space on it); the card then takes no focus of its own, and draws its focus ring while the name has keyboard focus. The foot's controls (an interactive `statusPill`, a menu's trigger on the Projects page) sit above the stretch, beside the name, never inside another control (a card with `role="link"` holding the pill's button read as one link). Story **Opens from its name**. Without `onOpen`, the card is the Tab stop; `render={<a href=… />}` makes it a link, for a card holding no control.
