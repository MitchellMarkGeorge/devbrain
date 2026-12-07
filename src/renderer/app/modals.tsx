import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

// Dialogs shown from anywhere: a component asks for one with `useModals().open(render)` instead
// of keeping its open state and rendering it where it is, or passing a callback up to whoever
// does. The root layout (app/Root.tsx) holds them, inside the router, the query client and
// the toasts, so a dialog can navigate, query and toast like any page.

/**
 * What a dialog shown with `open` gets: spread them onto `Dialog` or `AlertDialog`
 * (`<Dialog {...props}>`). `onOpenChange(false)` closes it; it is removed once its closing
 * animation has finished (`onOpenChangeComplete`). `finalFocus` says where focus goes then.
 */
export interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenChangeComplete: (open: boolean) => void;
  /** the element focus returns to on close, or `false` to leave it where it is */
  finalFocus: () => HTMLElement | false;
}

export interface Modals {
  /** Shows the dialog `render` returns, over the page. Returns the function that closes it. */
  open(render: (props: ModalProps) => ReactNode): () => void;
}

interface Modal {
  id: number;
  open: boolean;
  render: (props: ModalProps) => ReactNode;
  /** where focus returns when it closes, worked out then; null for nowhere */
  returnFocus: () => HTMLElement | null;
}

const ModalsContext = createContext<Modals | null>(null);
// whether a dialog is open: its own context, so a component that only opens dialogs (useModals)
// doesn't render again as they come and go
const ModalShownContext = createContext(false);

let nextId = 0;

// Where focus goes when a dialog closes. A dialog shown here has no trigger, so Base UI would
// return focus to what had focus when it opened, or else, when that is gone (a menu item, the
// ⌘K list), to whatever was focused before some earlier popup opened: anywhere on the page.
// Instead it goes back to what opened the dialog, taken when `open` is called:
// - the focused element, while it is still on the page (a button, a field in another dialog);
// - else, when that was in a menu or popover, the button that opened it (the "…" of a row);
// - else, when that was in a dialog shown here (⌘K opening "New task"), where that one's focus
//   would have gone;
// - else nowhere: focus stays where the dialog leaves it, rather than jumping somewhere unrelated.

const POPUP = '[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"]';

const focusable = (element: Element | null): element is HTMLElement =>
  element instanceof HTMLElement && element.isConnected && element !== element.ownerDocument.body;

/** The element that opened the menu or popover `element` is in, if it says so. */
function triggerOf(element: Element): HTMLElement | null {
  const popup = element.closest(POPUP);
  if (!popup?.id) return null;
  const trigger = popup.ownerDocument.querySelector(`[aria-controls="${CSS.escape(popup.id)}"]`);
  return trigger instanceof HTMLElement && !popup.contains(trigger) ? trigger : null;
}

/** Where focus returns once a dialog opened now closes, the open dialogs being `shown`. */
function returnFocusFor(shown: readonly Modal[]): Modal['returnFocus'] {
  const origin = document.activeElement;
  if (!focusable(origin)) return () => null;
  const trigger = triggerOf(origin);
  // the dialog it was in: the last opened that is still open (one shown here has no trigger)
  const outer =
    !trigger && origin.closest(POPUP) ? [...shown].reverse().find((m) => m.open) : undefined;
  return () => {
    if (focusable(origin)) return origin;
    if (focusable(trigger)) return trigger;
    return outer?.returnFocus() ?? null;
  };
}

// closes one (it stays drawn while its closing animation runs), and removes it once that's done
const closing = (id: number) => (current: Modal[]) =>
  current.map((modal) => (modal.id === id ? { ...modal, open: false } : modal));
const removing = (id: number) => (current: Modal[]) => current.filter((modal) => modal.id !== id);

/**
 * Holds the dialogs shown with `useModals`, drawn after `children`, the last opened on top.
 * `closed` drops them all and shows none while it is true (a switch of workspace: the splash is
 * all the window shows).
 */
export function ModalProvider({
  closed = false,
  children,
}: {
  closed?: boolean;
  children: ReactNode;
}) {
  const [modals, setModals] = useState<Modal[]>([]);
  // what is shown, for `open` to read without depending on it (it stays one function)
  const modalsRef = useRef(modals);
  useLayoutEffect(() => {
    modalsRef.current = modals;
  });
  // dropped as the switch starts, in this render: none comes back after it
  if (closed && modals.length > 0) setModals([]);

  const open = useCallback((render: Modal['render']) => {
    const id = ++nextId;
    const returnFocus = returnFocusFor(modalsRef.current);
    setModals((current) => [...current, { id, open: true, render, returnFocus }]);
    return () => setModals(closing(id));
  }, []);
  const modalsApi = useMemo(() => ({ open }), [open]);
  const shown = !closed && modals.some((modal) => modal.open);

  return (
    <ModalsContext.Provider value={modalsApi}>
      <ModalShownContext.Provider value={shown}>{children}</ModalShownContext.Provider>
      {!closed &&
        modals.map((modal) => (
          <Fragment key={modal.id}>
            {modal.render({
              open: modal.open,
              onOpenChange: (isOpen) => {
                if (!isOpen) setModals(closing(modal.id));
              },
              onOpenChangeComplete: (isOpen) => {
                if (!isOpen) setModals(removing(modal.id));
              },
              finalFocus: () => modal.returnFocus() ?? false,
            })}
          </Fragment>
        ))}
    </ModalsContext.Provider>
  );
}

/** Shows dialogs over the page: `useModals().open((props) => <MyDialog {...props} />)`. */
export function useModals(): Modals {
  const modals = useContext(ModalsContext);
  if (modals === null) throw new Error('useModals needs a ModalProvider (the root layout has one)');
  return modals;
}

/**
 * Whether a dialog shown with `useModals` is open (from when it opens until it starts closing).
 * The workspace layout closes the sidebar's drawer when one opens.
 */
export function useModalShown(): boolean {
  return useContext(ModalShownContext);
}
