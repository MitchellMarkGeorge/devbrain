import { useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import type { ArchivedEntity } from '@common/types';
import { Delete } from '@renderer/components/ui/icons';
import {
  Button,
  EmptyIllustration,
  EmptyState,
  GroupLoadError,
  PageContent,
  PageToolbar,
  ToggleGroup,
  Page,
} from '@renderer/components';
import { KeyScope, useListCommands } from '@renderer/keyboard';
import { trashListQuery } from '../api/queries';
import { TRASH_TABS, trashEntityType, type TrashTab } from '../api/search';
import { TrashList, type TrashListHandle } from '../components/TrashList';
import { TrashLoading } from '../components/TrashLoading';
import { TrashSelectionBar } from '../components/TrashSelectionBar';
import { useDeletingIds, useTrashActions } from '../hooks/use-trash-actions';
import styles from '../components/TrashPage.module.css';
import { LoadError } from '@renderer/shared/components/LoadError';

const trashRoute = getRouteApi('/app/$workspaceId/trash');

const TAB_LABELS: Record<TrashTab, string> = {
  all: 'All',
  projects: 'Projects',
  tasks: 'Tasks',
  notes: 'Notes',
};

const EMPTY: Record<TrashTab, { title: string; description: string }> = {
  all: {
    title: 'Nothing in the trash',
    description: 'Tasks, projects and notes you move to the trash stay here until you delete them.',
  },
  projects: { title: 'No projects in the trash', description: 'Trashed projects show up here.' },
  tasks: { title: 'No tasks in the trash', description: 'Trashed tasks show up here.' },
  notes: { title: 'No notes in the trash', description: 'Trashed notes show up here.' },
};

/**
 * Trash (`/app/$workspaceId/trash`, Figma `7159:11875`): what was moved to the trash, newest
 * first, by kind in `?tab`. Each row restores, deletes for good or opens its item; rows selected
 * together are restored or deleted from the selection bar; Empty trash deletes them all
 * (docs/deleting.md).
 */
export function TrashPage() {
  const search = trashRoute.useSearch();
  const navigate = trashRoute.useNavigate();
  const tab = search.tab ?? 'all';
  const actions = useTrashActions();
  const list = useInfiniteQuery(trashListQuery(trashEntityType(search.tab)));
  // less the rows being deleted for good: an item's page comes back here before its delete is
  // sent, and the list still has it until the delete's refetch lands
  const deleting = useDeletingIds();
  const listed = (page: { items: readonly ArchivedEntity[] }) =>
    page.items.filter((item) => !deleting.has(item.id));
  const items = list.data?.pages.flatMap(listed) ?? [];
  // the selected rows, by id: those still listed count (a restored or deleted one leaves the list)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const selectedItems = items.filter((item) => selected.has(item.id));
  const listedSelection = new Set(selectedItems.map((item) => item.id));
  // Empty trash empties every kind, so it is offered whenever anything is in the trash: rows in
  // this tab say so at once, else the whole trash's first page (which the loader primes, so the
  // button draws in its state from the first frame)
  const anything = useInfiniteQuery({ ...trashListQuery('all'), enabled: tab !== 'all' });
  const trashHasItems =
    items.length > 0 || (anything.data?.pages.some((page) => listed(page).length > 0) ?? false);
  // the list keys (↑ ↓ Home End, ↵ to open, `x` and Esc to select), the list's own. Its scope is
  // ambient, so they work on arriving at the page, wherever focus was left outside another region
  const listRef = useRef<TrashListHandle>(null);
  const keys = useListCommands(listRef, { open: (item) => actions.open(item) });

  return (
    <Page title="Trash">
      <PageToolbar
        start={
          <ToggleGroup
            variant="views"
            aria-label="Show"
            value={tab}
            onValueChange={(value) => {
              // a selection belongs to the rows it was made on
              setSelected(new Set());
              navigate({
                search: (previous) => ({
                  ...previous,
                  tab: value === 'all' ? undefined : (value as TrashTab),
                }),
                replace: true,
              });
            }}
            items={TRASH_TABS.map((value) => ({ value, label: TAB_LABELS[value] }))}
          />
        }
        end={
          <Button icon={Delete} disabled={!trashHasItems} onClick={() => actions.empty()}>
            Empty trash
          </Button>
        }
      />
      <PageContent layout="list" data-testid="page" data-tab={tab}>
        {list.isError && items.length === 0 ? (
          // the trash couldn't be read: why, and Retry, as the other lists do
          <LoadError
            title="The trash couldn’t be loaded"
            description="Something went wrong reading this workspace’s trash."
            onRetry={() => void list.refetch()}
            retrying={list.isFetching}
          />
        ) : list.isPending ? (
          // read for a moment by the loader; slower, the rows' skeleton under the header
          <TrashLoading />
        ) : list.data && items.length === 0 ? (
          <EmptyState illustration={<EmptyIllustration name="bin" />} {...EMPTY[tab]} />
        ) : (
          // the bar is outside the list's key scope: keys on its buttons (↵ on Clear) are theirs
          <div className={styles.region}>
            <KeyScope
              name="list"
              ambient
              commands={keys}
              render={<div className={styles.region} />}
            >
              <TrashList
                ref={listRef}
                items={items}
                actions={actions}
                selected={listedSelection}
                onSelectedChange={setSelected}
                onEndReached={() => {
                  if (list.hasNextPage && !list.isFetchingNextPage) list.fetchNextPage();
                }}
                footer={
                  list.isFetchNextPageError ? (
                    // The next page couldn't be read: said under the rows, with Retry. The list
                    // asks for more once per length, so scrolling never asked again and the
                    // trash only looked shorter.
                    <GroupLoadError
                      noun="items"
                      onRetry={() => void list.fetchNextPage()}
                      retrying={list.isFetchingNextPage}
                    />
                  ) : (
                    items.length > 0 && (
                      <p className={styles.footnote}>
                        Items in the trash are kept until you delete them.
                      </p>
                    )
                  )
                }
              />
            </KeyScope>
            <TrashSelectionBar
              items={selectedItems}
              actions={actions}
              onClear={() => {
                setSelected(new Set());
                // the bar is going: focus back to the list's focused row
                listRef.current?.moveFocus(0);
              }}
            />
          </div>
        )}
      </PageContent>
    </Page>
  );
}
