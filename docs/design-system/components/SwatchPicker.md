# SwatchPicker

Picks a workspace, project or calendar colour from the six `swatch-*` tokens: 18px circles (`swatch-size`) in a radio group, 6px apart. The chosen one is ringed in its own colour: 2px of the panel, then 1.5px of the swatch. Focus rings a swatch in the accent instead (`shadow-focus`). Each is named by its colour ("Green") for screen readers.

**Base UI:** `RadioGroup` with `Radio.Root` (`@base-ui/react/radio-group`, `radio`). Styles key off `data-checked` and `data-disabled`.

**Motion:** the ring fades in `duration-fast` (100ms); at once under reduced motion (story `ReducedMotion`).
