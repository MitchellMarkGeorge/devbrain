import { Page } from '@renderer/components';
import { TasksSearchProvider, useFocusRouteSearch } from '../hooks/use-tasks-search';
import { TasksView } from '../components/views/TasksView';

/**
 * The Focus page (`/app/$workspaceId/focus`): the task list grouped by Focus (In progress,
 * Overdue, Up next for the Focus period, Backlog), or the board, whatever view the tasks page is
 * on. The toolbar keeps the filters, the sort and List or Board, in this page's own URL; its list
 * has no other grouping.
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
