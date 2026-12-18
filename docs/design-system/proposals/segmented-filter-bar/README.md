# Proposal: a segmented filter bar

A proposal for the filters' row (`ListFilterRow`, `lists/ListToolbar`). **Not built into the
app**: it is a story and this page, for a decision.

Stories: **Proposals/Segmented filter bar**
(`src/renderer/components/screens/Proposals/SegmentedFilterBar.stories.tsx`), drawn in the real
header over the real menus, in dark and light. Every control works.

![Today's row, the proposed bar, and the bar with "is", dark](before-and-after-dark.png)
![The same, light](before-and-after-light.png)

## Why

Today's chips are capsules on the control surface, as the current view, Filter, Display and the
pills in the rows under them are. The row doesn't read as its own thing, and "Clear" sits alone
at its far end. The reference is Linear's filter bar: squared chips in segments, in a band of
their own, with "+" after them and the bar's actions at its end.

## The bar

- **The band:** `muted` with a 1px `border` edge, `radius-lg`, 6px of padding, under the views
  where today's row is, only while a filter is set.
- **A chip:** 26px tall on the control surface, `radius-md`, in segments parted by 1px lines in
  `control-edge` its full height: the field's icon (12px) and name in `muted-foreground`, the
  value's words in `foreground-strong` medium (cut with "…" past 200px; "+2" never is), then ×.
- **"+"** after the last chip opens the Filter menu, as "+ Filter" does today.
- **"Clear"** at the bar's end, in `foreground-strong` medium.
- **Wrapping:** the chips wrap inside the band; "Clear" stays at its top.

![A 560px header: the chips wrap inside the band](narrow-dark.png)
![Every field of the sample header, Project holding three values](every-field-dark.png)

## What carries over from today

- **One target.** The field and the value are one button, opening the field's values; × removes
  the filter. The accessible names are today's: the chip is a group named "Priority filter", its
  button "Priority High", its × "Remove Priority filter".
- **The menus** are `ListToolbar`'s own (`FieldValues`, `FilterMenuContent`), exported for the
  proposal.
- **The summary** of several values: "High, Medium", then "High +2".

![Priority's menu open from its chip, light](menu-light.png)

## To decide

1. **"is".** DevBrain's filters have no operator, so the word would be a label, not a control.
   The **With operator** story draws it ("is", and "is any of" for several values) in a segment
   of its own; it adds about 40px to a chip. Proposed: leave it out until there is an "is not".
2. **Two ways in.** The bar's "+" and the toolbar's Filter button open the same menu. Proposed:
   keep both, as the bar is only there once a filter is set.
3. **"Save".** The reference has it; DevBrain has no saved views, so the bar has none.

## If accepted

- `ListFilterRow` and its styles become the bar; `ListToolbar.md`, the `Lists/ListToolbar`
  stories and the screens that show filters follow.
- The story and component under `screens/Proposals/` and the `row` prop on the story fixture
  (`DemoHeader`) are deleted.
- Website: the docs say "each filter you set shows as a chip", which stays true; no website
  screenshot sets a filter.
