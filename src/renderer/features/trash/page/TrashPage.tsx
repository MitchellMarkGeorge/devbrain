import { useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { Archive, ArrowUpDown, CircleX, Clock, Trash2 } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  EmptyState,
  PageContent,
  PageToolbar,
  ToggleGroup,
  useWorkspaceShell,
  Page,
} from '@renderer/components';
import { KeyScope, useListCommands } from '@renderer/keyboard';
import { trashListQuery } from '../api/queries';
import { TRASH_TABS, trashEntityType, type TrashTab } from '../api/search';
import { TrashList, type TrashListHandle } from '../components/TrashList';
import { TrashSelectionBar } from '../components/TrashSelectionBar';
import { useTrashActions } from '../hooks/use-trash-actions';
import styles from '../components/TrashPage.module.css';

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
 * together are restored or deleted from the selection bar; Empty Trash deletes them all
 * (docs/deleting.md).
 */
export function TrashPage() {
  const search = trashRoute.useSearch();
  const navigate = trashRoute.useNavigate();
  const tab = search.tab ?? 'all';
  const actions = useTrashActions();
  const { size } = useWorkspaceShell();
  const list = useInfiniteQuery(trashListQuery(trashEntityType(search.tab)));
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  // the selected rows, by id: those still listed count (a restored or deleted one leaves the list)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const selectedItems = items.filter((item) => selected.has(item.id));
  const listedSelection = new Set(selectedItems.map((item) => item.id));
  const toggle = (id: string) =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  // Empty Trash empties every kind, so it is offered whenever anything is in the trash: rows in
  // this tab say so at once, else the whole trash's first page (which the loader primes, so the
  // button draws in its state from the first frame)
  const anything = useInfiniteQuery({ ...trashListQuery('all'), enabled: tab !== 'all' });
  const trashHasItems =
    items.length > 0 || (anything.data?.pages.some((page) => page.items.length > 0) ?? false);
  // the list keys (↑ ↓ Home End, ↵ to open, `x` and Esc to select), the list's own. Its scope is
  // ambient, so they work on arriving at the page, wherever focus was left outside another region
  const listRef = useRef<TrashListHandle>(null);
  const keys = useListCommands(listRef, { open: (item) => actions.open(item) });

  return (
    <Page title="Trash">
      <PageToolbar
        start={
          <ToggleGroup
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
          <>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="outline"
                    icon={ArrowUpDown}
                    value="Date trashed"
                    hideValue={size === 'compact'}
                  >
                    Sort
                  </Button>
                }
              />
              <DropdownMenuContent width="sm" align="end">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Sort by</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value="trashed">
                    <DropdownMenuRadioItem value="trashed" icon={Clock}>
                      Date trashed
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="outline"
              icon={Trash2}
              disabled={!trashHasItems}
              onClick={() => actions.empty()}
            >
              Empty Trash
            </Button>
          </>
        }
      />
      <PageContent layout="list" data-testid="page" data-tab={tab}>
        {list.isError && items.length === 0 ? (
          // the trash couldn't be read: why, and Retry, as the other lists do
          <EmptyState
            icon={CircleX}
            title="The trash couldn’t be loaded"
            description="Something went wrong reading this workspace’s trash."
            action={
              <Button size="sm" onClick={() => list.refetch()}>
                Retry
              </Button>
            }
          />
        ) : list.data && items.length === 0 ? (
          <EmptyState icon={Archive} {...EMPTY[tab]} />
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
                onToggle={(item) => toggle(item.id)}
                onClearSelection={() => setSelected(new Set())}
                onEndReached={() => {
                  if (list.hasNextPage && !list.isFetchingNextPage) list.fetchNextPage();
                }}
                footer={
                  items.length > 0 && (
                    <p className={styles.footnote}>
                      Items in the trash are kept until you delete them.
                    </p>
                  )
                }
              />
            </KeyScope>
            <TrashSelectionBar
              items={selectedItems}
              actions={actions}
              onClear={() => setSelected(new Set())}
            />
          </div>
        )}
      </PageContent>
    </Page>
  );
}
