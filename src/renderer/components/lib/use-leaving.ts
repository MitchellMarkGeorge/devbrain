import { useLayoutEffect, useRef, type RefObject, type TransitionEvent } from 'react';
import { rowWithFocus } from './selection';

// whether motion is off: the tokens' durations are 0ms under reduced motion (the system's, or
// `data-motion='reduce'`), and unset where no stylesheet is loaded (a test's document)
export function motionIsOff(): boolean {
  const medium = getComputedStyle(document.documentElement).getPropertyValue('--duration-medium');
  return !(parseFloat(medium) > 0);
}

/**
 * Calls `onLeft` once a row that is `leaving` has closed up. The closing is a CSS transition of
 * the row's height (its stylesheet's `[data-leaving]`), so `onLeft` follows its `transitionend`:
 * spread the handler returned onto the row. Where no transition will run, `onLeft` is called at
 * once: motion is off, or the row was drawn already leaving (scrolled back into view mid-way).
 * A row that stops leaving before it has closed (an undo) opens again from where it is, and
 * `onLeft` is not called.
 */
export function useLeaving(leaving: boolean | undefined, onLeft: (() => void) | undefined) {
  const drawn = useRef(false);
  const left = useRef(onLeft);
  useLayoutEffect(() => {
    left.current = onLeft;
  });
  useLayoutEffect(() => {
    const wasDrawn = drawn.current;
    drawn.current = true;
    if (leaving && (!wasDrawn || motionIsOff())) left.current?.();
  }, [leaving]);
  return (event: TransitionEvent<HTMLElement>) => {
    if (leaving && event.target === event.currentTarget && event.propertyName === 'height') {
      onLeft?.();
    }
  };
}

// whether focus is nowhere: on the window's body, as after the element that held it went
const focusIsNowhere = () =>
  document.activeElement === null || document.activeElement === document.body;

// a popup opened from a row (its status menu, its right-click menu, a confirmation), which gives
// focus back to the row when it closes
const POPUP = '[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"]';

/**
 * A list's part in a row leaving: focus never falls off the list with the row. A leaving row is
 * `inert`, so focus left on it, or handed back to it, would fall to the window's body, where the
 * list's keys and a screen reader lose it. Focus goes on to the nearest row that stays instead,
 * the next one or else the one before:
 *
 * - when the row that holds focus starts to leave (the row, or a control in it, as after a
 *   status picked from the keyboard);
 * - when the list's `current` row (the one focus was last put on) starts to leave while focus is
 *   in a popup opened from it, or nowhere. A status picked with the pointer leaves focus in the
 *   menu as the row starts to leave; the menu then closes and can't give focus back to an inert
 *   row. So the list waits for focus to come out of the popup, and takes it if it lands nowhere.
 *
 * Focus anywhere else (a field, another row) is left alone. `ids` are the list's rows in order,
 * `rows` its drawn rows by id, and `focus` puts focus on one.
 */
export function useFocusOffLeavingRow(
  leaving: readonly string[] | undefined,
  ids: readonly string[],
  rows: RefObject<ReadonlyMap<string, Element>>,
  focus: (id: string) => void,
  current?: string,
) {
  const latest = useRef({ ids, focus, current });
  useLayoutEffect(() => {
    latest.current = { ids, focus, current };
  });
  const key = leaving?.join(' ') ?? '';
  useLayoutEffect(() => {
    if (key === '') return;
    const going = new Set(key.split(' '));
    // puts focus on the nearest row to `from` that stays
    const moveOn = (from: string) => {
      const { ids: listed, focus: focusRow } = latest.current;
      const at = listed.indexOf(from);
      const stays = (id: string) => !going.has(id);
      const before = listed.slice(0, Math.max(at, 0)).reverse();
      const next = listed.slice(at + 1).find(stays) ?? before.find(stays);
      if (next !== undefined) focusRow(next);
    };
    const held = rows.current ? rowWithFocus(rows.current) : undefined;
    if (held !== undefined) {
      if (going.has(held)) moveOn(held);
      return;
    }
    // focus is in no row. Only the row focus was last put on has a claim to it
    const row = latest.current.current;
    if (row === undefined || !going.has(row)) return;
    if (focusIsNowhere()) {
      moveOn(row);
      return;
    }
    if (!document.activeElement?.closest(POPUP)) return;
    // in a popup opened from the row: once focus leaves it for nowhere, it is the list's
    const onFocusOut = () =>
      setTimeout(() => {
        if (!focusIsNowhere()) return;
        document.removeEventListener('focusout', onFocusOut);
        moveOn(row);
      });
    document.addEventListener('focusout', onFocusOut);
    return () => document.removeEventListener('focusout', onFocusOut);
  }, [key, rows]);
}
