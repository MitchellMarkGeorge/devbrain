import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { Button, PageContent, PageToolbar, useFormat } from '@renderer/components';
import { useSheet } from '@renderer/sheets/use-sheet';
import { TasksBoard } from './board/TasksBoard';
import { TasksGroups } from './group/TasksGroups';
import { TasksList } from './list/TasksList';
import { outsideFocusQuery } from '../../api/queries';
import {
  CLEAR_FILTERS,
  outsideFocusInput,
  TASKS_SHEET_KINDS,
  type ResolvedTasksSearch,
  type TasksSearch,
} from '../../api/search';
import styles from './TasksView.module.css';
import { TasksToolbarEnd, TasksToolbarStart } from './TasksToolbar';
import { useTasksSearch } from '../../hooks/use-tasks-search';

export interface TasksViewProps {
  /**
   * Whether rows and cards show their project pill: on the tasks page (the default), whatever its
   * filter; not on a project's Tasks tab, where every task is that project's.
   */
  showProjectPill?: boolean;
}

/**
 * The Focus page's closing line: how many open tasks its period leaves out (under its other
 * filters), and the way to them, the tasks page with the same filters. Nothing when there are none.
 */
function OutsideFocus({
  resolved,
  search,
}: {
  resolved: ResolvedTasksSearch;
  search: TasksSearch;
}) {
  const { now } = useFormat();
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  const navigate = useNavigate();
  const outside = useQuery(outsideFocusQuery(outsideFocusInput(resolved, now))).data;
  if (!outside || outside.items.length === 0) return null;
  const count = outside.nextCursor === null ? String(outside.items.length) : '100+';
  return (
    <div className={styles.outside} data-testid="outside-focus">
      {count} more open {count === '1' ? 'task is' : 'tasks are'} outside this period.{' '}
      <Button
        size="xs"
        variant="ghost"
        onClick={() =>
          navigate({
            to: '/app/$workspaceId/tasks',
            params: { workspaceId },
            search: {
              status: 'open',
              priority: search.priority,
              project: search.project,
              due: search.due,
              source: search.source,
              scheduled: search.scheduled,
            },
          })
        }
      >
        Show in Tasks
      </Button>
    </div>
  );
}

/**
 * The tasks views as a page draws them: the toolbar (Status, the filters, Display) over the
 * list, the group view or the board, and the board's task sheet, each reading its state from the
 * `TasksSearchProvider` around it. The tasks page, and a project's Tasks tab with its project
 * fixed (`showProjectPill={false}`).
 */
export function TasksView({ showProjectPill = true }: TasksViewProps) {
  const { search, resolved, setSearch } = useTasksSearch();
  // a card opens in the sheet beside the board (`resolved.sheet` is the board's alone)
  const sheet = useSheet({ id: resolved.sheet, kinds: TASKS_SHEET_KINDS });
  return (
    <>
      <PageToolbar
        start={<TasksToolbarStart resolved={resolved} setSearch={setSearch} />}
        end={<TasksToolbarEnd resolved={resolved} setSearch={setSearch} />}
      />
      <PageContent layout="list" data-testid="page" data-view={resolved.view}>
        {resolved.view === 'board' ? (
          <TasksBoard resolved={resolved} onOpen={sheet.show} showProjectPill={showProjectPill} />
        ) : resolved.view === 'group' ? (
          <TasksGroups
            resolved={resolved}
            search={search}
            onClearFilters={() => setSearch(CLEAR_FILTERS)}
            showProjectPill={showProjectPill}
          />
        ) : (
          <TasksList
            resolved={resolved}
            search={search}
            onClearFilters={() => setSearch(CLEAR_FILTERS)}
            showProjectPill={showProjectPill}
          />
        )}
        {resolved.scope === 'focus' && <OutsideFocus resolved={resolved} search={search} />}
      </PageContent>
      {sheet.render()}
    </>
  );
}
