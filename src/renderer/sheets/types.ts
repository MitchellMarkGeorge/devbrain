import type { SheetId } from '@renderer/shared/lib/sheet';
import type { EventDraft, EventFields } from '@renderer/features/calendar/lib/event-draft';

/** What a sheet shows: the item's id, and for one occurrence of a repeating event its start. */
export interface SheetItem<I extends SheetId = SheetId> {
  id: I;
  /** the calendar's `originalStart` param (ISO): which occurrence of a series was opened */
  originalStart?: string;
  /** the item was created as it was shown here: a note's sheet opens with the caret in its body */
  created?: boolean;
}

export interface ShowSheetOptions {
  /** the original start of the occurrence of a repeating event the item is (ISO) */
  originalStart?: string;
  /** the item was just created: a note's sheet opens with the caret in its body */
  created?: boolean;
}

/**
 * What a page, or a sheet's own content, may do with the page's sheet. `EntitySheet` hands it to
 * the content as its `sheet` prop, to show a linked item in the same sheet or close it.
 */
export interface SheetNavigation {
  /** whether this page's sheet shows items of this id's kind (the page lists them) */
  accepts: (id: SheetId) => boolean;
  /**
   * Shows an item in the sheet, as a history entry of its own. The item already shown adds none,
   * and one of a kind the page doesn't show is not shown (ask `accepts` to open it elsewhere).
   */
  show: (id: SheetId, options?: ShowSheetOptions) => void;
  /**
   * Closes the sheet: a new history entry without it, so Back shows the sheet again. `replace`
   * for an item that is gone (deleted), whose entry isn't worth returning to.
   */
  close: (options?: { replace?: boolean }) => void;
}

/**
 * The unsaved changes to the event in the sheet, held by `useSheet`: the sheet edits them, the
 * calendar draws them on its grid, and leaving the event asks before they are lost.
 */
export interface SheetEventDraft {
  /** the draft of the event the sheet shows, or null with nothing changed */
  draft: EventDraft | null;
  /**
   * Changes fields of the draft. `saved` is the event's fields as they are saved, which say what
   * is a change; without it, what the draft was last given.
   */
  change: (change: Partial<EventFields>, saved?: EventFields) => void;
  /** drops the draft, back to what is saved */
  discard: () => void;
  /**
   * The draft was saved: dropped, or with `next`, shown until the sheet has moved to the item that
   * now holds the event (an occurrence's own row, a new series), so it never draws the old values
   * between the two.
   */
  settle: (next?: { id: SheetId; originalStart?: string }) => void;
}
