import { useEffect, useState } from 'react';
import { Failed, Add } from '@renderer/components/ui/icons';
import {
  Button,
  Card,
  CardGrid,
  EmptyIllustration,
  EmptyState,
  GroupHeadingSkeleton,
  Skeleton,
  Stack,
  TaskRowSkeleton,
} from '@renderer/components';
import { useCommandShortcut } from '@renderer/keyboard';
import type { NoteView } from '../../api/search';
import styles from './NotesView.module.css';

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
  const newNoteKeys = useCommandShortcut('note.new');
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
        <Button size="sm" icon={Add} keys={newNoteKeys} onClick={onNewNote}>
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

function CardSkeleton() {
  return (
    <Card size="compact" className={styles.cardSkeleton} aria-hidden>
      <div className={styles.cardTop}>
        <Skeleton width={16} height={16} />
        <Skeleton width={40} height={12} />
      </div>
      <Skeleton width="55%" height={14} />
      <div className={styles.cardLines}>
        <Skeleton width="100%" height={10} />
        <Skeleton width="70%" height={10} />
      </div>
      <Skeleton className={styles.cardPill} width={96} height={20} />
    </Card>
  );
}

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
        {shown && Array.from({ length: 6 }, (_, i) => <CardSkeleton key={i} />)}
      </CardGrid>
    );
  }
  const rows = (count: number, from = 0) =>
    Array.from({ length: count }, (_, i) => (
      <TaskRowSkeleton key={from + i} titleWidth={[160, 220, 180, 240][(from + i) % 4]} />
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
