import { useCallback, useRef, useState } from 'react';
// FullCalendar's layout only; everything it looks like comes from the classes below

/**
 * A month week's height with `maxEvents` lines in each cell: 6px padding top and bottom, the 24px
 * date, the 20px lines 2px apart, and the "+N more" line. Six such weeks under the 32px weekday row
 * need ~760px; a shorter view (a 640px window) fits fewer lines a cell instead of scrolling.
 */
const monthWeekHeight = (lines: number) => 12 + 24 + lines * 22 + 20;

const MONTH_WEEKS = 6;

const WEEKDAY_ROW = 32;

/**
 * Whether six month weeks of `maxEvents` lines each fit the view's height, measured as the view
 * resizes. Assumed to fit until measured (and where there is no ResizeObserver).
 */
export function useMonthFits(maxEvents: number) {
  const [height, setHeight] = useState<number | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((element: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!element || typeof ResizeObserver === 'undefined') return;
    observer.current = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height));
    observer.current.observe(element);
  }, []);
  const fits = height === null || height >= WEEKDAY_ROW + MONTH_WEEKS * monthWeekHeight(maxEvents);
  return [ref, fits] as const;
}
