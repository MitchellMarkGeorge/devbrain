import { useState, type FocusEvent, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { AnimatePresence } from 'motion/react';
import type { TaskListItem, TaskSummary } from '@common/types';
import {
  EditorTitle,
  Inert,
  PageFavoriteButton,
  Page,
  ScrollArea,
  usePageSize,
  PageContent,
} from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { NotFoundPage } from '@renderer/shared/components/NotFoundPage';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { goBack } from '@renderer/shared/lib/go-back';
import { useHistoryPosition } from '@renderer/shared/hooks/use-history-position';
import { useRecordView } from '@renderer/shared/hooks/use-record-view';
import { useConfirmRestore } from '@renderer/shared/hooks/use-confirm-restore';
import { TrashedActions, TrashedStatus } from '@renderer/shared/components/Trashed';
import { useTrashActions } from '@renderer/features/trash/hooks/use-trash-actions';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { useSheet } from '@renderer/sheets/use-sheet';
import type { SheetId } from '@renderer/shared/lib/sheet';
import { isSynced } from '../api/queries';
import { TASK_PAGE_SHEET_KINDS } from '../api/search';
import { taskRoute } from '../api/route-api';
import { TaskDetailMenu } from '../components/detail/TaskDetailMenu';
import { TaskDescription } from '../components/sections/TaskDescription';
import { TaskProperties, type AddingProperty } from '../components/detail/TaskProperties';
import { RailColumn } from '../components/detail/page-motion';
import { TaskParentLine, TaskRail, TaskTitlePills } from '../components/detail/TaskRail';
import { TaskSubtasksSection } from '../components/sections/TaskSubtasksSection';
import styles from './TaskPage.module.css';
import { useTaskActions } from '../hooks/use-task-actions';
import { TaskPageLoading } from './TaskPageLoading';
import { LoadError } from '@renderer/shared/components/LoadError';

/**
 * A task's page (`/app/$workspaceId/tasks/$taskId`; the Quiet proposal's task page,
 * docs/design-system/proposals/quiet/pages.md): the title with nothing over it, a subtask's
 * parent, its task note and what mentions it as a row of pills under it ("Subtask of"; "Task
 * note", opening the note in the sheet beside the page, as the note it links to does; "2
 * mentions", opening the list), as a note's page has;
 * the description in the
 * rich text editor (saved as you type), then its Subtasks (a tree in the order chosen, adding from
 * their foot). Beside them where the page is wide, the rail: its Properties (the time scheduled
 * for it on the calendar among them) and, for a synced task, where it comes from; narrower, the
 * properties are pills under the title (the parent on its own line over them), the task note and
 * the mentions ending their links. The
 * star and the "…" menu are in the header. A synced task's fields are its provider's, so they are
 * read-only here; its links stay editable. The route's loader has the task before the first
 * frame; a task deleted while it is open shows not-found.
 */
export function TaskPage() {
  const { taskId } = taskRoute.useParams();
  const task = useQuery(trpc.tasks.get.queryOptions({ id: taskId }));
  // a visit to what is there: once it has loaded, not to an id that names nothing
  useRecordView(taskId, task.data !== undefined);
  if (task.data === undefined) {
    // the page's own not-found (gone, or deleted while open), and for any other failure its own
    // error, in its frame, with Retry
    if (task.isError && ipcErrorCode(task.error) === 'not_found') return <NotFoundPage />;
    if (task.isError) {
      return (
        <Page title="Tasks">
          <PageContent>
            <LoadError
              title="This task couldn’t be loaded"
              onRetry={() => void task.refetch()}
              retrying={task.isFetching}
            />
          </PageContent>
        </Page>
      );
    }
    // read by the loader for a moment at most: until it arrives, the page with its data left out
    return <TaskPageLoading />;
  }
  // a new task, a fresh page: the title and description start from it
  return <TaskPageContent key={task.data.id} task={task.data} />;
}

function TaskPageContent({ task }: { task: TaskListItem }) {
  const { workspaceId } = taskRoute.useParams();
  // its task note, or the note it links to, in the sheet beside the page (?sheet=nte_…)
  const search = taskRoute.useSearch();
  const sheet = useSheet({ id: search.sheet, kinds: TASK_PAGE_SHEET_KINDS });
  const openEntity = useOpenEntity();
  // a note in the sheet; anything else (its event, its parent) where it lives
  const open = (target: Parameters<typeof openEntity>[0]) =>
    'id' in target && sheet.accepts(target.id as SheetId)
      ? sheet.show(target.id as SheetId)
      : openEntity(target);
  const router = useRouter();
  const navigate = useNavigate();
  const { canGoBack } = useHistoryPosition();
  const actions = useTaskActions();
  const showError = useMutationErrorToast();
  const confirmRestore = useConfirmRestore();
  const trashActions = useTrashActions();
  const [adding, setAdding] = useState<AddingProperty>(null);
  // wide enough for the rail beside the content (`page-wide`); narrower, pill rows under the title
  const wide = usePageSize() === 'wide';
  // the layout has changed since the page was drawn (a sheet docked beside it): what arrives
  // then fades in; what the page loads with is there at once
  const [loadedWide] = useState(wide);
  const [swapped, setSwapped] = useState(false);
  if (!swapped && wide !== loadedWide) setSwapped(true);
  const synced = isSynced(task);
  // opened from Trash: shown as it is, read-only, until it's restored
  const trashed = task.archivedAt !== null;

  const parentQuery = useQuery({
    ...trpc.tasks.get.queryOptions({ id: task.parentTaskId! }),
    enabled: task.parentTaskId !== null,
  });
  const parent: TaskSummary | null = parentQuery.data
    ? { id: parentQuery.data.id, title: parentQuery.data.title, status: parentQuery.data.status }
    : null;

  function saveTitle(event: FocusEvent<HTMLElement>) {
    const title = (event.currentTarget.textContent ?? '').trim();
    if (title === task.title) return;
    if (title === '') {
      event.currentTarget.textContent = task.title;
      return;
    }
    ipc.tasks.update
      .mutate({ id: task.id, title })
      .catch((error: unknown) => showError(error, 'Couldn’t rename the task'));
  }

  function onTitleKey(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === 'Escape') {
      event.currentTarget.textContent = task.title;
      event.currentTarget.blur();
    }
  }

  const properties = { task, parent, actions, adding, onAddingChange: setAdding, onOpen: open };

  // the task is going (to the trash, or for good): back where it was opened from, or to Tasks;
  // resolves once that page is drawn
  function leave(): Promise<void> {
    if (canGoBack) return goBack(router);
    return navigate({ to: '/app/$workspaceId/tasks', params: { workspaceId }, replace: true });
  }

  async function trash() {
    if (await actions.trash([task])) await leave();
  }

  // one sync moved to the trash comes back detached, after asking
  async function restore() {
    if (!(await confirmRestore([task]))) return;
    ipc.archive.restoreTask
      .mutate({ id: task.id })
      .catch((error: unknown) => showError(error, 'Couldn’t restore the task'));
  }

  // leaves once confirmed, then deletes: nothing on screen asks for the task once it is gone
  function deleteForever() {
    return trashActions.remove({ ...task, entityType: 'tasks' }, { leave });
  }

  return (
    <Page
      title={task.title}
      actions={
        trashed ? (
          <TrashedActions onRestore={() => void restore()} onDelete={() => void deleteForever()} />
        ) : (
          <>
            <PageFavoriteButton
              favorite={task.favoritedAt !== null}
              onFavoriteChange={(favorite) => actions.setFavorite([task], favorite)}
            />
            <TaskDetailMenu
              task={task}
              onAdd={setAdding}
              onTrash={() => trash()}
              onOpenNote={open}
            />
          </>
        )
      }
    >
      {/* the page's scroller (PAGE_SCROLLER_SELECTOR), as a document page's */}
      <ScrollArea
        className={styles.scroll}
        contentClassName={styles.scrollContent}
        viewportProps={{ 'data-slot': 'page-scroll' } as object}
        data-testid="task-page"
      >
        <div className={styles.page}>
          <div className={styles.layout}>
            <div className={styles.content}>
              {/* inert while trashed: shown, not editable; Restore is in the title bar */}
              <Inert
                when={trashed}
                render={<div className={styles.content} />}
                data-trashed={trashed ? '' : undefined}
              >
                <div className={styles.titleBlock}>
                  <EditorTitle
                    size="page"
                    // keyed on the title, so a rename elsewhere (or a sync) shows here
                    key={task.title}
                    placeholder="Task title"
                    contentEditable={!synced}
                    suppressContentEditableWarning
                    spellCheck={false}
                    aria-label="Title"
                    onBlur={saveTitle}
                    onKeyDown={onTitleKey}
                  >
                    {task.title}
                  </EditorTitle>
                  {task.archivedAt && <TrashedStatus archivedAt={task.archivedAt} />}
                  {/* beside the rail, one row of pills as a note's: a subtask's parent, its task
                      note and what mentions it. Too narrow for the rail, the parent alone, then
                      its properties' pill row in that row's place (the other two end its links),
                      so the pills under the title stay where they are as the page narrows */}
                  {wide ? (
                    <TaskTitlePills {...properties} className={styles.pills} />
                  ) : (
                    <>
                      <TaskParentLine {...properties} />
                      <TaskProperties {...properties} onPage arrive={swapped} />
                    </>
                  )}
                </div>
                <TaskDescription task={task} className={styles.description} />
                {/* directly under the title (the h1), so their headings are h2 */}
                <TaskSubtasksSection task={task} quiet tone="default" headingLevel={2} />
              </Inert>
            </div>
            {/* its column closes up as the page narrows and opens as it widens (`RailColumn`);
                a page that loads wide draws it at once */}
            <AnimatePresence initial={false}>
              {wide && (
                <RailColumn key="rail" className={styles.railColumn}>
                  <Inert
                    when={trashed}
                    render={<aside className={styles.rail} aria-label="Task details" />}
                  >
                    <TaskRail {...properties} />
                  </Inert>
                </RailColumn>
              )}
            </AnimatePresence>
          </div>
        </div>
      </ScrollArea>
      {sheet.render()}
    </Page>
  );
}
