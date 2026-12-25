import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { useBlocker, useNavigate } from '@tanstack/react-router';
import { EntitySheet } from './EntitySheet';
import { sheetKindOf, type SheetId, type SheetKind } from '@renderer/shared/lib/sheet';
import { useConfirm } from '@renderer/shared/hooks/use-confirm';
import {
  changedLabels,
  changeFields,
  listText,
  type EventDraft,
} from '@renderer/features/calendar/lib/event-draft';
import type { SheetEventDraft, SheetItem, SheetNavigation, ShowSheetOptions } from './types';

/** What a page tells `useSheet`: its sheet's params, as its own route's schema read them. */
export interface UseSheetOptions<I extends SheetId> {
  /**
   * The route's `sheet` param: the item to show. Undefined in a state of the page with no sheet,
   * whatever the URL says (the tasks views off the board).
   */
  id: I | undefined;
  /** the calendar's `originalStart` param: the occurrence of a repeating event that was opened */
  originalStart?: string;
  /** the kinds the page's sheet shows: the list its schema gave `sheetParam` */
  kinds: readonly SheetKind[];
}

/** A page's sheet: how the page opens an item in it, and the sheet itself to draw. */
export interface PageSheet<I extends SheetId = SheetId> extends SheetNavigation {
  /** the item the URL names */
  id: I | undefined;
  /** whether the sheet is open (it may still be drawn, sliding out, when not) */
  open: boolean;
  /** the unsaved changes to the event it shows, for the calendar to draw on its grid */
  eventDraft: SheetEventDraft;
  /** The sheet, to draw in the page: `{sheet.render()}`. Nothing while there is none. */
  render: () => ReactNode;
}

/**
 * The sheet beside a page. The page owns its search params, so it says what its sheet holds (the
 * `sheet` param its schema read, and the kinds that schema takes); the hook does the rest.
 *
 * ```tsx
 * const search = taskRoute.useSearch();
 * const sheet = useSheet({ id: search.sheet, kinds: NOTE_PAGE_SHEET_KINDS });
 * …
 * <Card onClick={() => sheet.show(note.id)} />
 * {sheet.render()}
 * ```
 *
 * `render()` draws the sheet with the content of the item's kind, so a page names no sheet
 * component. Every page behaves alike: showing an item pushes a history entry, another item pushes
 * another, and closing (×, Esc, a click outside a floating sheet) pushes one without the param.
 * Back therefore undoes each step, a close included, however the sheet was opened; nothing is kept
 * in the history's state. The page's other params are left as they are.
 *
 * An event is saved explicitly, so the hook holds its unsaved changes (`eventDraft`) and asks
 * before any navigation that leaves it with some: another item, a close, Back, another page or
 * workspace. One that keeps the event in the sheet (another week) keeps them and asks nothing.
 */
export function useSheet<I extends SheetId>({
  id,
  originalStart,
  kinds,
}: UseSheetOptions<I>): PageSheet<I> {
  const navigate = useNavigate();

  // the item stays mounted once `sheet` leaves the URL, until its sheet has slid out
  const [drawnItem, setDrawnItem] = useState<SheetItem | undefined>(() =>
    id ? { id, originalStart } : undefined,
  );
  if (id && (drawnItem?.id !== id || drawnItem.originalStart !== originalStart))
    setDrawnItem({ id, originalStart });
  // the item just created here, so its sheet can say so; forgotten with the page, never in the URL
  const [created, setCreated] = useState<SheetId>();

  // puts an item (or none) in the URL's `sheet` and `originalStart`, leaving the page's other params
  const navigateToItem = useCallback(
    (item: SheetItem | undefined, replace = false) =>
      navigate({
        to: '.',
        search: (previous) => ({
          ...previous,
          sheet: item?.id,
          originalStart: item?.originalStart,
        }),
        replace,
      }),
    [navigate],
  );

  const accepts = useCallback(
    (item: SheetId) => kinds.some((kind) => kind === sheetKindOf(item)),
    [kinds],
  );
  const show = useCallback(
    (next: SheetId, options: ShowSheetOptions = {}) => {
      if (!accepts(next)) return;
      if (next === id && options.originalStart === originalStart) return;
      if (options.created) setCreated(next);
      void navigateToItem({ id: next, originalStart: options.originalStart });
    },
    [accepts, id, originalStart, navigateToItem],
  );
  const close = useCallback(
    (options: { replace?: boolean } = {}) => void navigateToItem(undefined, options.replace),
    [navigateToItem],
  );
  // `id` is the URL's, read again on every render: the sheet is open while the URL names an item.
  // `drawnItem` differs only as it closes, when it still holds the item for the sheet to slide out with
  const open = id !== undefined;
  const onClosed = useCallback(() => {
    if (!open) setDrawnItem(undefined);
  }, [open]);

  const eventDraft = useEventDraft(id, originalStart, navigateToItem);

  const navigation = useMemo(() => ({ accepts, show, close }), [accepts, show, close]);
  const item = useMemo(
    () => (drawnItem ? { ...drawnItem, created: drawnItem.id === created } : undefined),
    [drawnItem, created],
  );
  const render = useCallback(
    () => (
      <EntitySheet
        item={item}
        open={open}
        navigation={navigation}
        eventDraft={eventDraft}
        onClosed={onClosed}
      />
    ),
    [item, open, navigation, eventDraft, onClosed],
  );
  return useMemo(
    () => ({ ...navigation, id, open, eventDraft, render }),
    [navigation, id, open, eventDraft, render],
  );
}

// the unsaved changes to the event shown, and the question before a navigation loses them
function useEventDraft(
  id: SheetId | undefined,
  originalStart: string | undefined,
  navigateToItem: (item: SheetItem, replace?: boolean) => Promise<void>,
): SheetEventDraft {
  const confirm = useConfirm();
  const [held, setHeld] = useState<EventDraft | null>(null);
  // what a navigation would lose, read as one starts: a save or a discard clears it at once,
  // before the navigation it makes and the render after it
  const unsaved = useRef<EventDraft | null>(null);
  // only the shown item's: a draft saved is held until the sheet has moved on
  const draft = held !== null && isFor(held, id, originalStart) ? held : null;

  const discard = useCallback(() => {
    unsaved.current = null;
    setHeld(null);
  }, []);
  const change = useCallback<SheetEventDraft['change']>(
    (fields, savedNow) => {
      const saved = savedNow ?? draft?.saved;
      if (id === undefined || saved === undefined) return;
      const before = unsaved.current;
      const next = {
        item: { id, originalStart },
        saved,
        fields: changeFields(
          before && isFor(before, id, originalStart) ? before.fields : {},
          fields,
          saved,
        ),
      };
      unsaved.current = Object.keys(next.fields).length > 0 ? next : null;
      setHeld(unsaved.current);
    },
    [id, originalStart, draft],
  );
  const settle = useCallback<SheetEventDraft['settle']>(
    (next) => {
      if (!next || (next.id === id && next.originalStart === originalStart)) return discard();
      const settled = unsaved.current && { ...unsaved.current, settled: true };
      unsaved.current = null;
      setHeld(settled);
      // in place of the entry it was edited in, which may name a time the event no longer has
      void navigateToItem(next, true).finally(() =>
        setHeld((current) => (current === settled ? null : current)),
      );
    },
    [id, originalStart, discard, navigateToItem],
  );

  useBlocker({
    // Electron would refuse to close the window, and say nothing
    enableBeforeUnload: false,
    shouldBlockFn: async ({ current, next }) => {
      const lost = unsaved.current;
      if (lost === null) return false;
      const changed = changedLabels(lost);
      const from = current.search as SheetSearch;
      const to = next.search as SheetSearch;
      const stays =
        current.pathname === next.pathname &&
        from.sheet === to.sheet &&
        from.originalStart === to.originalStart;
      if (stays || changed.length === 0) return false;
      const leave = await confirm({
        kind: 'always',
        title: 'Discard your changes?',
        description: `The changes to the ${listText(changed)} of “${lost.saved.title}” aren't saved.`,
        actionLabel: 'Discard changes',
        cancelLabel: 'Keep editing',
      });
      if (leave) discard();
      return !leave;
    },
  });

  return useMemo(() => ({ draft, change, discard, settle }), [draft, change, discard, settle]);
}

function isFor(draft: EventDraft, id: SheetId | undefined, originalStart: string | undefined) {
  return draft.item.id === id && draft.item.originalStart === originalStart;
}

// a sheet's params in any route's search, as the URL has them
interface SheetSearch {
  sheet?: unknown;
  originalStart?: unknown;
}
