/**
 * Where keys apply. The active scopes form a stack, from the outside in:
 *
 * - `global`: always, unless a modal scope is open;
 * - `page`: the page's content;
 * - `list`, `board`, `calendar`, `sheet`: a region of the page;
 * - `dialog`: a modal, which blocks every scope under it, `global` included;
 * - `editor`: a rich text editor.
 *
 * A `<KeyScope name>` makes its subtree a scope while focus is inside it. The innermost scope's
 * binding wins. An ambient scope (a page's: the calendar, its main list) is also active while focus
 * is in no key scope at all: on nothing, in the sidebar, on a sheet's buttons.
 */
export type Scope =
  | 'global'
  | 'page'
  | 'list'
  | 'board'
  | 'calendar'
  | 'sheet'
  | 'dialog'
  | 'editor';

export const SCOPES: readonly Scope[] = [
  'global',
  'page',
  'list',
  'board',
  'calendar',
  'sheet',
  'dialog',
  'editor',
];

/** the attribute `KeyScope` sets on its element: the scope's name */
export const SCOPE_ATTRIBUTE = 'data-key-scope';
/** set on a modal scope's element: while one is in the document, nothing outside it fires */
export const MODAL_ATTRIBUTE = 'data-key-modal';
/** set on an ambient scope's element: it is active too while focus is in no key scope */
export const AMBIENT_ATTRIBUTE = 'data-key-ambient';

function isScope(name: string | null): name is Scope {
  return name !== null && (SCOPES as readonly string[]).includes(name);
}

/** A key scope active where a key was pressed: its name, its element, and why it is active. */
export interface ActiveScope {
  scope: Scope;
  /** the `KeyScope`'s element */
  element: Element;
  /** active only because focus is in no key scope at all, not because focus is inside it */
  ambient: boolean;
}

/** The scopes active where a key was pressed, by name and by element. */
export interface ActiveScopes {
  /** their names, innermost first, without repeats, ending with `global` unless a modal is open */
  scopes: Scope[];
  /** their elements, innermost first: the ones focus is inside, then the ambient ones */
  elements: ActiveScope[];
}

/**
 * The scopes active for a key pressed on `target` (the focused element), innermost first: their
 * names (`scopes`, ending with `global`) and their elements (`elements`, which commands bound to a
 * scope are chosen by: `CommandRegistry.resolve`).
 *
 * While a modal scope is in the document, only scopes inside the last one (the top-most, as
 * dialogs portal to the end of `<body>` in the order they open) are active; with focus on an
 * element around it (the dialog's popup), only the modal scope is; with focus elsewhere, none are.
 *
 * With no modal scope open and focus in no key scope (on the body, the sidebar, a sheet's buttons),
 * the ambient scopes in the document are active too, before `global`: a page's keys work wherever
 * focus was left, but never inside another region (a list, a dialog) that may bind the same keys.
 */
export function readScopes(target: Element | null, doc: Document): ActiveScopes {
  const found: ActiveScope[] = [];
  for (let element = target; element; element = element.parentElement) {
    const name = element.getAttribute(SCOPE_ATTRIBUTE);
    if (isScope(name)) found.push({ scope: name, element, ambient: false });
  }
  const modals = doc.querySelectorAll(`[${MODAL_ATTRIBUTE}]`);
  const modal = modals.length > 0 ? modals[modals.length - 1] : undefined;
  let elements: ActiveScope[];
  let global = true;
  if (modal) {
    global = false;
    const index = found.findIndex(({ element }) => element === modal);
    // a dialog's popup takes focus itself, and its scope sits inside it
    if (index === -1) {
      const around = target && target !== doc.body && target !== doc.documentElement;
      const name = modal.getAttribute(SCOPE_ATTRIBUTE);
      elements =
        around && target.contains(modal) && isScope(name)
          ? [{ scope: name, element: modal, ambient: false }]
          : [];
    } else {
      elements = found.slice(0, index + 1);
    }
  } else if (found.length > 0) {
    elements = found;
  } else {
    elements = [...doc.querySelectorAll(`[${AMBIENT_ATTRIBUTE}]`)].flatMap((element) => {
      const name = element.getAttribute(SCOPE_ATTRIBUTE);
      return isScope(name) ? [{ scope: name, element, ambient: true }] : [];
    });
  }
  const names = elements.map(({ scope }) => scope);
  return { scopes: [...new Set<Scope>(global ? [...names, 'global'] : names)], elements };
}

/** The names of the scopes active for a key pressed on `target`, innermost first (`readScopes`). */
export function activeScopes(target: Element | null, doc: Document): Scope[] {
  return readScopes(target, doc).scopes;
}
