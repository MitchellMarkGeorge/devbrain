import { Children, useEffect, type ReactNode, type RefObject } from 'react';
import styles from './TaskRow.module.css';

/**
 * The pills on one side of the title, each in a slot. Short of room, the slots narrow and the pills
 * keep their width, so each pill slides under the one after it: a stack, the last pill on top.
 * Stacking is the row's flex layout alone (TaskRow.module.css); nothing is measured for it.
 */
export function Pills({ children }: { children: ReactNode }) {
  const pills = Children.toArray(children);
  if (pills.length === 0) return null;
  return (
    <span className={styles.pills} data-pills="">
      {pills.map((pill, index) => (
        <span key={index} className={styles.slot}>
          {pill}
        </span>
      ))}
    </span>
  );
}

// the group of pills that is spread: pointed at, holding keyboard focus, or with its hover card open
const SPREAD_GROUP = '[data-pills]:is(:hover, :has(:focus-visible, [data-popup-open]))';

/**
 * Spreads a group of stacked pills while it is pointed at (or a pill in it has keyboard focus, or
 * its hover card is open): marks the row `data-spread` with the group's side (`title` or `side`),
 * which TaskRow.module.css lays out, and measures the title and every pill before and after, so
 * the stylesheet can animate each from the width it had (`--spread-from`) to the one it gets
 * (`--spread-to`) while it is marked `data-spreading`. The widths in between are a mix of two
 * layouts that both fit the row, so they fit it too, and the group grows steadily over where it
 * was: the pointer stays on it.
 *
 * All of it is set on the elements, not by a render: nothing React draws changes. The motion
 * itself (keyframes, duration, easing, none under reduced motion) is the stylesheet's.
 */
export function useSpreadPills(rowRef: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;

    const sync = () => {
      const group = row.querySelector(SPREAD_GROUP);
      const next = group ? (group.closest('[data-side]') ? 'side' : 'title') : undefined;
      if (next === row.dataset.spread) return;

      // the title and each pill's slot: every part of the row whose width the spread changes
      const parts = Array.from(row.querySelectorAll<HTMLElement>('[data-name], [data-pills] > *'));
      const widths = () => parts.map((part) => part.getBoundingClientRect().width);
      // as drawn now, mid-animation included, so a change of mind carries on from where it is
      const from = widths();
      if (next) row.dataset.spread = next;
      else delete row.dataset.spread;
      // drop any animation still running, so the new layout is measured settled; marking a part
      // again after this measurement starts its animation afresh
      for (const part of parts) part.removeAttribute('data-spreading');
      const to = widths();
      parts.forEach((part, index) => {
        if (Math.abs(from[index] - to[index]) < 0.5) return;
        part.style.setProperty('--spread-from', `${from[index]}px`);
        part.style.setProperty('--spread-to', `${to[index]}px`);
        part.setAttribute('data-spreading', '');
      });
    };
    // an animation over (or dropped): the part is the layout's again
    const settle = (event: AnimationEvent) => {
      if (event.target instanceof Element) event.target.removeAttribute('data-spreading');
    };

    const events = ['pointerover', 'pointerout', 'focusin', 'focusout'] as const;
    for (const event of events) row.addEventListener(event, sync);
    row.addEventListener('animationend', settle);
    // a hover card closing (the pointer was on the card, outside the row) is no event on the row
    const cards = new MutationObserver(sync);
    cards.observe(row, { subtree: true, attributeFilter: ['data-popup-open'] });
    return () => {
      for (const event of events) row.removeEventListener(event, sync);
      row.removeEventListener('animationend', settle);
      cards.disconnect();
    };
  }, [rowRef]);
}
