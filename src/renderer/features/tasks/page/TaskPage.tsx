import {
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import type { TaskListItem, TaskSummary } from '@common/types';
import { EditorTitle, Inert, PageFavoriteButton, Page, ScrollArea } from '@renderer/components';
import { SIZE } from '@renderer/styles/tokens';
import { ipc, trpc } from '@renderer/ipc';
import { NotFoundPage } from '@renderer/shared/components/NotFoundPage';
import { SectionPage } from '@renderer/shared/components/SectionPage';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useHistoryPosition } from '@renderer/shared/hooks/use-history-position';
import { useRecordView } from '@renderer/shared/hooks/use-record-view';
import { useConfirmRestore } from '@renderer/shared/hooks/use-confirm-restore';
import { TrashedActions, TrashedStatus } from '@renderer/shared/components/Trashed';
import { useTrashActions } from '@renderer/features/trash/hooks/use-trash-actions';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { isSynced } from '../api/queries';
import { taskRoute } from '../api/route-api';
import { TaskDetailMenu } from '../components/detail/TaskDetailMenu';
import { TaskNoteSection } from '../components/sections/TaskNoteSection';
import { TaskDescription } from '../components/sections/TaskDescription';
import { TaskProperties, type AddingProperty } from '../components/detail/TaskProperties';
import { TaskParentLine, TaskRail } from '../components/detail/TaskRail';
import { TaskSubtasksSection } from '../components/sections/TaskSubtasksSection';
import { ItemMentionsSection } from '@renderer/shared/components/ItemMentions';
import styles from './TaskPage.module.css';
import { useTaskActions } from '../hooks/use-task-actions';

/**
 * A task's page (`/app/$workspaceId/tasks/$taskId`, Figma `7158:6266` and its variants): the
 * title, the property rows (the time scheduled for it on the calendar among them), the description in the rich text editor (saved as you type), the
 * Subtasks (adding from their foot) and the task note (opening on its own page); the star and
 * the "…" menu in the header. A synced task's fields are
 * its provider's, so they are read-only here; its links stay editable. The route's loader has the
 * task before the first frame; a task deleted while it is open shows not-found.
 */
export function TaskPage() {
  const { taskId } = taskRoute.useParams();
  const task = useQuery({
    ...trpc.tasks.get.queryOptions({ id: taskId }),
    // a task trashed or converted from this page is gone for good: retrying would hold up the
    // mutation that refetches it (and the page leaves it anyway)
    retry: (failures, error) => ipcErrorCode(error) !== 'not_found' && failures < 3,
  });
  useRecordView(taskId);
  if (task.data === undefined) {
    if (task.isError && ipcErrorCode(task.error) === 'not_found') return <NotFoundPage />;
    // not loaded yet (the loader normally has it): the section's crumb, so the header is there
    return <SectionPage title="Tasks" />;
  }
  // a new task, a fresh page: the title and description start from it
  return <TaskPageContent key={task.data.id} task={task.data} />;
}

function TaskPageContent({ task }: { task: TaskListItem }) {
  const { workspaceId } = taskRoute.useParams();
  const router = useRouter();
  const navigate = useNavigate();
  const { canGoBack } = useHistoryPosition();
  const actions = useTaskActions();
  const showError = useMutationErrorToast();
  const confirmRestore = useConfirmRestore();
  const trashActions = useTrashActions();
  const [adding, setAdding] = useState<AddingProperty>(null);
  const layoutRef = useRef<HTMLDivElement>(null);
  const wide = useWide(layoutRef);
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

  function saveTitle(event: FocusEvent<HTMLHeadingElement>) {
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

  function onTitleKey(event: KeyboardEvent<HTMLHeadingElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === 'Escape') {
      event.currentTarget.textContent = task.title;
      event.currentTarget.blur();
    }
  }

  const properties = { task, parent, actions, adding, onAddingChange: setAdding };

  // the task is gone (to the trash, or for good): back where it was opened from, or to Tasks
  function leave() {
    if (canGoBack) router.history.back();
    else navigate({ to: '/app/$workspaceId/tasks', params: { workspaceId }, replace: true });
  }

  async function trash() {
    if (await actions.trash([task])) leave();
  }

  // one sync moved to the trash comes back detached, after asking
  async function restore() {
    if (!(await confirmRestore([task]))) return;
    ipc.archive.restoreTask
      .mutate({ id: task.id })
      .catch((error: unknown) => showError(error, 'Couldn’t restore the task'));
  }

  async function deleteForever() {
    if (await trashActions.remove({ ...task, entityType: 'tasks' })) leave();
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
            <TaskDetailMenu task={task} onAdd={setAdding} onTrash={() => trash()} />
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
        <div ref={layoutRef} className={styles.page} data-wide={wide ? '' : undefined}>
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
                  {/* beside the rail, only a subtask's parent is under the title */}
                  {wide && <TaskParentLine {...properties} />}
                </div>
                {/* too narrow for the rail: its properties as pill rows under the title */}
                {!wide && <TaskProperties {...properties} />}
                <TaskDescription task={task} className={styles.description} />
                <TaskSubtasksSection task={task} quiet />
                <TaskNoteSection task={task} />
                <ItemMentionsSection targetId={task.id} page />
              </Inert>
            </div>
            {wide && (
              <Inert
                when={trashed}
                render={<aside className={styles.rail} aria-label="Task details" />}
              >
                <TaskRail {...properties} />
              </Inert>
            )}
          </div>
        </div>
      </ScrollArea>
    </Page>
  );
}

/**
 * Whether the element is as wide as the content and the rail need (`detail-wide-min-width`),
 * measured before the first paint and again as it resizes with the window. A container query by measurement, as the page draws a different tree (the rail, or the
 * pill rows), not just another layout.
 */
function useWide(ref: RefObject<HTMLElement | null>): boolean {
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWide(element.clientWidth >= SIZE['detail-wide-min-width']);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return wide;
}
