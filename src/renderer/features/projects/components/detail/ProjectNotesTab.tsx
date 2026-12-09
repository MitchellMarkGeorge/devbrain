import { useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Failed, Add } from '@renderer/components/ui/Icon/icons';
import type { Project } from '@common/types';
import {
  Button,
  EmptyIllustration,
  EmptyState,
  NoteCard,
  NoteCardSkeleton,
  PageContent,
  PageToolbar,
  Stack,
  VirtualCardGrid,
} from '@renderer/components';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { useCreateNote } from '@renderer/features/notes/hooks/use-create-note';
import { projectNotesQuery } from '../../api/queries';

// a row of note cards: 156px with a pill, and the 16px gap
const NOTE_ROW_HEIGHT = 172;

/**
 * The Notes tab (Figma `7159:13886`): the project's notes as cards, the most recently edited first,
 * each opening its note page, and New Note, which creates one in the project and opens it.
 */
export function ProjectNotesTab({ project }: { project: Project }) {
  const openEntity = useOpenEntity();
  const query = useInfiniteQuery(projectNotesQuery(project.id));
  const notes = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);

  const createNote = useCreateNote();
  const newNote = () => createNote({ projectId: project.id });

  let content;
  if (query.isPending) {
    content = (
      <Stack gap="4" aria-busy>
        <NoteCardSkeleton />
      </Stack>
    );
  } else if (query.isError) {
    content = (
      <EmptyState
        icon={Failed}
        title="Notes couldn’t be loaded"
        description="Something went wrong reading this project’s notes."
        action={
          <Button size="sm" onClick={() => query.refetch()}>
            Retry
          </Button>
        }
      />
    );
  } else if (notes.length === 0) {
    content = (
      <EmptyState
        illustration={<EmptyIllustration name="pages" />}
        title="No notes in this project yet"
        description="Notes you file in this project show up here."
        action={
          <Button size="sm" icon={Add} onClick={() => newNote()}>
            New Note
          </Button>
        }
      />
    );
  } else {
    content = (
      <VirtualCardGrid
        gap="md"
        items={notes}
        getKey={(note) => note.id}
        estimateRowHeight={NOTE_ROW_HEIGHT}
        aria-label="Notes"
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
        }}
        renderItem={(note) => (
          <NoteCard
            note={note}
            role="link"
            aria-label={note.title || 'Untitled'}
            onOpen={() => openEntity({ id: note.id })}
            onOpenEntity={openEntity}
          />
        )}
      />
    );
  }

  return (
    <>
      <PageToolbar
        end={
          <Button variant="outline" icon={Add} onClick={() => newNote()}>
            New Note
          </Button>
        }
      />
      <PageContent layout="grid" data-testid="project-notes">
        {content}
      </PageContent>
    </>
  );
}
