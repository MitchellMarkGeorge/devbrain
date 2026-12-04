// widgets that move focus with the arrow keys themselves: the calendar's view switch, the side
// panel's month, a menu, a toolbar. Keys pressed in them are theirs, so an ambient scope's arrow
// keys (the calendar's steps, a list's rows) let them through
const ARROW_WIDGETS = [
  '[role="grid"]',
  '[role="listbox"]',
  '[role="menu"]',
  '[role="menubar"]',
  '[role="radiogroup"]',
  '[role="slider"]',
  '[role="tablist"]',
  '[role="toolbar"]',
  '[role="tree"]',
  '[data-slot="toggle-group"]',
].join(', ');

/** Whether `element` sits in a widget that moves focus with the arrow keys itself. */
export function inArrowWidget(element: Element | null): boolean {
  return element?.closest(ARROW_WIDGETS) != null;
}
