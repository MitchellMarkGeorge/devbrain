import { EventEmitter } from 'node:events';
import { describe, expect, it, vi, type Mock } from 'vitest';
import type { BrowserWindow, MenuItemConstructorOptions } from 'electron';
import {
  attachContextMenu,
  contextMenuTemplate,
  describeRightClick,
  type MenuActions,
  type MenuParams,
} from '@main/runtime/context-menu';

// The window's right-click menu: what it offers for what was clicked, and what its items do.

const NO_EDITS = {
  canUndo: false,
  canRedo: false,
  canCut: false,
  canCopy: false,
  canPaste: false,
  canDelete: false,
  canSelectAll: false,
  canEditRichly: false,
};

function params(overrides: Partial<MenuParams> = {}): MenuParams {
  return {
    x: 10,
    y: 20,
    misspelledWord: '',
    dictionarySuggestions: [],
    isEditable: false,
    editFlags: NO_EDITS,
    linkURL: '',
    selectionText: '',
    ...overrides,
  };
}

function actions(): { [K in keyof MenuActions]: Mock<MenuActions[K]> } {
  return {
    replaceMisspelling: vi.fn(),
    addToDictionary: vi.fn(),
    copyText: vi.fn(),
    inspectElement: vi.fn(),
  };
}

const PACKAGED = { isPackaged: true };

// each item as its label or role, a separator as '---', and a disabled item marked
const shape = (template: MenuItemConstructorOptions[]) =>
  template.map((item) =>
    item.type === 'separator'
      ? '---'
      : `${item.label ?? item.role}${item.enabled === false ? ' (disabled)' : ''}`,
  );
const click = (template: MenuItemConstructorOptions[], label: string) =>
  (template.find((item) => item.label === label)!.click as () => void)();

describe('contextMenuTemplate', () => {
  it('offers the suggestions for a misspelled word, then Add to Dictionary, then the edits', () => {
    const act = actions();
    const template = contextMenuTemplate(
      params({
        isEditable: true,
        misspelledWord: 'recieve',
        dictionarySuggestions: ['receive', 'relieve', 'reprieve', 'recite', 'revive', 'reweave'],
        editFlags: { ...NO_EDITS, canCut: true, canCopy: true, canPaste: true, canSelectAll: true },
      }),
      act,
      PACKAGED,
    );
    expect(shape(template)).toEqual([
      'receive',
      'relieve',
      'reprieve',
      'recite',
      'revive',
      '---',
      'Add to Dictionary',
      '---',
      'cut',
      'copy',
      'paste',
      '---',
      'selectAll',
    ]);
    click(template, 'relieve');
    expect(act.replaceMisspelling).toHaveBeenCalledWith('relieve');
    click(template, 'Add to Dictionary');
    expect(act.addToDictionary).toHaveBeenCalledWith('recieve');
  });

  it('says so when there are no suggestions', () => {
    const template = contextMenuTemplate(
      params({ isEditable: true, misspelledWord: 'xyzzyq', editFlags: NO_EDITS }),
      actions(),
      PACKAGED,
    );
    expect(shape(template).slice(0, 3)).toEqual([
      'No Guesses Found (disabled)',
      '---',
      'Add to Dictionary',
    ]);
  });

  it('enables each edit as the field allows', () => {
    const template = contextMenuTemplate(
      params({ isEditable: true, editFlags: { ...NO_EDITS, canPaste: true, canSelectAll: true } }),
      actions(),
      PACKAGED,
    );
    expect(shape(template)).toEqual([
      'cut (disabled)',
      'copy (disabled)',
      'paste',
      '---',
      'selectAll',
    ]);
  });

  it('offers Copy alone for a selection outside a field, and nothing for a plain click', () => {
    expect(
      shape(
        contextMenuTemplate(
          params({ selectionText: 'Design review', editFlags: { ...NO_EDITS, canCopy: true } }),
          actions(),
          PACKAGED,
        ),
      ),
    ).toEqual(['copy']);
    expect(contextMenuTemplate(params(), actions(), PACKAGED)).toEqual([]);
  });

  it('copies a web link, and offers nothing for a link the app would not open', () => {
    const act = actions();
    const template = contextMenuTemplate(
      params({ linkURL: 'https://example.com/a b' }),
      act,
      PACKAGED,
    );
    expect(shape(template)).toEqual(['Copy Link']);
    click(template, 'Copy Link');
    expect(act.copyText).toHaveBeenCalledWith('https://example.com/a%20b');
    // never opened from here
    expect(act.replaceMisspelling).not.toHaveBeenCalled();

    for (const linkURL of ['javascript:alert(1)', 'file:///etc/passwd', 'devbrain://task/1']) {
      expect(contextMenuTemplate(params({ linkURL }), actions(), PACKAGED)).toEqual([]);
    }
  });

  it('adds Inspect Element in development only', () => {
    const act = actions();
    const template = contextMenuTemplate(params(), act, { isPackaged: false });
    expect(shape(template)).toEqual(['Inspect Element']);
    click(template, 'Inspect Element');
    expect(act.inspectElement).toHaveBeenCalledWith(10, 20);
  });
});

describe('attachContextMenu', () => {
  function fakeWindow() {
    const contents = Object.assign(new EventEmitter(), {
      replaceMisspelling: vi.fn(),
      inspectElement: vi.fn(),
      session: { addWordToSpellCheckerDictionary: vi.fn() },
    });
    return { contents, win: { webContents: contents } as unknown as BrowserWindow };
  }

  it('pops the native menu up over the window, and its items reach the page and the clipboard', () => {
    const { contents, win } = fakeWindow();
    const popup = vi.fn();
    let built: MenuItemConstructorOptions[] = [];
    const writeClipboard = vi.fn();
    attachContextMenu(win, {
      buildMenu: (template) => {
        built = template;
        return { popup };
      },
      writeClipboard,
      isPackaged: true,
    });

    contents.emit(
      'context-menu',
      {},
      params({
        isEditable: true,
        misspelledWord: 'teh',
        dictionarySuggestions: ['the'],
        linkURL: 'https://linear.app/issue/ENG-1',
      }),
    );
    expect(popup).toHaveBeenCalledWith({ window: win });
    click(built, 'the');
    expect(contents.replaceMisspelling).toHaveBeenCalledWith('the');
    click(built, 'Add to Dictionary');
    expect(contents.session.addWordToSpellCheckerDictionary).toHaveBeenCalledWith('teh');
    click(built, 'Copy Link');
    expect(writeClipboard).toHaveBeenCalledWith('https://linear.app/issue/ENG-1');
  });

  it('shows nothing when there is nothing to offer', () => {
    const { contents, win } = fakeWindow();
    const buildMenu = vi.fn();
    attachContextMenu(win, { buildMenu, writeClipboard: vi.fn(), isPackaged: true });
    contents.emit('context-menu', {}, params());
    expect(buildMenu).not.toHaveBeenCalled();
  });

  it('logs each right-click and the menu it got, without the text clicked', () => {
    const { contents, win } = fakeWindow();
    const debug = vi.fn();
    attachContextMenu(win, {
      buildMenu: () => ({ popup: vi.fn() }),
      writeClipboard: vi.fn(),
      isPackaged: true,
      log: { debug },
    });
    contents.emit(
      'context-menu',
      {},
      params({
        isEditable: true,
        misspelledWord: 'recieve',
        dictionarySuggestions: ['receive'],
        selectionText: 'secret plans',
        linkURL: 'https://example.com/private',
      }),
    );
    contents.emit('context-menu', {}, params());
    expect(debug.mock.calls.map(([line]) => line)).toEqual([
      'Right-click editable=true misspelled=true suggestions=1 selection=true link=true: menu of 7 items',
      'Right-click editable=false misspelled=false suggestions=0 selection=false link=false: no menu',
    ]);
    for (const [line] of debug.mock.calls) {
      expect(line).not.toMatch(/recieve|secret|example\.com/);
    }
  });
});

describe('describeRightClick', () => {
  it('says what kind of click it was and how many items the menu had', () => {
    expect(describeRightClick(params({ isEditable: true }), 4)).toBe(
      'Right-click editable=true misspelled=false suggestions=0 selection=false link=false: menu of 4 items',
    );
  });
});
