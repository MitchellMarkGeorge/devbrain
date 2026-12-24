import type { Editor } from '@tiptap/core';
import type { Rect } from '@tiptap/pm/tables';
import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { DropdownMenu } from '@renderer/components/ui/DropdownMenu';
import {
  TableAddButton,
  TableHandle,
  TableInsertButton,
  type TableAxis,
} from '@renderer/components/editor/TableHandle';
import { TableCellToolbar, TableToolbar } from '@renderer/components/editor/TableToolbar';
import { toast } from '@renderer/components/ui/Toast';
import { setTableDanger } from './extensions/table-controls';
import * as tables from './table-commands';
import styles from './TableControls.module.css';
import { dropIndex, linesOf, measure, nearestLine, spanAt, INSERT_REACH } from './table-geometry';
import { TableMenuFor, alignValue, commonAlign, MenuState } from './TableMenuFor';

/**
 * The controls around a table while you work in it, drawn over the editor (a layer the size of
 * the editor, so they scroll with it). The table is the one under the pointer, or the one the
 * caret is in while the editor has focus.
 *
 * - A `TableHandle` on the edge of the column and the row under the pointer (or the caret).
 *   Clicking it selects the column or row and opens its `TableMenu`; dragging it moves the column
 *   or row, a blue line showing where it lands.
 * - Near the line between two columns (above the table) or rows (left of it), a
 *   `TableInsertButton` inserts one there.
 * - The `TableAddButton` bars under and beside the table add a row or column at the end.
 * - The `TableToolbar` under its bottom right corner, clear of the add bar: Header row, the size,
 *   Copy as Markdown, Delete table. Not while text is selected, when the format toolbar is up.
 * - A block of cells selected by dragging gets the `TableCellToolbar` over it (under it when it
 *   starts at the first row).
 *
 * `minimal` (a compact dialog's editor, with no room around the table) draws only the two
 * handles, centred on the table's edges so they stay within it, and the cells' bar: no "+", add
 * bars or table toolbar. The handles' menus still insert, move and delete columns and rows.
 *
 * Deletes tint what they would remove while pointed at (`setTableDanger`), and say what they did
 * in a toast with Undo. Everything they do is one undo step (table-commands.ts).
 */

interface Hover {
  tablePos: number;
  row: number;
  col: number;
  // the line between two columns or rows the pointer is near, outside the table
  insert: { axis: TableAxis; index: number } | null;
}

interface Drag {
  axis: TableAxis;
  tablePos: number;
  from: number;
  to: number;
  x: number;
  y: number;
  moved: boolean;
}

// how far around a table the pointer still counts as over it: the handles' and +'s strip on the
// left and above, the add bars right and under, the toolbar under the add bar
const ZONE = { left: 30, top: 28, right: 28, bottom: 56 };
// how far the pointer moves on a handle before a press is a drag
const DRAG_THRESHOLD = 4;

/**
 * Whether the pointer, over `target`, is over the editor whose controls are drawn in `layer`: on
 * its text or its controls (inside the editor's area, the layer's parent), or on the page around
 * them (an element holding that area), where the handles and + sit. Anything else under it, such
 * as a dialog, a sheet or a menu, is drawn over the editor and covers it.
 */
function reaches(layer: HTMLElement, target: EventTarget | null): boolean {
  const area = layer.parentElement;
  if (!area || !(target instanceof Node)) return false;
  return area.contains(target) || target.contains(area);
}

const sameHover = (a: Hover | null, b: Hover | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.tablePos === b.tablePos &&
    a.row === b.row &&
    a.col === b.col &&
    a.insert?.axis === b.insert?.axis &&
    a.insert?.index === b.insert?.index);

export const at = (left: number, top: number, extra?: CSSProperties): CSSProperties => ({
  left,
  top,
  ...extra,
});

export function TableControls({ editor, minimal = false }: { editor: Editor; minimal?: boolean }) {
  // how far out of the table its handles are drawn: on its edge when minimal
  const handleOut = minimal ? 7 : 18;
  // the layer, as state: what is drawn is measured from it
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [hover, setHover] = useState<Hover | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [insertLine, setInsertLine] = useState(false);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const columnHandle = useRef<HTMLButtonElement>(null);
  const rowHandle = useRef<HTMLButtonElement>(null);
  const acted = useRef(false);

  // the table and cell under the pointer, from its last position
  const findHover = useCallback((): Hover | null => {
    const point = pointer.current;
    if (!point || !host || editor.isDestroyed) return null;
    const origin = host.getBoundingClientRect();
    const x = point.x - origin.left;
    const y = point.y - origin.top;
    let found: Hover | null = null;
    editor.state.doc.descendants((node, pos) => {
      if (found) return false;
      if (node.type.spec.tableRole !== 'table') return true;
      const dom = editor.view.nodeDOM(pos);
      if (!(dom instanceof HTMLElement)) return false;
      const box = dom.getBoundingClientRect();
      if (
        point.x < box.left - ZONE.left ||
        point.x > box.right + ZONE.right ||
        point.y < box.top - ZONE.top ||
        point.y > box.bottom + ZONE.bottom
      ) {
        return false;
      }
      const geometry = measure(editor, pos, host);
      if (
        geometry &&
        x >= geometry.left - ZONE.left &&
        x <= geometry.right + ZONE.right &&
        y >= geometry.top - ZONE.top &&
        y <= geometry.bottom + ZONE.bottom
      ) {
        let insert: Hover['insert'] = null;
        const info = tables.tableAt(editor.state.doc, pos);
        const inTopStrip = y < geometry.top && y >= geometry.top - 24;
        const inLeftStrip = x < geometry.left && x >= geometry.left - 26;
        if (inTopStrip && x >= geometry.left - INSERT_REACH && x <= geometry.right + INSERT_REACH) {
          const index = nearestLine(geometry.cols, x);
          if (index !== null) insert = { axis: 'column', index };
        } else if (inLeftStrip && y >= geometry.top - INSERT_REACH) {
          const index = nearestLine(geometry.rows, y);
          // nothing goes above the header row
          if (index !== null && !(info?.hasHeader && index === 0)) insert = { axis: 'row', index };
        }
        found = {
          tablePos: pos,
          row: spanAt(geometry.rows, y),
          col: spanAt(geometry.cols, x),
          insert,
        };
      }
      return false;
    });
    return found;
  }, [editor, host]);

  const updateHover = useCallback(() => {
    const next = findHover();
    setHover((current) => (sameHover(current, next) ? current : next));
  }, [findHover]);

  // the pointer anywhere: the controls sit outside the editor's text, so leaving it isn't leaving
  // the table. Only where nothing covers the page, though: findHover goes by position alone, so the
  // pointer over a dialog, sheet, menu or toast drawn above the table is not over the table.
  useEffect(() => {
    let frame = 0;
    const onMove = (event: PointerEvent) => {
      pointer.current =
        host && reaches(host, event.target) ? { x: event.clientX, y: event.clientY } : null;
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          updateHover();
        });
      }
    };
    const onLeave = () => {
      pointer.current = null;
      updateHover();
    };
    document.addEventListener('pointermove', onMove);
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, [host, updateHover]);

  // an edit, a new selection, focus or a new size moves or changes the table
  useEffect(() => {
    const onChange = () => {
      updateHover();
      redraw();
    };
    editor.on('transaction', onChange);
    editor.on('focus', onChange);
    editor.on('blur', onChange);
    const observer = new ResizeObserver(onChange);
    observer.observe(editor.view.dom);
    window.addEventListener('resize', onChange);
    return () => {
      editor.off('transaction', onChange);
      editor.off('focus', onChange);
      editor.off('blur', onChange);
      observer.disconnect();
      window.removeEventListener('resize', onChange);
    };
  }, [editor, updateHover]);

  // the tint goes with the controls
  useEffect(() => () => setTableDanger(editor, null), [editor]);

  const { state } = editor;
  const caretTable = editor.isFocused ? tables.tableAround(state) : null;
  const tablePos = menu?.tablePos ?? drag?.tablePos ?? hover?.tablePos ?? caretTable?.pos ?? null;
  const info = tablePos !== null ? tables.tableAt(state.doc, tablePos) : null;
  const geometry = info && host ? measure(editor, info.pos, host) : null;

  // ---------- what the controls do ----------

  const refocus = () => requestAnimationFrame(() => editor.isDestroyed || editor.view.focus());

  const deleted = (title: string) => {
    const doc = editor.state.doc;
    toast({
      title,
      action: {
        label: 'Undo',
        // the editor's own undo key, which takes back the same change
        keys: '⌘Z',
        // only while nothing else has changed, so Undo takes back this and nothing more
        onClick: () => {
          if (!editor.isDestroyed && editor.state.doc === doc) editor.commands.undo();
        },
      },
    });
  };

  const preview = (danger: { tablePos: number; rect: Rect } | null) =>
    setTableDanger(editor, danger);

  const openMenu = (axis: TableAxis, index: number) => {
    if (!info) return;
    acted.current = false;
    const selection = editor.state.selection;
    tables.selectLine(editor, info.pos, axis, index);
    setMenu({ axis, tablePos: info.pos, index, selection, doc: editor.state.doc });
  };

  // `refocusEditor` false when it closed on a press elsewhere, which takes the focus where it was
  const closeMenu = (refocusEditor: boolean) => {
    setTableDanger(editor, null);
    // closed having done nothing: the selection goes back to where it was
    if (menu && !acted.current && !editor.isDestroyed) {
      const { selection, doc } = menu;
      const { state: now } = editor;
      if (now.doc.eq(doc)) {
        const restored = selection.map(now.doc, now.tr.mapping);
        editor.view.dispatch(now.tr.setSelection(restored));
      }
    }
    setMenu(null);
    if (refocusEditor) refocus();
  };

  const act = (run: () => void) => () => {
    acted.current = true;
    setTableDanger(editor, null);
    run();
    refocus();
  };

  // ---------- handles: click for the menu, drag to move ----------

  const onHandleDown = (axis: TableAxis, index: number) => (event: ReactPointerEvent) => {
    if (event.button !== 0 || !info) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({
      axis,
      tablePos: info.pos,
      from: index,
      to: index,
      x: event.clientX,
      y: event.clientY,
      moved: false,
    });
  };

  const onHandleMove = (event: ReactPointerEvent) => {
    if (!drag || !host || !info) return;
    const moved =
      drag.moved || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > DRAG_THRESHOLD;
    // the header row stays first
    if (!moved || (drag.axis === 'row' && info.hasHeader && drag.from === 0)) return;
    const g = measure(editor, info.pos, host);
    if (!g) return;
    const origin = host.getBoundingClientRect();
    let to =
      drag.axis === 'column'
        ? dropIndex(g.cols, event.clientX - origin.left)
        : dropIndex(g.rows, event.clientY - origin.top);
    if (drag.axis === 'row' && info.hasHeader) to = Math.max(1, to);
    if (moved !== drag.moved || to !== drag.to) setDrag({ ...drag, moved, to });
  };

  const onHandleUp = () => {
    const done = drag;
    setDrag(null);
    if (!done || !info) return;
    if (!done.moved) {
      openMenu(done.axis, done.from);
      return;
    }
    // `to` is a line between spans; the index the span ends up at counts it once taken out
    const target = done.to > done.from ? done.to - 1 : done.to;
    if (target === done.from) return;
    if (done.axis === 'column') tables.moveColumn(editor, info.pos, done.from, target, 0);
    else tables.moveRow(editor, info.pos, done.from, target, 0);
    refocus();
  };

  if (!info || !geometry || !host) {
    return <div ref={setHost} className={styles.layer} />;
  }

  // ---------- what to draw ----------

  const hovered = hover?.tablePos === info.pos;
  const caret = caretTable?.pos === info.pos ? tables.selectedCell(state, info) : null;
  const cellRect = tables.selectedRect(state, info);
  const textSelected = !state.selection.empty && !cellRect;
  const lineSelected =
    cellRect &&
    ((cellRect.left === 0 && cellRect.right === info.cols) ||
      (cellRect.top === 0 && cellRect.bottom === info.rows));

  const handleCol =
    menu?.axis === 'column'
      ? menu.index
      : drag?.axis === 'column'
        ? drag.from
        : hovered && hover
          ? hover.col
          : caret?.col;
  const handleRow =
    menu?.axis === 'row'
      ? menu.index
      : drag?.axis === 'row'
        ? drag.from
        : hovered && hover
          ? hover.row
          : caret?.row;
  const showColumnHandle =
    handleCol !== undefined &&
    handleCol < info.cols &&
    menu?.axis !== 'row' &&
    drag?.axis !== 'row';
  const showRowHandle =
    handleRow !== undefined &&
    handleRow < info.rows &&
    menu?.axis !== 'column' &&
    drag?.axis !== 'column';
  const width = geometry.right - geometry.left;
  const height = geometry.bottom - geometry.top;
  const insert = hovered && !menu && !drag && !minimal ? hover.insert : null;
  const insertAt = insert
    ? linesOf(insert.axis === 'column' ? geometry.cols : geometry.rows)[insert.index]
    : 0;
  const dropAt =
    drag?.moved && !(drag.axis === 'row' && info.hasHeader && drag.from === 0)
      ? linesOf(drag.axis === 'column' ? geometry.cols : geometry.rows)[drag.to]
      : null;
  const whole: Rect = { left: 0, top: 0, right: info.cols, bottom: info.rows };

  // the menu's column or row
  const menuInfo = menu && menu.tablePos === info.pos ? menu : null;
  const menuLine = (index: number, axis: TableAxis): Rect =>
    axis === 'column'
      ? { left: index, right: index + 1, top: 0, bottom: info.rows }
      : { left: 0, right: info.cols, top: index, bottom: index + 1 };

  return (
    <div ref={setHost} className={styles.layer}>
      {showColumnHandle && (
        <TableHandle
          ref={columnHandle}
          axis="column"
          active={menuInfo?.axis === 'column' || (drag?.axis === 'column' && drag.moved)}
          className={styles.control}
          style={at(
            (geometry.cols[handleCol].start + geometry.cols[handleCol].end) / 2 - 12,
            geometry.top - handleOut,
          )}
          onPointerDown={onHandleDown('column', handleCol)}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleUp}
          onPointerCancel={() => setDrag(null)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openMenu('column', handleCol);
            }
          }}
        />
      )}
      {showRowHandle && (
        <TableHandle
          ref={rowHandle}
          axis="row"
          active={menuInfo?.axis === 'row' || (drag?.axis === 'row' && drag.moved)}
          className={styles.control}
          style={at(
            geometry.left - handleOut,
            (geometry.rows[handleRow].start + geometry.rows[handleRow].end) / 2 - 12,
          )}
          onPointerDown={onHandleDown('row', handleRow)}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleUp}
          onPointerCancel={() => setDrag(null)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openMenu('row', handleRow);
            }
          }}
        />
      )}

      {insert && (
        <TableInsertButton
          axis={insert.axis}
          className={styles.control}
          style={
            insert.axis === 'column'
              ? at(insertAt - 8, geometry.top - 20)
              : at(geometry.left - 22, insertAt - 8)
          }
          onPointerEnter={() => setInsertLine(true)}
          onPointerLeave={() => setInsertLine(false)}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setInsertLine(false);
            if (insert.axis === 'column') tables.insertColumn(editor, info.pos, insert.index, 0);
            else tables.insertRow(editor, info.pos, insert.index, hover?.col ?? 0);
            refocus();
          }}
        />
      )}
      {insert && insertLine && (
        <div
          className={styles.line}
          style={
            insert.axis === 'column'
              ? at(insertAt - 1, geometry.top, { width: 2, height })
              : at(geometry.left, insertAt - 1, { width, height: 2 })
          }
        />
      )}
      {dropAt !== null && drag && (
        <div
          className={styles.line}
          style={
            drag.axis === 'column'
              ? at(dropAt - 1, geometry.top, { width: 2, height })
              : at(geometry.left, dropAt - 1, { width, height: 2 })
          }
        />
      )}

      {hovered && !drag && !minimal && (
        <>
          <TableAddButton
            axis="row"
            className={styles.control}
            style={at(geometry.left, geometry.bottom + 1, { width })}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              tables.insertRow(editor, info.pos, info.rows, 0);
              refocus();
            }}
          />
          <TableAddButton
            axis="column"
            className={styles.control}
            style={at(geometry.right + 5, geometry.top, { height })}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              tables.insertColumn(editor, info.pos, info.cols, 0);
              refocus();
            }}
          />
        </>
      )}

      {(hovered || caret || menuInfo) && !textSelected && !drag && !minimal && (
        // under the table, at its right end, clear of the add bar: above, it covered what sits
        // over the table (a page's or dialog's properties, when the table is the first block)
        <div className={styles.toolbar} style={at(geometry.right, geometry.bottom + 15)}>
          <TableToolbar
            headerRow={info.hasHeader}
            rows={info.rows}
            cols={info.cols}
            onHeaderRowChange={() => tables.toggleHeaderRow(editor, info.pos)}
            onCopy={() => {
              const markdown = tables.tableMarkdown(editor, info.pos);
              navigator.clipboard.writeText(markdown).then(
                () => toast({ tone: 'success', title: 'Copied as Markdown' }),
                () => toast({ title: 'Couldn’t copy the table', tone: 'error' }),
              );
            }}
            onDelete={() => {
              setTableDanger(editor, null);
              if (tables.deleteTable(editor, info.pos)) deleted('Table deleted');
              refocus();
            }}
            onDeletePreviewChange={(on) => preview(on ? { tablePos: info.pos, rect: whole } : null)}
          />
        </div>
      )}

      {cellRect && !lineSelected && !menu && !drag && (
        <div
          className={styles.cellToolbar}
          // over the selection, or under it when it starts at the first row, whose top the
          // column handles sit on
          data-side={cellRect.top === 0 ? 'bottom' : 'top'}
          style={at(
            (geometry.cols[cellRect.left].start + geometry.cols[cellRect.right - 1].end) / 2,
            cellRect.top === 0
              ? geometry.rows[cellRect.bottom - 1].end + 8
              : geometry.rows[cellRect.top].start - 8,
          )}
        >
          <TableCellToolbar
            rows={cellRect.bottom - cellRect.top}
            cols={cellRect.right - cellRect.left}
            align={commonAlign(info, cellRect)}
            onAlignChange={(align) =>
              tables.alignColumns(
                editor,
                info.pos,
                cellRect.left,
                cellRect.right - 1,
                alignValue(align),
              )
            }
            onClear={() => {
              tables.clearCells(editor, info.pos, cellRect);
              refocus();
            }}
            onDeleteRows={() => {
              const count = cellRect.bottom - cellRect.top;
              setTableDanger(editor, null);
              tables.deleteRows(editor, info.pos, cellRect.top, cellRect.bottom - 1);
              deleted(
                count === info.rows
                  ? 'Table deleted'
                  : count > 1
                    ? `${count} rows deleted`
                    : 'Row deleted',
              );
              refocus();
            }}
            onDeleteColumns={() => {
              const count = cellRect.right - cellRect.left;
              setTableDanger(editor, null);
              tables.deleteColumns(editor, info.pos, cellRect.left, cellRect.right - 1);
              deleted(
                count === info.cols
                  ? 'Table deleted'
                  : count > 1
                    ? `${count} columns deleted`
                    : 'Column deleted',
              );
              refocus();
            }}
            onPreviewChange={(kind) =>
              preview(
                kind === 'rows'
                  ? {
                      tablePos: info.pos,
                      rect: { ...whole, top: cellRect.top, bottom: cellRect.bottom },
                    }
                  : kind === 'columns'
                    ? {
                        tablePos: info.pos,
                        rect: { ...whole, left: cellRect.left, right: cellRect.right },
                      }
                    : null,
              )
            }
          />
        </div>
      )}

      {/* always there, and only its `open` changes, so Base UI sees the menu open and gives it
          the overlay's arrival; its content goes the moment it closes */}
      <DropdownMenu
        open={menuInfo !== null}
        onOpenChange={(open, details) => {
          if (!open && menuInfo)
            closeMenu(details.reason !== 'outside-press' && details.reason !== 'focus-out');
        }}
      >
        {menuInfo && (
          <TableMenuFor
            menu={menuInfo}
            info={info}
            anchor={menuInfo.axis === 'column' ? columnHandle : rowHandle}
            act={act}
            onDeleted={deleted}
            onPreview={(on) =>
              preview(
                on ? { tablePos: info.pos, rect: menuLine(menuInfo.index, menuInfo.axis) } : null,
              )
            }
            editor={editor}
          />
        )}
      </DropdownMenu>
    </div>
  );
}
