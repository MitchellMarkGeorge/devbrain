import { useEffect, useState } from 'react';
import { Failed, Add } from '@renderer/components/ui/icons';
import {
  Button,
  CardGrid,
  EmptyIllustration,
  EmptyState,
  GroupHeadingSkeleton,
  NoteCardSkeleton,
  NoteRowSkeleton,
  Stack,
} from '@renderer/components';
import type { NoteView } from '../../api/search';

// The notes views' states: no notes yet, none matching the filters, a read that failed, and the
// first page loading (Figma `7175:36096`).

/** No notes: "No notes yet" with New note, or with filters on, "No notes match" with Clear filters. */
export function NotesEmptyState({
  filtered,
  onClearFilters,
  onNewNote,
}: {
  filtered: boolean;
  onClearFilters: () => void;
  onNewNote: () => void;
}) {
  return filtered ? (
    <EmptyState
      illustration={<EmptyIllustration name="filter" />}
      title="No notes match these filters"
      description="Try another filter, or clear them to see every note."
      action={
        <Button size="sm" onClick={onClearFilters}>
          Clear filters
        </Button>
      }
    />
  ) : (
    <EmptyState
      illustration={<EmptyIllustration name="pages" />}
      title="No notes yet"
      description="Meeting notes, designs and decisions: write them here, as plain Markdown files."
      action={
        <Button size="sm" icon={Add} onClick={onNewNote}>
          New note
        </Button>
      }
    />
  );
}

/** The notes couldn't be read: why, and Retry. */
export function NotesErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <EmptyState
      icon={Failed}
      title="Notes couldn’t be loaded"
      description="Something went wrong reading this workspace’s notes."
      action={
        <Button size="sm" onClick={onRetry}>
          Retry
        </Button>
      }
    />
  );
}

// how long a load runs before its skeleton shows: a local read is usually done well within it,
// and a skeleton drawn for a frame or two only flickers
const SKELETON_DELAY_MS = 150;

/**
 * The first page is loading: rows (under two group bands when `grouped`) or cards of skeleton, once
 * the load has run for a moment.
 */
export function NotesLoading({ view, grouped = false }: { view: NoteView; grouped?: boolean }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  if (view === 'card') {
    return (
      <CardGrid gap="md" aria-busy data-testid="notes-loading">
        {shown && Array.from({ length: 6 }, (_, i) => <NoteCardSkeleton key={i} />)}
      </CardGrid>
    );
  }
  const rows = (count: number, from = 0) =>
    Array.from({ length: count }, (_, i) => (
      <NoteRowSkeleton
        key={from + i}
        titleWidth={[160, 220, 180, 240][(from + i) % 4]}
        excerptWidth={[220, 160, 240, 180][(from + i) % 4]}
        pill={(from + i) % 3 !== 1}
      />
    ));
  return (
    <Stack gap="0" aria-busy data-testid="notes-loading">
      {shown &&
        (grouped ? (
          <>
            <GroupHeadingSkeleton labelWidth={48} />
            {rows(3)}
            <GroupHeadingSkeleton labelWidth={72} />
            {rows(5, 3)}
          </>
        ) : (
          rows(8)
        ))}
    </Stack>
  );
}
