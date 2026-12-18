# Proposal: a segmented filter bar

**Built.** The bar is `ListFilterRow` (`lists/ListToolbar`), described in its guide
(`components/ListToolbar.md`); where this page and the code disagree, the code is right. This page
is the record of how it was decided. Its stories (**Proposals/Segmented filter bar**) were deleted
when it was built; the images here are captures of them.

![Today's row, the proposed bar, and the bar with "is", dark](before-and-after-dark.png)
![The same, light](before-and-after-light.png)

## Why

Today's chips are capsules on the control surface, as the current view, Filter, Display and the
pills in the rows under them are. The row doesn't read as its own thing, and "Clear" sits alone
at its far end. The reference was Linear's filter bar: squared chips in segments, in a band of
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
- **The menus** are the ones the row had (`FieldValues`, `FilterMenuContent`).
- **The summary** of several values: "High, Medium", then "High +2".

![Priority's menu open from its chip, light](menu-light.png)

## Decided (the user, on the proposal)

- **No "is".** DevBrain's filters have no operator, so the word would be a label, not a control,
  and it adds about 40px to a chip. The third header in the first images shows it as it was
  weighed.
- **Two ways in.** The bar's "+" and the toolbar's Filter button open the same menu, and both
  stay: the bar is only there once a filter is set.
- **The band takes the groups' colour** (after seeing it built): `group-band` with no edge, in
  place of `muted` with a `border` edge, so it reads with the group headings under it. The images
  here show the band as proposed.
- **No "Save".** The reference has it; DevBrain has no saved views.
