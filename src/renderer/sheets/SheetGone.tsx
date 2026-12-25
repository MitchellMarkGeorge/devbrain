import { Button, EmptyIllustration, EmptyState } from '@renderer/components';

export interface SheetGoneProps {
  /** what the sheet was showing: "task", "note", "event" */
  noun: string;
  /** closes the sheet: there is nothing in it to act on */
  onClose: () => void;
}

/**
 * A sheet whose item is gone (core's `not_found`): it was deleted for good while the sheet was
 * open, or the link that opened it is older than the deletion. Drawn as a page's not-found is
 * (`NotFoundPage`), in the sheet's body: what happened, that it can't be brought back, and Close,
 * as nothing here can be retried. A read that failed for another reason is a `LoadError`.
 */
export function SheetGone({ noun, onClose }: SheetGoneProps) {
  return (
    <EmptyState
      placement="inline"
      illustration={<EmptyIllustration name="broken-page" />}
      title={`This ${noun} was deleted`}
      description="It's no longer in this workspace."
      data-testid="sheet-gone"
      action={
        <Button size="sm" onClick={onClose}>
          Close
        </Button>
      }
    />
  );
}
