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

/**
 * A list's part in a row leaving: when the row that holds focus (the row, or a control in it,
 * such as the status button a pick returns focus to) starts to leave, focus goes on to the
 * nearest row that stays, the next one or else the one before. A leaving row is `inert`, so focus
 * left on it would fall to the window's body, where the list's keys and a screen reader lose it.
 *
 * `ids` are the list's rows in order, `rows` its drawn rows by id, and `focus` puts focus on one.
 */
export function useFocusOffLeavingRow(
  leaving: readonly string[] | undefined,
  ids: readonly string[],
  rows: RefObject<ReadonlyMap<string, Element>>,
  focus: (id: string) => void,
) {
  const latest = useRef({ ids, focus });
  useLayoutEffect(() => {
    latest.current = { ids, focus };
  });
  const key = leaving?.join(' ') ?? '';
  useLayoutEffect(() => {
    if (key === '') return;
    const going = new Set(key.split(' '));
    const held = rows.current ? rowWithFocus(rows.current) : undefined;
    if (held === undefined || !going.has(held)) return;
    const { ids: listed, focus: focusRow } = latest.current;
    const at = listed.indexOf(held);
    const stays = (id: string) => !going.has(id);
    const before = listed.slice(0, Math.max(at, 0)).reverse();
    const next = listed.slice(at + 1).find(stays) ?? before.find(stays);
    if (next !== undefined) focusRow(next);
  }, [key, rows]);
}
