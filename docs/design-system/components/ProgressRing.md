# ProgressRing

Completion as a ring on a `progress-track` track, its width an eighth of its size and never under the icons' 1.5px stroke, its end rounded: subtasks done in a row (12–14px, `status-in-progress`, always with "3/4") and project progress on the overview (64px, in `status-completed`, the percent in its middle: [ProjectProgress](ProjectProgress.md)).

**Motion:** the ring moves to a new value in `duration-medium` on `ease-move`, from zero too. `fillIn` sweeps it up from empty as it is first drawn, in 500ms on `ease-surface`: for the one large ring of a page, never the small ones a list repeats. Under reduced motion neither moves.
