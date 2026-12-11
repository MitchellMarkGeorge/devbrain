# Spinner

Something is under way and its end can't be told: waiting for a sign-in to come back from the
browser. Where the amount done is known, use `Progress` or `ProgressRing`; where a page's layout is
known, its skeleton.

- **A ring drawn in CSS**, 16px (beside a line of text) or 20px (on its own, above a dialog's
  words): a 2px track in the text's colour at 20%, with its top quarter in the text's
  colour itself (`currentColor`), so it takes the colour of where it sits: `foreground` in a
  dialog, `muted-foreground` beside quiet words.
- **Its words:** say beside it what is being waited for ("Finish signing in in your browser…"),
  and leave `label` out, which hides it from screen readers. Alone, give it a `label`
  ("Loading"), which names it as an image.

**Motion:** it turns once every `duration-spin` (800ms), linear, for as long as it is shown. Under
reduced motion `duration-spin` is 0ms and it stands still: the words beside it say it's waiting.

**Base UI:** No Base UI part: a styled `<span>`.
