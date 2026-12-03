import type { BrowserWindow, ContextMenuParams, MenuItemConstructorOptions } from 'electron';
import { safeExternalUrl } from '@common/safe-url';

// The window's right-click menu, in the platform's own look (Menu.popup): spelling suggestions
// for a misspelled word, the edit commands for what was clicked, and Copy Link for a link. It
// opens nothing: a link opens from the page, through workspace.openUrl and guardOpenExternal.

/** What the menu reads of Electron's context-menu params. */
export type MenuParams = Pick<
  ContextMenuParams,
  | 'x'
  | 'y'
  | 'misspelledWord'
  | 'dictionarySuggestions'
  | 'isEditable'
  | 'editFlags'
  | 'linkURL'
  | 'selectionText'
>;

/** What the menu's items do, besides the edit roles Electron carries out itself. */
export interface MenuActions {
  replaceMisspelling(word: string): void;
  addToDictionary(word: string): void;
  copyText(text: string): void;
  inspectElement(x: number, y: number): void;
}

// more than this many suggestions are rarely the word meant, and make a long menu
const MAX_SUGGESTIONS = 5;

/**
 * The menu for a right-click with `params`, empty when there is nothing to offer (a click on
 * plain text with nothing selected, in a packaged app). Its parts, separated:
 *
 * 1. On a misspelled word in an editable field: up to five suggestions (or "No Guesses Found"),
 *    then Add to Dictionary.
 * 2. On a link the app could open (http or https): Copy Link.
 * 3. In an editable field: Cut, Copy and Paste, then Select All, each enabled as `editFlags`
 *    says. Elsewhere: Copy, when there is a selection.
 * 4. In development only: Inspect Element.
 */
export function contextMenuTemplate(
  params: MenuParams,
  actions: MenuActions,
  options: { isPackaged: boolean },
): MenuItemConstructorOptions[] {
  const groups: MenuItemConstructorOptions[][] = [];
  const { editFlags } = params;

  if (params.isEditable && params.misspelledWord) {
    const word = params.misspelledWord;
    const suggestions = params.dictionarySuggestions.slice(0, MAX_SUGGESTIONS);
    groups.push(
      suggestions.length > 0
        ? suggestions.map((suggestion) => ({
            label: suggestion,
            click: () => actions.replaceMisspelling(suggestion),
          }))
        : [{ label: 'No Guesses Found', enabled: false }],
      [{ label: 'Add to Dictionary', click: () => actions.addToDictionary(word) }],
    );
  }

  const link = safeExternalUrl(params.linkURL || null);
  if (link !== null) {
    groups.push([{ label: 'Copy Link', click: () => actions.copyText(link) }]);
  }

  if (params.isEditable) {
    groups.push(
      [
        { role: 'cut', enabled: editFlags.canCut },
        { role: 'copy', enabled: editFlags.canCopy },
        { role: 'paste', enabled: editFlags.canPaste },
      ],
      [{ role: 'selectAll', enabled: editFlags.canSelectAll }],
    );
  } else if (params.selectionText.trim() !== '' && editFlags.canCopy) {
    groups.push([{ role: 'copy' }]);
  }

  if (!options.isPackaged) {
    groups.push([
      { label: 'Inspect Element', click: () => actions.inspectElement(params.x, params.y) },
    ]);
  }

  return groups.flatMap((group, i) =>
    i === 0 ? group : [{ type: 'separator' as const }, ...group],
  );
}

/** What attachContextMenu needs of Electron besides the window. */
export interface ContextMenuDeps {
  buildMenu(template: MenuItemConstructorOptions[]): {
    popup(options: { window: BrowserWindow }): void;
  };
  writeClipboard(text: string): void;
  isPackaged: boolean;
  /** each right-click Electron reports, and the menu it got: what kind, never the text itself */
  log?: { debug(message: string): void };
}

/**
 * A right-click as a log line: where it was and what the menu offered, so a menu that doesn't
 * show can be traced (did Electron report the click, and was a menu built). Never the misspelled
 * word, the selection or the link, which are the user's text.
 */
export function describeRightClick(params: MenuParams, items: number): string {
  const parts = [
    `editable=${params.isEditable}`,
    `misspelled=${params.misspelledWord !== ''}`,
    `suggestions=${params.dictionarySuggestions.length}`,
    `selection=${params.selectionText !== ''}`,
    `link=${params.linkURL !== ''}`,
  ];
  return `Right-click ${parts.join(' ')}: ${items > 0 ? `menu of ${items} items` : 'no menu'}`;
}

/** Shows the menu on every right-click in `win`'s page. Set up with the window's other handlers. */
export function attachContextMenu(win: BrowserWindow, deps: ContextMenuDeps): void {
  const contents = win.webContents;
  contents.on('context-menu', (_event, params) => {
    const template = contextMenuTemplate(
      params,
      {
        replaceMisspelling: (word) => contents.replaceMisspelling(word),
        addToDictionary: (word) => contents.session.addWordToSpellCheckerDictionary(word),
        copyText: (text) => deps.writeClipboard(text),
        inspectElement: (x, y) => contents.inspectElement(x, y),
      },
      { isPackaged: deps.isPackaged },
    );
    const items = template.filter((item) => item.type !== 'separator').length;
    deps.log?.debug(describeRightClick(params, items));
    if (template.length > 0) deps.buildMenu(template).popup({ window: win });
  });
}
