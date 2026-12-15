const CANDIDATES =
  'a[href],button,input,select,textarea,summary,[tabindex],[contenteditable]:not([contenteditable="false"])';

/**
 * The elements inside `container` that Tab stops on, in document order: enabled, shown, with no
 * negative `tabindex`, and not a popup's focus guard (Base UI's `data-base-ui-focus-guard`).
 * Positive `tabindex` order isn't honoured: the app uses none.
 */
export function tabbables(container: Element): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(CANDIDATES)].filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(':disabled, [data-base-ui-focus-guard], input[type="hidden"]') &&
      !element.closest('[hidden], [inert]') &&
      (typeof element.checkVisibility !== 'function' ||
        element.checkVisibility({ visibilityProperty: true })),
  );
}

/**
 * Whether Tab (`backward`: Shift+Tab) from `from` would leave `container`: no tabbable inside it
 * comes after `from` in document order (before it, going back).
 */
export function tabLeaves(container: Element, from: Element, backward: boolean): boolean {
  const toward = backward ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  return !tabbables(container).some(
    (element) => element !== from && from.compareDocumentPosition(element) & toward,
  );
}
