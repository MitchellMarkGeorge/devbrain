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
import {
  Card,
  EditorTitle,
  EntityPill,
  Inert,
  PageFavoriteButton,
  Page,
  PillHoverCard,
  PROVIDER_LABELS,
  providerOf,
  resolveColor,
  ScrollArea,
  SourcePill,
} from '@renderer/components';
import { SIZE } from '@renderer/styles/tokens';
import { ItemMentionsSection } from '@renderer/shared/components/ItemMentions';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { ipc, trpc } from '@renderer/ipc';
import { NotFoundPage } from '@renderer/shared/components/NotFoundPage';
import { SectionPage } from '@renderer/shared/components/SectionPage';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useHistoryPosition } from '@renderer/shared/hooks/use-history-position';
import { useRecordView } from '@renderer/shared/hooks/use-record-view';
import { useConfirmRestore } from '@renderer/shared/hooks/use-confirm-restore';
import { TrashedNotice } from '@renderer/shared/components/TrashedNotice';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { isSynced } from '../api/queries';
import { useSheet } from '@renderer/sheets/use-sheet';
import { taskRoute } from '../api/route-api';
import { TASK_PAGE_SHEET_KINDS } from '../api/search';
import { TaskDetailMenu } from '../components/detail/TaskDetailMenu';
import { TaskNoteSection } from '../components/sections/TaskNoteSection';
import { TaskDescription } from '../components/sections/TaskDescription';
import { TaskProperties, type AddingProperty } from '../components/detail/TaskProperties';
import { TaskPropertyList } from '../components/detail/TaskPropertyList';
import { TaskSourceCard } from '../components/detail/TaskSourceCard';
import styles from './TaskPage.module.css';
import { TaskSubtasksSection } from '../components/sections/TaskSubtasksSection';
import { useTaskActions } from '../hooks/use-task-actions';

/**
 * A task's page (`/app/$workspaceId/tasks/$taskId`, Figma `7158:6266` and its variants): the
 * title, the property rows (the time scheduled for it on the calendar among them), the description in the rich text editor (saved as you type), the
 * Subtasks and the task note (opening in the sheet beside the page, `?sheet=nte_…`); the star and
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
  const [adding, setAdding] = useState<AddingProperty>(null);
  const openEntity = useOpenEntity();
  const layoutRef = useRef<HTMLDivElement>(null);
  const wide = useWide(layoutRef);
  const synced = isSynced(task);
  // opened from Trash: shown as it is, read-only, until it's restored
  const trashed = task.archivedAt !== null;

  // the task note in the sheet beside the page (?sheet=nte_…)
  const search = taskRoute.useSearch();
  const sheet = useSheet({ id: search.sheet, kinds: TASK_PAGE_SHEET_KINDS });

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

  async function trash() {
    if (!(await actions.trash([task]))) return;
    if (canGoBack) router.history.back();
    else navigate({ to: '/app/$workspaceId/tasks', params: { workspaceId }, replace: true });
  }

  const properties = { task, parent, actions, adding, onAddingChange: setAdding };
  const external = task.external ?? null;
  return (
    <Page
      title={task.title}
      actions={
        !trashed && (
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
        <div ref={layoutRef} className={styles.layout} data-wide={wide ? '' : undefined}>
          <div className={styles.content}>
            {trashed && (
              <TrashedNotice
                noun="task"
                // one sync moved to the trash comes back detached, after asking
                onRestore={() =>
                  void confirmRestore([task]).then((ok) => {
                    if (!ok) return;
                    ipc.archive.restoreTask
                      .mutate({ id: task.id })
                      .catch((error: unknown) => showError(error, 'Couldn’t restore the task'));
                  })
                }
              />
            )}
            {/* inert while trashed: shown, not editable; the notice above stays live */}
            <Inert
              when={trashed}
              render={<div className={styles.content} />}
              data-trashed={trashed ? '' : undefined}
            >
              <div className={styles.titleBlock}>
                {(task.project || external) && (
                  <div className={styles.crumbs}>
                    {task.project && (
                      <EntityPill
                        interactive
                        entity={{
                          type: 'project',
                          title: task.project.title,
                          color: resolveColor(task.project.color, 'blue') ?? 'blue',
                        }}
                        onClick={() => task.project && openEntity({ id: task.project.id })}
                      />
                    )}
                    {external && (
                      <PillHoverCard target={{ type: 'source', title: task.title, external }}>
                        <SourcePill provider={providerOf(external)}>
                          {external.key || PROVIDER_LABELS[providerOf(external) ?? 'linear']}
                        </SourcePill>
                      </PillHoverCard>
                    )}
                  </div>
                )}
                <EditorTitle
                  // keyed on the title, so a rename elsewhere (or a sync) shows here
                  key={task.title}
                  size="page"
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
                {/* too narrow for the rail: its properties as pills under the title */}
                {!wide && <TaskProperties {...properties} />}
              </div>
              <TaskDescription task={task} />
              <TaskSubtasksSection task={task} />
              <TaskNoteSection task={task} onOpenNote={sheet.show} />
              {/* the pill rows have the mentions as a pill; beside the rail, a section */}
              {wide && <ItemMentionsSection targetId={task.id} />}
            </Inert>
          </div>
          {wide && (
            <Inert
              when={trashed}
              render={<aside className={styles.rail} aria-label="Task details" />}
            >
              <Card
                size="compact"
                className={styles.railCard}
                render={<section aria-label="Properties" />}
              >
                <span className={styles.railLabel}>Properties</span>
                <TaskPropertyList {...properties} />
              </Card>
              {external && (
                <TaskSourceCard
                  task={task}
                  className={styles.railCard}
                  labelClassName={styles.railLabel}
                />
              )}
            </Inert>
          )}
        </div>
      </ScrollArea>
      {sheet.render()}
    </Page>
  );
}

/**
 * Whether the element is as wide as the content and the rail need (`detail-wide-min-width`),
 * measured before the first paint and again as it resizes: the window, or a sheet docked beside
 * the page. A container query by measurement, as the page draws a different tree, not just
 * another layout.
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
