// Base UI's portals: what every popup (a dialog, a popover, a menu, a select) is drawn in
const PORTAL = '[data-base-ui-portal]';

const HIDDEN = ['blur', 'focusout', 'focus', 'focusin'] as const;

function showsRing(element: Element): boolean {
  try {
    return element.matches(':focus-visible');
  } catch {
    // a DOM without :focus-visible
    return true;
  }
}

/**
 * Gives focus back as a popup found it. When a popup closes from the keyboard (Esc, ↵ on a menu's
 * item), the browser and Base UI draw the focus ring on whatever focus returns to, even a button
 * that was clicked: the ring then marks something the user never moved to. Here an element focus
 * returns to from a popup shows its ring only if it did when it last took focus: one reached with
 * the keyboard keeps it, one that was clicked stays quiet. Tab and the arrow keys draw the ring as
 * ever, as does any focus that doesn't come out of a popup.
 *
 * Listens in the capture phase on the window, before anything that reacts to the ring (a tooltip
 * opens on it). Returns the function that stops.
 */
export function attachReturnFocus(target: Window = window): () => void {
  // whether each element showed its ring when it last took focus
  const ringed = new WeakMap<EventTarget, boolean>();
  let tabbing = false;
  // the popup focus has just left: a closing one lets go of focus before it is given back, so the
  // focus that follows names nothing it came from. Until the next key or press, which moves focus
  // on its own account
  let left: Element | null = null;
  let quieting = false;

  const onKeyDown = (event: KeyboardEvent) => {
    tabbing = event.key === 'Tab';
    left = null;
  };
  const onPointerDown = () => {
    tabbing = false;
    left = null;
  };
  const onFocusOut = (event: FocusEvent) => {
    left = event.target instanceof Element ? event.target.closest(PORTAL) : null;
  };
  const hide = (event: Event) => {
    if (quieting) event.stopImmediatePropagation();
  };
  const onFocusIn = (event: FocusEvent) => {
    const element = event.target;
    if (!(element instanceof HTMLElement)) return;
    const returned = left !== null && !left.contains(element) && !tabbing;
    left = null;
    if (returned && ringed.get(element) === false && showsRing(element)) {
      // focusing what has focus already changes nothing: it has to leave and come back, which
      // nothing on the page hears (`hide`), as focus never really moves
      quieting = true;
      try {
        element.blur();
        element.focus({ focusVisible: false, preventScroll: true });
      } finally {
        quieting = false;
      }
      return;
    }
    ringed.set(element, showsRing(element));
  };

  for (const type of HIDDEN) target.addEventListener(type, hide, true);
  target.addEventListener('keydown', onKeyDown, true);
  target.addEventListener('pointerdown', onPointerDown, true);
  target.addEventListener('focusout', onFocusOut, true);
  target.addEventListener('focusin', onFocusIn, true);
  return () => {
    for (const type of HIDDEN) target.removeEventListener(type, hide, true);
    target.removeEventListener('keydown', onKeyDown, true);
    target.removeEventListener('pointerdown', onPointerDown, true);
    target.removeEventListener('focusout', onFocusOut, true);
    target.removeEventListener('focusin', onFocusIn, true);
  };
}
