import { createElement as h, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@renderer/components';
import {
  ModalProvider,
  useModalShown,
  useModals,
  type ModalProps,
  type Modals,
} from '@renderer/app/modals';
import type { WorkspaceId } from '@common/ids';
import { EditorHostProvider, useEditorHost } from '@renderer/editor/EditorHostProvider';
import type { EditorHost } from '@renderer/editor/types';
import { createWorkspaceApi, type WorkspaceApi } from '@renderer/ipc';
import { useWorkspaceApi, WorkspaceApiContext } from '@renderer/shared/hooks/use-workspace-api';

// The modal API (src/renderer/app/modals.tsx): dialogs shown from anywhere, drawn by the provider.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

function Named({ name, ...props }: ModalProps & { name: string }) {
  return h(
    Dialog,
    props,
    h(
      DialogContent,
      { 'data-testid': name } as object,
      h(DialogTitle, null, name),
      h('button', { onClick: () => props.onOpenChange(false) }, 'Done'),
    ),
  );
}

// the page's useModals, and the provider's `closed`, handed to the test as they render
interface Handles {
  modals?: Modals;
  setClosed?: (closed: boolean) => void;
}

function Page({ onModals }: { onModals: (modals: Modals) => void }) {
  const modals = useModals();
  const modalShown = useModalShown();
  useEffect(() => onModals(modals), [modals, onModals]);
  return h('p', { 'data-modal-shown': String(modalShown) }, 'page');
}

function App({ handles }: { handles: (next: Partial<Handles>) => void }) {
  const [closed, setClosed] = useState(false);
  useEffect(() => handles({ setClosed }), [handles]);
  const onModals = useCallback((modals: Modals) => handles({ modals }), [handles]);
  return h(ModalProvider, { closed, children: h(Page, { onModals }) });
}

/** A provider with a page that hands out its `useModals`, and a switch for `closed`. */
function mount() {
  const handles: Handles = {};
  const update = (next: Partial<Handles>) => {
    Object.assign(handles, next);
  };
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  root.render(h(App, { handles: update }));
  cleanups.push(() => {
    root.unmount();
    container.remove();
  });
  return {
    modals: () => handles.modals!,
    setClosed: (closed: boolean) => handles.setClosed!(closed),
    shown: () =>
      [...document.querySelectorAll('[data-testid^="modal-"]')].map((el) => el.textContent),
    modalShown: () =>
      container.querySelector('[data-modal-shown]')?.getAttribute('data-modal-shown'),
  };
}

const show = (modals: Modals, name: string) => modals.open((props) => h(Named, { ...props, name }));

describe('useModals', () => {
  it('shows a dialog over the page, and removes it when the function it returned closes it', async () => {
    const app = mount();
    await vi.waitFor(() => expect(app.modals()).toBeDefined());
    const close = show(app.modals(), 'modal-a');
    await vi.waitFor(() => expect(app.shown()).toEqual(['modal-aDone']));
    close();
    await vi.waitFor(() => expect(app.shown()).toEqual([]));
  });

  it("gives a dialog the client and the editors' host of the workspace whose page opened it, though it's drawn outside", async () => {
    const WORK = 'wsp_work' as WorkspaceId;
    const host: EditorHost = { onOpenUrl: () => {} };
    const api = createWorkspaceApi(WORK);
    let modals: Modals | undefined;
    const onModals = (next: Modals) => {
      modals = next;
    };
    const root = createRoot(document.createElement('div'));
    cleanups.push(() => root.unmount());
    root.render(
      h(ModalProvider, {
        children: h(WorkspaceApiContext.Provider, {
          value: api,
          children: h(EditorHostProvider, { host, children: h(Page, { onModals }) }),
        }),
      }),
    );
    await vi.waitFor(() => expect(modals).toBeDefined());
    let given: [WorkspaceApi, EditorHost] | undefined;
    function Reads() {
      const givenApi = useWorkspaceApi();
      const editorHost = useEditorHost({});
      useEffect(() => {
        given = [givenApi, editorHost];
      }, [givenApi, editorHost]);
      return null;
    }
    modals!.open(() => h(Reads));
    await vi.waitFor(() => expect(given?.[0]).toBe(api));
    expect(given?.[1]).toEqual(host);
  });

  it('removes a dialog that closes itself', async () => {
    const app = mount();
    await vi.waitFor(() => expect(app.modals()).toBeDefined());
    show(app.modals(), 'modal-a');
    await vi.waitFor(() => expect(app.shown()).toHaveLength(1));
    document.querySelector<HTMLButtonElement>('[data-testid="modal-a"] button')!.click();
    await vi.waitFor(() => expect(app.shown()).toEqual([]));
  });

  it('draws several, the last opened last, and closes each on its own', async () => {
    const app = mount();
    await vi.waitFor(() => expect(app.modals()).toBeDefined());
    const closeA = show(app.modals(), 'modal-a');
    show(app.modals(), 'modal-b');
    await vi.waitFor(() => expect(app.shown()).toEqual(['modal-aDone', 'modal-bDone']));
    closeA();
    await vi.waitFor(() => expect(app.shown()).toEqual(['modal-bDone']));
  });

  it('drops them all while closed (a switch), and none comes back after', async () => {
    const app = mount();
    await vi.waitFor(() => expect(app.modals()).toBeDefined());
    show(app.modals(), 'modal-a');
    await vi.waitFor(() => expect(app.shown()).toHaveLength(1));
    app.setClosed(true);
    await vi.waitFor(() => expect(app.shown()).toEqual([]));
    app.setClosed(false);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(app.shown()).toEqual([]);
  });
});

describe('useModalShown', () => {
  it('is true while a dialog is open, through a second one, and false once the last closes', async () => {
    const app = mount();
    await vi.waitFor(() => expect(app.modals()).toBeDefined());
    expect(app.modalShown()).toBe('false');
    const closeA = show(app.modals(), 'modal-a');
    await vi.waitFor(() => expect(app.modalShown()).toBe('true'));
    const closeB = show(app.modals(), 'modal-b');
    closeA();
    await vi.waitFor(() => expect(app.shown()).toEqual(['modal-bDone']));
    expect(app.modalShown()).toBe('true');
    closeB();
    await vi.waitFor(() => expect(app.modalShown()).toBe('false'));
  });

  it('is false while the provider is closed (a switch of workspace)', async () => {
    const app = mount();
    await vi.waitFor(() => expect(app.modals()).toBeDefined());
    show(app.modals(), 'modal-a');
    await vi.waitFor(() => expect(app.modalShown()).toBe('true'));
    app.setClosed(true);
    await vi.waitFor(() => expect(app.modalShown()).toBe('false'));
  });
});

// Focus when a dialog closes: it goes back to what had focus when it opened, while that is still
// on the page, and otherwise stays where it is. A dialog shown here has no trigger, so without
// this Base UI sends it to what had focus before some earlier popup opened.
describe('focus on close', () => {
  /** A page with a button, a "More" menu whose "Delete" opens a dialog, and the modals API. */
  function mountPage() {
    let modals: Modals | undefined;
    function FocusPage() {
      const current = useModals();
      useEffect(() => {
        modals = current;
      }, [current]);
      return h(
        'div',
        null,
        h('button', { onClick: () => show(current, 'modal-button') }, 'Open'),
        h(
          DropdownMenu,
          null,
          h(DropdownMenuTrigger, null, 'More'),
          h(
            DropdownMenuContent,
            null,
            h(DropdownMenuItem, { onClick: () => show(current, 'modal-menu') }, 'Delete'),
          ),
        ),
      );
    }
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(h(ModalProvider, { children: h(FocusPage) }));
    cleanups.push(() => {
      root.unmount();
      container.remove();
    });
    const button = (name: string) =>
      [...document.querySelectorAll('button')].find((b) => b.textContent === name)!;
    return { modals: () => modals!, button };
  }

  const pointer = (target: Element, type: string) =>
    target.dispatchEvent(
      new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        ...(type.startsWith('pointer') ? { pointerType: 'mouse', pointerId: 1 } : {}),
      }),
    );
  /** A press as a mouse makes it, which Base UI's menus listen for. */
  const press = (target: Element) => {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
      pointer(target, type);
  };
  const menuItem = (name: string) =>
    [...document.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent === name);

  const dialog = (name: string) => document.querySelector<HTMLElement>(`[data-testid="${name}"]`);
  const pressEscape = () =>
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );

  /** Waits for `name` to have focus inside it, presses Esc, and waits for it to go. */
  async function escapeFrom(name: string) {
    await vi.waitFor(() => expect(dialog(name)?.contains(document.activeElement)).toBe(true));
    pressEscape();
    await vi.waitFor(() => expect(dialog(name)).toBeNull());
  }

  /** Opens "More" and picks "Delete", which opens `modal-menu`. */
  async function deleteFromMenu(page: ReturnType<typeof mountPage>) {
    page.button('More').focus();
    press(page.button('More'));
    await vi.waitFor(() => expect(menuItem('Delete')).toBeDefined());
    press(menuItem('Delete')!);
  }

  it('returns to the button that opened it', async () => {
    const page = mountPage();
    await vi.waitFor(() => expect(page.modals()).toBeDefined());
    page.button('Open').focus();
    page.button('Open').click();
    await escapeFrom('modal-button');
    await vi.waitFor(() => expect(document.activeElement).toBe(page.button('Open')));
  });

  it('returns into the dialog it was opened from, while that one is open', async () => {
    const page = mountPage();
    await vi.waitFor(() => expect(page.modals()).toBeDefined());
    show(page.modals(), 'modal-outer');
    await vi.waitFor(() =>
      expect(dialog('modal-outer')?.contains(document.activeElement)).toBe(true),
    );
    const done = dialog('modal-outer')!.querySelector('button')!;
    done.focus();
    show(page.modals(), 'modal-inner');
    await escapeFrom('modal-inner');
    await vi.waitFor(() => expect(document.activeElement).toBe(done));
  });

  it('leaves focus alone when a menu item opened it (the item is gone)', async () => {
    const page = mountPage();
    await vi.waitFor(() => expect(page.modals()).toBeDefined());
    await deleteFromMenu(page);
    await escapeFrom('modal-menu');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus alone when the dialog it was opened from has closed', async () => {
    const page = mountPage();
    await vi.waitFor(() => expect(page.modals()).toBeDefined());
    page.button('Open').focus();
    const closeOuter = show(page.modals(), 'modal-outer');
    await vi.waitFor(() =>
      expect(dialog('modal-outer')?.contains(document.activeElement)).toBe(true),
    );
    // as ⌘K does for "New task": the outer one opens the next and closes
    dialog('modal-outer')!.querySelector('button')!.focus();
    show(page.modals(), 'modal-inner');
    closeOuter();
    await vi.waitFor(() => expect(dialog('modal-outer')).toBeNull());
    await escapeFrom('modal-inner');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus alone when nothing had it, not on a button an earlier menu came from', async () => {
    const page = mountPage();
    await vi.waitFor(() => expect(page.modals()).toBeDefined());
    // a menu opened and closed: Base UI remembers "More" for any popup after
    page.button('More').focus();
    press(page.button('More'));
    await vi.waitFor(() => expect(menuItem('Delete')).toBeDefined());
    pressEscape();
    await vi.waitFor(() => expect(menuItem('Delete')).toBeUndefined());
    // opened by a shortcut with nothing focused
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    show(page.modals(), 'modal-shortcut');
    await escapeFrom('modal-shortcut');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.activeElement).toBe(document.body);
  });
});
