import { useEffect } from 'react';
import { Button, SheetFooter } from '@renderer/components';
import { changedLabels, draftPatch } from '@renderer/features/calendar/lib/event-draft';
import type { SheetEventDraft } from './types';

/**
 * The unsaved changes' bar, at the sheet's foot: Discard, and Save, which submits the form the
 * event's fields are in. When it goes with the focus in it (Save or Discard pressed), focus goes to
 * the sheet, not the window's body.
 */
export function DraftBar({
  eventDraft,
  formId,
  saving,
}: {
  eventDraft: SheetEventDraft;
  formId: string;
  saving: boolean;
}) {
  const { draft } = eventDraft;
  const open = draft !== null && !draft.settled && changedLabels(draft).length > 0;
  // false for changes that can't be saved: no title, a meeting link that isn't one
  const canSave = open && !saving && draftPatch(draft) !== null;
  useEffect(() => {
    if (!open) return;
    return () => {
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (active && active !== document.body && !active.closest('[inert]')) return;
        document.querySelector<HTMLElement>('[data-sheet]')?.focus({ preventScroll: true });
      });
    };
  }, [open]);
  return (
    <SheetFooter open={open} status="Event changed" data-testid="event-draft">
      <Button size="sm" onClick={eventDraft.discard}>
        Discard
      </Button>
      <Button type="submit" form={formId} size="sm" variant="primary" keys="⌘↵" disabled={!canSave}>
        Save
      </Button>
    </SheetFooter>
  );
}
