import type { Editor } from '@tiptap/core';

interface Span {
  start: number;
  end: number;
}

// a table's box and its rows and columns, relative to the layer
interface Geometry {
  left: number;
  top: number;
  right: number;
  bottom: number;
  rows: Span[];
  cols: Span[];
}

export function measure(editor: Editor, tablePos: number, layer: HTMLElement): Geometry | null {
  const dom = editor.view.nodeDOM(tablePos);
  if (!(dom instanceof HTMLElement)) return null;
  const table = dom instanceof HTMLTableElement ? dom : dom.querySelector('table');
  if (!table || table.rows.length === 0) return null;
  const origin = layer.getBoundingClientRect();
  const box = table.getBoundingClientRect();
  const rows = Array.from(table.rows, (row) => {
    const r = row.getBoundingClientRect();
    return { start: r.top - origin.top, end: r.bottom - origin.top };
  });
  const cols = Array.from(table.rows[0].cells, (cell) => {
    const r = cell.getBoundingClientRect();
    return { start: r.left - origin.left, end: r.right - origin.left };
  });
  return {
    left: box.left - origin.left,
    top: box.top - origin.top,
    right: box.right - origin.left,
    bottom: box.bottom - origin.top,
    rows,
    cols,
  };
}

// the span `at` falls in, or the nearest
export function spanAt(spans: Span[], at: number): number {
  let index = 0;
  for (let i = 0; i < spans.length; i += 1) if (at >= spans[i].start) index = i;
  return index;
}

// the lines between spans, both outer edges included
export const linesOf = (spans: Span[]) => [spans[0].start, ...spans.map((span) => span.end)];

// the line nearest `at`, if within reach
export function nearestLine(spans: Span[], at: number): number | null {
  let best: number | null = null;
  let distance = INSERT_REACH;
  linesOf(spans).forEach((line, index) => {
    const d = Math.abs(line - at);
    if (d <= distance) {
      distance = d;
      best = index;
    }
  });
  return best;
}

// where a dragged column or row would land: the line before the span whose middle is past `at`
export function dropIndex(spans: Span[], at: number): number {
  let index = 0;
  spans.forEach((span, i) => {
    if (at > (span.start + span.end) / 2) index = i + 1;
  });
  return index;
}

// how near a line between two columns or rows the pointer must be for its +
export const INSERT_REACH = 10;
