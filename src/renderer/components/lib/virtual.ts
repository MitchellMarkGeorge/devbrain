import { useEffect, useRef, type RefObject } from 'react';
import {
  useVirtualizer,
  type Range,
  type VirtualItem,
  type Virtualizer,
} from '@tanstack/react-virtual';

export interface VirtualListOptions {
  /** the list's own scrolling element: the rows are virtualized against it */
  scrollerRef: RefObject<HTMLElement | null>;
  count: number;
  estimateSize: (index: number) => number;
  /** the space between rows, which the list draws as its CSS `gap` (0 by default) */
  gap?: number;
  getItemKey?: (index: number) => string | number;
  /** rows drawn beyond the visible ones, above and below (about 10) */
  overscan?: number;
  rangeExtractor?: (range: Range) => number[];
  /**
   * space at the top of the scroller that something sticky covers (a stuck group heading):
   * `scrollToIndex` brings a row in below it, not under it (0 by default)
   */
  scrollPaddingStart?: number;
  /**
   * space after the last row, inside the scroller (0 by default): a list that fills a page ends
   * this far above its foot once scrolled to the end, and a row brought into view keeps clear of it
   */
  paddingEnd?: number;
  /** called when the last rendered row comes within `endReachedThreshold` of the end */
  onEndReached?: () => void;
  /** rows from the end at which `onEndReached` fires (default 20) */
  endReachedThreshold?: number;
}

/**
 * TanStack Virtual's `useVirtualizer` on a list that is its own scroller, plus `onEndReached`:
 * it fires once the last rendered row comes within `endReachedThreshold` of the end, once for
 * each length of the list, which is where a page calls `fetchNextPage()`.
 *
 * The list draws its rows in normal flow, not positioned: a box `getTotalSize()` tall (so the
 * scrollbar is the whole list's), padded at the top by the first drawn row's `start`
 * (`paddingBefore`), then the drawn rows one after another in index order.
 */
export function useVirtualList({
  scrollerRef,
  count,
  estimateSize,
  gap = 0,
  getItemKey,
  overscan = 10,
  rangeExtractor,
  scrollPaddingStart = 0,
  paddingEnd = 0,
  onEndReached,
  endReachedThreshold = 20,
}: VirtualListOptions): Virtualizer<HTMLElement, Element> {
  // The React Compiler can't memoize useVirtualizer: its result changes as the list scrolls without
  // React seeing a new value. This repo doesn't use the compiler; if it ever does, it will skip
  // this hook, which is the safe outcome, so the rule's warning tells us nothing here.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer<HTMLElement, Element>({
    count,
    estimateSize,
    gap,
    getItemKey,
    overscan,
    rangeExtractor,
    scrollPaddingStart,
    paddingEnd,
    scrollPaddingEnd: paddingEnd,
    getScrollElement: () => scrollerRef.current,
  });

  // Ask for more once the last drawn row is within the threshold of the end. A page's callback
  // changes every render, so the latest one is kept in a ref rather than re-running the check for
  // it. It is asked once per length of the list: scrolling about near the end asks no more, and
  // asks again once the next page has made the list longer.
  const items = virtualizer.getVirtualItems();
  const last = items.length ? items[items.length - 1].index : -1;
  const askedAt = useRef(-1);
  const onEnd = useRef(onEndReached);
  useEffect(() => {
    onEnd.current = onEndReached;
  });
  useEffect(() => {
    if (!onEnd.current || count === 0 || last < 0) return;
    if (last >= count - 1 - endReachedThreshold && askedAt.current !== count) {
      askedAt.current = count;
      onEnd.current();
    }
  }, [last, count, endReachedThreshold]);

  return virtualizer;
}

/**
 * The space above the drawn rows, so each sits where its offset says while the rows flow: the
 * first drawn row's start, less the height of any row drawn ahead of it out of order (a sticky
 * heading kept from further up).
 */
export function paddingBefore(items: readonly VirtualItem[]): number {
  if (items.length === 0) return 0;
  let index = 0;
  let ahead = 0;
  while (index + 1 < items.length && items[index + 1].index !== items[index].index + 1) {
    ahead += items[index].size;
    index += 1;
  }
  return Math.max(0, items[index].start - ahead);
}

/**
 * How far a drawn heading's group goes on below where the heading sits in the flow: what a
 * `StickyHeading` has to stick within. `position` is the heading's place among the drawn `items`,
 * and `all` every item of the list, drawn or not (the virtualizer's `measurementsCache`). A heading
 * kept from further up sits just above the first drawn row, so its runway starts there.
 */
export function headingRunway(
  items: readonly VirtualItem[],
  position: number,
  headingIndexes: readonly number[],
  all: readonly VirtualItem[],
): number {
  const heading = items[position];
  const next = headingIndexes.find((index) => index > heading.index);
  const end = next === undefined ? all[all.length - 1]?.end : all[next]?.start;
  return Math.max(0, (end ?? heading.end) - (items[position + 1]?.start ?? heading.end));
}
