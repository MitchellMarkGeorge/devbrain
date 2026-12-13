import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useParams, useRouterState } from '@tanstack/react-router';
import { SidebarItem, useFormat, type SidebarItemProps } from '@renderer/components';
import { focusCountQuery } from '@renderer/features/tasks/api/queries';
import {
  focusSearchSchema,
  focusTasksSearch,
  resolveTasksSearch,
} from '@renderer/features/tasks/api/search';
import { trpc } from '@renderer/ipc';

// The figures at the end of the sidebar's pages (docs/design-system/proposals/quiet/sidebar.md):
// each page that carries one is an item of its own, which reads its figure itself, so a figure that
// changes re-renders that item and no other part of the sidebar.

/** A page's item, as the sidebar draws it, without the figure the item reads itself. */
export type PageItemProps = Omit<SidebarItemProps, 'meta' | 'metaTone' | 'metaLabel'>;

/** a page's search as it was last shown (the root layout keeps them), by its path */
type SearchOf = (pathname: string) => Record<string, unknown> | undefined;

/**
 * Focus, with how many tasks are in focus at its end: the open tasks the Focus page holds (In
 * progress, To do and Overdue), as the page is filtered now or was when it was last left (its
 * period and its filters). None while there are none, or before it has loaded.
 */
export function FocusItem({ searchOf, ...props }: PageItemProps & { searchOf: SearchOf }) {
  const count = useFocusCount(searchOf);
  return (
    <SidebarItem
      {...props}
      meta={count}
      metaLabel={count === 1 ? '1 task in focus' : `${count} tasks in focus`}
    />
  );
}

function useFocusCount(searchOf: SearchOf): number | undefined {
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  // the day it counts on: it moves at midnight, and the period with it
  const { now } = useFormat('day');
  const settings = useSuspenseQuery(trpc.settings.get.queryOptions()).data;
  const path = `/app/${workspaceId}/focus`;
  // the page's own search while it is shown, so the figure follows a filter as it is set; on
  // another page, the one it was left with. Before it has been shown, the Focus period setting's
  // tasks with no filter
  const search = useRouterState({
    select: (state) => {
      const shown = state.resolvedLocation ?? state.location;
      return shown.pathname === path ? shown.search : undefined;
    },
  });
  const parsed = focusSearchSchema.safeParse(search ?? searchOf(path) ?? {});
  const resolved = resolveTasksSearch(
    focusTasksSearch(parsed.success ? parsed.data : {}),
    settings,
    'focus',
  );
  return useQuery(focusCountQuery(resolved, now)).data;
}
