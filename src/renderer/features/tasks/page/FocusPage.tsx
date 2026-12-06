import { Page } from '@renderer/components';
import { TasksSearchProvider, useFocusRouteSearch } from '../hooks/use-tasks-search';
import { TasksView } from '../components/views/TasksView';

/**
 * The Focus page (`/app/$workspaceId/focus`): the open tasks in focus (in progress, overdue, or
 * within the Focus period) and no others, as a list grouped by Focus (In progress, Overdue, Up
 * next) or another way, or as a board. The toolbar starts with the Period chip and keeps the
 * filters, the grouping and the sort in this page's own URL.
 */
export function FocusPage() {
  const state = useFocusRouteSearch();
  return (
    <TasksSearchProvider value={state}>
      <Page title="Focus">
        <TasksView />
      </Page>
    </TasksSearchProvider>
  );
}
