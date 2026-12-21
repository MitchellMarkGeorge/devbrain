import { SIZE, SPACING } from '@renderer/styles/tokens';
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
 * The page panel's width once the sheet's column has finished moving: the panels' width, less the
 * column (the sheet and its 8px gap) while a sheet is docked. The shell sizes the page by this, not
 * by the panel's width as it slides, so the page changes layout once, as the sheet starts to open
 * or close, and not partway through.
 */
export function pageWidthBeside(panelsWidth: number, sheetDocked: boolean): number {
  return sheetDocked ? panelsWidth - SIZE['sheet-width'] - SPACING['space-2'] : panelsWidth;
}

/**
 * How long the pointer rests on the sidebar toggle or the window's left edge before the drawer
 * peeks out (so a passing pointer doesn't open it), and how long it may be away from the drawer
 * before it closes again.
 */
export const PEEK_OPEN_DELAY = 200;
export const PEEK_CLOSE_DELAY = 300;
