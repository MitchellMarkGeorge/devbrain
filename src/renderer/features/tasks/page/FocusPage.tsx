import { Page } from '@renderer/components';
import { TasksSearchProvider, useFocusRouteSearch } from '../hooks/use-tasks-search';
import { TasksView } from '../components/views/TasksView';

/**
 * The Focus page (`/app/$workspaceId/focus`): the open tasks due or scheduled within the Focus
 * period, as a list grouped by Focus (In progress, To do, Overdue: what slipped from the
 * period before, then Completed: what is done) or another way, or as a board. The toolbar starts
 * with the period as views and keeps the filters, the grouping and the sort in this page's own
 * URL.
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
