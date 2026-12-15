# ProjectCard

A project in the Projects cards view. A card holds something, so it is a rectangle: the field's fill (`field-fill`) with the control's edge (`control-edge`, as an inset shadow) and its soft drop (`shadow-control`), 12px corners (`radius-xl`) and 12px padding. Pointing at it lifts the edge to `control-edge-hover`; keyboard focus adds the focus ring.

- **Inside, 6px apart:** the 14px folder in the project's colour and its name (13px medium `foreground-strong`); two lines of its `description` in 12px `muted-foreground` ("No description" without one), held at two lines so the cards in a row line up; then the foot: the status pill (`EntityPill` at `size="sm"` with the 12px `ProjectStatusIcon`, or `statusPill`), and at the end its tasks done, a 14px `ProgressRing`, the percent and "3/12" in 12px tabular `muted-foreground`. Health is not shown for now.
- Props: `project`, core's `Project` as it is (`ProjectCardData`: `title`, `color`, `status`, `dueDate`, `completedAt`, `description`); `stats`, its `ProjectStats` (`numOfCompleted`, `totalTasks`; no progress drawn without them, while they load); `statusPill` (a StatusMenu trigger in place of the plain pill); `render`.
- The folder takes the project's colour through `resolveColor` (a swatch name or a `#rrggbb`; blue without one), mixed as `glyphColor` does (`entity-glyph-amount`: darkened on white so green and amber keep 3:1). The percent is done of total, rounded, 0 with no tasks.
- Grid: columns of at least 300px, 16px apart (three across at 1440px).
- **Motion.** The edge on hover in `duration-fast`; nothing else moves. Story **Reduced motion**, on the Motion toolbar's `reduce`.

**Base UI:** No Base UI part: `useRender`, so `render={<a href=… />}` makes the card a link.
