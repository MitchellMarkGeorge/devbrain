import { SIZE } from '@renderer/styles/tokens';
import type { PageSize, WindowSize } from './context';

/** The window's size range at a width: `breakpoint-medium` and `breakpoint-wide`. */
export function windowSizeFor(width: number): WindowSize {
  if (width < SIZE['breakpoint-medium']) return 'compact';
  if (width < SIZE['breakpoint-wide']) return 'medium';
  return 'wide';
}

/** The page's size range at the page panel's width: `page-wide`. */
export function pageSizeFor(width: number): PageSize {
  return width < SIZE['page-wide'] ? 'narrow' : 'wide';
}

/**
 * How long the pointer rests on the sidebar toggle or the window's left edge before the drawer
 * peeks out (so a passing pointer doesn't open it), and how long it may be away from the drawer
 * before it closes again.
 */
export const PEEK_OPEN_DELAY = 200;
export const PEEK_CLOSE_DELAY = 300;
