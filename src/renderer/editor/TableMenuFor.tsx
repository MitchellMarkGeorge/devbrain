import type { Editor } from '@tiptap/core';
import type { Rect } from '@tiptap/pm/tables';
import { type RefObject } from 'react';
import { TableMenu, type TableAlignment } from '@renderer/components/editor/TableMenu';
import * as tables from './table-commands';
import type { Selection } from '@tiptap/pm/state';
import { type TableAxis } from '@renderer/components/editor/TableHandle';

// the alignment shared by the columns of `rect`, or null when they differ
export function commonAlign(info: tables.TableInfo, rect: Rect): TableAlignment | null {
  let common: TableAlignment | null | undefined;
  for (let col = rect.left; col < rect.right; col += 1) {
    const align = tables.columnAlign(info, col) ?? 'left';
    if (common === undefined) common = align;
    else if (common !== align) return null;
  }
  return common ?? null;
}

// left is a column with no alignment, as Markdown writes it plainly
export const alignValue = (align: TableAlignment): tables.TableAlign | null =>
  align === 'left' ? null : align;

export function TableMenuFor({
  editor,
  menu,
  info,
  anchor,
  act,
  onDeleted,
  onPreview,
}: {
  editor: Editor;
  menu: MenuState;
  info: tables.TableInfo;
  anchor: RefObject<HTMLButtonElement | null>;
  act: (run: () => void) => () => void;
  onDeleted: (title: string) => void;
  onPreview: (on: boolean) => void;
}) {
  const { axis, index } = menu;
  const pos = info.pos;
  const column = axis === 'column';
  const headerRow = !column && info.hasHeader && index === 0;
  const name = column && info.hasHeader ? tables.cellNode(info, 0, index).textContent.trim() : '';
  const label = column
    ? name
      ? `${name} column`
      : `Column ${index + 1}`
    : headerRow
      ? 'Header row'
      : `Row ${info.hasHeader ? index : index + 1}`;
  const first = column ? 0 : info.hasHeader ? 1 : 0;
  const last = (column ? info.cols : info.rows) - 1;
  const deleteAll = column ? info.cols === 1 : info.rows === 1;
  return (
    <TableMenu
      anchor={anchor}
      axis={axis}
      label={label}
      headerRow={headerRow}
      alignment={column ? (tables.columnAlign(info, index) ?? 'left') : undefined}
      onAlignmentChange={(align) => {
        // the menu stays open, so its column stays selected
        tables.alignColumns(editor, pos, index, index, alignValue(align));
        tables.selectLine(editor, pos, axis, index);
      }}
      numeric={column && tables.isNumericColumn(info, index)}
      onSort={(direction) => act(() => tables.sortByColumn(editor, pos, index, direction))()}
      onInsertBefore={act(() =>
        column
          ? tables.insertColumn(editor, pos, index, 0)
          : tables.insertRow(editor, pos, index, 0),
      )}
      onInsertAfter={act(() =>
        column
          ? tables.insertColumn(editor, pos, index + 1, 0)
          : tables.insertRow(editor, pos, index + 1, 0),
      )}
      onMoveBefore={
        index > first && !headerRow
          ? act(() =>
              column
                ? tables.moveColumn(editor, pos, index, index - 1, 0)
                : tables.moveRow(editor, pos, index, index - 1, 0),
            )
          : undefined
      }
      onMoveAfter={
        index < last && !headerRow
          ? act(() =>
              column
                ? tables.moveColumn(editor, pos, index, index + 1, 0)
                : tables.moveRow(editor, pos, index, index + 1, 0),
            )
          : undefined
      }
      onDuplicate={act(() =>
        column
          ? tables.duplicateColumn(editor, pos, index)
          : tables.duplicateRow(editor, pos, index),
      )}
      onToggleHeader={act(() => tables.toggleHeaderRow(editor, pos))}
      onClear={act(() => {
        const rect = column
          ? { left: index, right: index + 1, top: 0, bottom: info.rows }
          : { left: 0, right: info.cols, top: index, bottom: index + 1 };
        tables.clearCells(editor, pos, rect, { keepHeader: column });
        tables.focusCell(editor, pos, column ? 0 : index, column ? index : 0);
      })}
      onDelete={act(() => {
        if (column) tables.deleteColumns(editor, pos, index, index);
        else tables.deleteRows(editor, pos, index, index);
        onDeleted(deleteAll ? 'Table deleted' : column ? 'Column deleted' : 'Row deleted');
      })}
      onPreviewChange={(kind) => onPreview(kind === 'delete')}
    />
  );
}

export interface MenuState {
  axis: TableAxis;
  tablePos: number;
  index: number;
  // the selection and document when it opened: put back if it closes having done nothing
  selection: Selection;
  doc: Editor['state']['doc'];
}
