import { useLayoutEffect, useRef, type TransitionEvent } from 'react';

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
