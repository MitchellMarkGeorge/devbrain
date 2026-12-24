import { useLayoutEffect, useRef } from 'react';
import { isId } from '@common/ids';
import { Sheet, SheetContent, useWorkspaceShell } from '@renderer/components';
import { EventSheet } from './EventSheet';
import { NoteSheet } from './NoteSheet';
import { ScheduledTimeSheet, TaskSheet } from './TaskSheet';
import type { SheetEventDraft, SheetItem, SheetNavigation } from './types';
import { sheetKindOf } from '@renderer/shared/lib/sheet';

export interface EntitySheetProps {
  /** the item to draw: the URL's, or the last one while its sheet slides out */
  item: SheetItem | undefined;
  /** false once `sheet` has left the URL */
  open: boolean;
  navigation: SheetNavigation;
  /** the unsaved changes to the event shown */
  eventDraft: SheetEventDraft;
  /** it has finished sliding out */
  onClosed: () => void;
}

/**
 * The sheet beside a page, for the item its URL names (`?sheet=tsk_…`, `nte_…`, `evt_…`, or
 * `tbk_…` for a task at a time scheduled for it); a
 * page draws it with `useSheet().render()`. Docked in the shell's sheet column in wide and medium
 * windows, floating over the page in compact ones. One sheet stays open as its item changes, so
 * moving from an event to its note swaps the content rather than sliding a second sheet in. ×,
 * Esc and a click outside a floating sheet all close it the same way, and it stays mounted until
 * it has slid out.
 *
 * This is the one place that names the sheets' components: the content is picked here by the
 * id's prefix.
 */
export function EntitySheet({ item, open, navigation, eventDraft, onClosed }: EntitySheetProps) {
  const { size, sheetContainer } = useWorkspaceShell();
  const floating = size === 'compact';
  // Another item shown in the open sheet (a linked note from a task's pill) unmounts what had
  // focus: focus goes to the sheet (named by its title), not to the window's body
  const shownId = useRef(item?.id);
  useLayoutEffect(() => {
    const before = shownId.current;
    shownId.current = item?.id;
    if (!open || !before || !item || before === item.id) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    document.querySelector<HTMLElement>('[data-sheet]')?.focus({ preventScroll: true });
  }, [item, open]);
  // on a first render the shell hasn't mounted its column yet: the sheet joins it a moment later
  if (!floating && !sheetContainer) return null;
  // The sheet itself is there before any item is, closed: Base UI then sees it open, and gives
  // its content the starting style it slides in from. Drawn only once an item came, it would be
  // mounted already open and simply appear. A page loaded with its sheet in the URL still shows
  // it at once.
  return (
    <Sheet
      open={open && item !== undefined}
      variant={floating ? 'overlay' : 'docked'}
      onOpenChange={(next) => {
        if (!next) navigation.close();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed();
      }}
    >
      {item && (
        <SheetContent
          container={floating ? undefined : sheetContainer}
          data-testid={`${sheetKindOf(item.id)}-sheet`}
        >
          {isId('task', item.id) ? (
            <TaskSheet taskId={item.id} sheet={navigation} />
          ) : isId('note', item.id) ? (
            <NoteSheet noteId={item.id} created={item.created} sheet={navigation} />
          ) : isId('timeBlock', item.id) ? (
            <ScheduledTimeSheet blockId={item.id} sheet={navigation} />
          ) : isId('event', item.id) ? (
            <EventSheet
              eventId={item.id}
              originalStart={item.originalStart}
              sheet={navigation}
              eventDraft={eventDraft}
            />
          ) : null}
        </SheetContent>
      )}
    </Sheet>
  );
}
