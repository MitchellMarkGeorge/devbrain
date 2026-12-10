# EmptyGroupRow

An empty group of a grouped list: one quiet line in place of its rows, under the group's band. A
`row-height` (36px) line, its text in 13px `muted-foreground` where a row's title starts (64px
in: the 8px inset, the 16px checkbox strip and the 24px status slot with the gaps after them),
then, with `onAdd`, a ghost sm "+ Add task" (`addLabel` to name it otherwise).

- Its words name the group: "No tasks in ML Platform". The group's heading stays above it, with
  its count at 0.
- It is not an `EmptyState`: a whole list with nothing to show takes that, centred.
- **Motion.** None of its own; it arrives and goes with its group's rows.

**Base UI:** No Base UI part: plain markup and a `Button`.
