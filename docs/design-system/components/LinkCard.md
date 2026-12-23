# LinkCard

What a link in the editor's text points at, and what can be done with it: a strip 32px tall, 4px under the link, as wide as its address up to 420px. The same strip as the `FormatToolbar` and the `LinkToolbar`: `overlay` glass with its backdrop blur and `shadow-overlay`, 12px corners, 4px in.

- a link icon and the address in 13px `foreground`, cut with "…" at the card's width (its `title` gives it whole);
- a rule, then icon buttons: **Open link**, **Copy link**, **Edit link** (⌘K, the `LinkToolbar`) and **Remove link** (the text stays).

A read-only text's card (a synced description) has no Edit or Remove; a card with nothing to open a link (`onOpen` left out) has no Open.

**When it shows** (the editor decides, in `LinkBubble`; the component draws it). Once the pointer has rested on a link for 400ms, the pills' delay, or the caret in one. It stays while the pointer is on the link or the card and closes 200ms after it has left both. It keeps out of the way of writing:

- never while text is selected (the `FormatToolbar`'s place), a mouse button is down, or the `LinkToolbar` is open;
- any change to the text closes it, until the pointer next reaches a link or the caret next moves;
- Escape closes it and nothing else: a dialog or sheet around the editor stays open;
- it never takes focus, and a press on one of its buttons leaves the caret where it is. By the keyboard, a link is edited, opened and removed with ⌘K.

`LinkCardPopup` holds it on the page: in the body at `--z-overlay`, so above a dialog or sheet the editor is in, under the link's start (above it with no room below) and 8px inside the window. It arrives as the overlays do and leaves at once.

**Base UI:** `Toolbar` (`Root`, `Button`, `Separator`) for the card, named "Link options"; `Popover` (`Root`, `Portal`, `Positioner`, `Popup`) for `LinkCardPopup`.
