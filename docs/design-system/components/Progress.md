# Progress

shadcn's Progress drawn as Figma's project bar: a 4px round track in `progress-track` (translucent in dark, like shadcn's `primary/20`, so it shows on the page and on a `card`) with a green fill (`health-on-track`). Project health is not shown in the UI for now, so every project bar is green. Small inline progress uses `ProgressRing`.

**Base UI:** `Progress.Root`, `Progress.Track`, `Progress.Indicator`. Styles key off `data-complete`, `data-progressing`, `data-indeterminate`.

- **No value** (`value={null}`): a wait of unknown length, as the splash's. A third of the bar travels the track at a steady speed (two of `duration-spin`, 1.6s a pass) for as long as the wait lasts.

**Motion:** the fill's width follows its value in `duration-slow` (`ease-out`). Under reduced motion, the system's or the app's (`data-motion`), a bar with no value holds still: the whole bar at 50%.
