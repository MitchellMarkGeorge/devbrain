import type { ReactNode } from 'react';
import { Inert, PageContent } from '@renderer/components';
import { useSheet } from '@renderer/sheets/use-sheet';
import { TasksBoard } from './board/TasksBoard';
import { TasksGroups } from './group/TasksGroups';
import { TasksList } from './list/TasksList';
import { CLEAR_FILTERS, TASKS_SHEET_KINDS } from '../../api/search';
import { TasksHeader } from './TasksToolbar';
import { useTasksSearch } from '../../hooks/use-tasks-search';

export interface TasksViewProps {
  /**
   * Whether rows and cards show their project pill: on the tasks page (the default), whatever its
   * filter; not on a project's Tasks tab, where every task is that project's.
   */
  showProjectPill?: boolean;
  /** in place of the header's views: a project's tabs, on its Tasks tab */
  views?: ReactNode;
  /** draws the tasks but leaves them inert, the header still working: a trashed project's */
  inert?: boolean;
}

/**
 * The tasks views as a page draws them: the header (the views, Filter and Display, the filters) over the
 * list, the group view or the board, and the board's task sheet, each reading its state from the
 * `TasksSearchProvider` around it. The tasks page, and a project's Tasks tab with its project
 * fixed (`showProjectPill={false}`).
 */
export function TasksView({ showProjectPill = true, views, inert = false }: TasksViewProps) {
  const { search, resolved, setSearch } = useTasksSearch();
  // a card opens in the sheet beside the board (`resolved.sheet` is the board's alone)
  const sheet = useSheet({ id: resolved.sheet, kinds: TASKS_SHEET_KINDS });
  return (
    <>
      <TasksHeader resolved={resolved} setSearch={setSearch} views={views} />
      <Inert when={inert}>
        <PageContent layout="list" data-testid="page" data-view={resolved.view}>
          {resolved.view === 'board' ? (
            <TasksBoard
              resolved={resolved}
              onOpen={sheet.show}
              openId={sheet.id}
              showProjectPill={showProjectPill}
            />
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
        </PageContent>
        {sheet.render()}
      </Inert>
    </>
  );
}
