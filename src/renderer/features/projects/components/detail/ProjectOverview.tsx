import type { CSSProperties, ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowRight, Notes, Flag, Add } from '@renderer/components/ui/icons';
import { TaskStatus, type Project, type ProjectStats } from '@common/types';
import {
  Button,
  Card,
  Icon,
  percentOf,
  ScrollArea,
  statusVar,
  StatusIcon,
  useFormat,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { useCreateNote } from '@renderer/features/notes/hooks/use-create-note';
import type { TasksSearch, StatusFilter } from '@renderer/features/tasks/api/search';
import { isSynced } from '@renderer/features/tasks/api/queries';
import { useCreateTask } from '@renderer/features/tasks/hooks/use-create-task';
import { overviewNotesQuery } from '../../api/queries';
import { projectRoute } from '../../api/route-api';
import styles from './ProjectPage.module.css';

/**
 * The Overview tab, laid out as Linear's project page: the project as a document on the left (its
 * header, whose description is the page's body), and a rail of cards on the right: Progress (the
 * percent, a bar split by status, and a row per status and for the overdue tasks, each opening the
 * Tasks tab on them, with "+" for a new task) and the latest notes. The tasks themselves are in the
 * Tasks tab, not listed here. The two scroll together, in the tab's own scroller under the tabs
 * (which stay put, as they do over Tasks and Notes); in a narrow window the rail goes under.
 */
export function ProjectOverview({ project, header }: { project: Project; header: ReactNode }) {
  const navigate = projectRoute.useNavigate();
  // a project in the trash has no active tasks to count (they went with it), and stats refuses it
  const stats = useQuery({
    ...trpc.projects.stats.queryOptions({ id: project.id }),
    enabled: project.archivedAt === null,
  }).data;
  // the Tasks tab, filtered: where the progress rows go
  const showTasks = (search: TasksLink) => navigate({ search: { tab: 'tasks', ...search } });

  return (
    <ScrollArea
      className={styles.overview}
      contentClassName={styles.overviewContent}
      data-testid="project-overview"
    >
      <div className={styles.layout}>
        <div className={styles.main}>{header}</div>
        <aside className={styles.rail} aria-label="Project at a glance">
          <ProgressSection project={project} stats={stats} onShow={showTasks} />
          <NotesSection
            project={project}
            onShowAll={() => navigate({ search: { tab: 'notes' } })}
          />
        </aside>
      </div>
    </ScrollArea>
  );
}

/** "Move Tasks Here": the tasks in no project, to move in from their menus. */
function MoveTasksHere() {
  const { workspaceId } = projectRoute.useParams();
  const navigate = useNavigate();
  return (
    <Button
      size="sm"
      className={styles.moveHere}
      onClick={() =>
        navigate({
          to: '/app/$workspaceId/tasks',
          params: { workspaceId },
          search: { project: 'none' },
        })
      }
    >
      Move Tasks Here
    </Button>
  );
}

function RailSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className={styles.railCard} render={<section aria-label={title} />}>
      <header className={styles.railHead}>
        <h2 className={styles.railTitle}>{title}</h2>
        {action}
      </header>
      {children}
    </Card>
  );
}

/** What a progress row opens the Tasks tab on. */
type TasksLink = Pick<TasksSearch, 'status' | 'statuses' | 'due'> & { view?: 'list' };

const SEGMENTS = [
  { status: TaskStatus.COMPLETED, label: 'Completed', key: 'numOfCompleted', filter: 'completed' },
  {
    status: TaskStatus.IN_PROGRESS,
    label: 'In progress',
    key: 'numOfInProgress',
    filter: 'in_progress',
  },
  {
    status: TaskStatus.NOT_STARTED,
    label: 'Not started',
    key: 'numOfNotStarted',
    filter: 'not_started',
  },
] as const satisfies readonly {
  status: TaskStatus;
  label: string;
  key: keyof ProjectStats;
  filter: StatusFilter;
}[];

/**
 * The percent large with "N of M tasks done", one bar split by status, then a row per status and
 * one for the overdue tasks: each opens the Tasks tab on its tasks (the overdue ones in the list
 * view, where overdue subtasks show too; the board lists top-level tasks). "+" opens New task with
 * the project filled in, and a project with no tasks offers "Move Tasks Here"; a synced project's
 * tasks are its provider's, so it has neither.
 */
function ProgressSection({
  project,
  stats,
  onShow,
}: {
  project: Project;
  stats: ProjectStats | undefined;
  onShow: (search: TasksLink) => void;
}) {
  const createTask = useCreateTask();
  const synced = isSynced(project);
  const total = stats?.totalTasks ?? 0;
  return (
    <RailSection
      title="Progress"
      action={
        !synced && (
          <Button
            size="icon-sm"
            variant="ghost"
            icon={Add}
            aria-label="New task"
            onClick={() => createTask({ defaults: { projectId: project.id } })}
          />
        )
      }
    >
      {!stats ? null : total === 0 ? (
        <div data-testid="project-no-tasks">
          <p className={styles.quiet}>No tasks in this project yet.</p>
          {!synced && <MoveTasksHere />}
        </div>
      ) : (
        <>
          <div className={styles.progressFigure}>
            <span className={styles.percent}>
              {percentOf(stats.numOfCompleted, total)}
              <span className={styles.percentSign}>%</span>
            </span>
            <span className={styles.quiet}>
              {stats.numOfCompleted} of {total} tasks done
            </span>
          </div>
          <div
            className={styles.bar}
            role="img"
            aria-label={SEGMENTS.map((s) => `${stats[s.key]} ${s.label.toLowerCase()}`).join(', ')}
          >
            {SEGMENTS.map(
              (segment) =>
                stats[segment.key] > 0 && (
                  <span
                    key={segment.status}
                    style={
                      {
                        flexGrow: stats[segment.key],
                        '--segment': statusVar(segment.status),
                      } as CSSProperties
                    }
                  />
                ),
            )}
          </div>
          <ul className={styles.statRows}>
            {SEGMENTS.map((segment) => (
              <li key={segment.status}>
                <button
                  type="button"
                  // Completed is a view of its own; an open status, the Status filter
                  onClick={() =>
                    onShow(
                      segment.filter === 'completed'
                        ? { status: 'completed' }
                        : { statuses: [segment.filter] },
                    )
                  }
                >
                  <StatusIcon status={segment.status} size={12} />
                  <span>{segment.label}</span>
                  <span className={styles.statCount}>{stats[segment.key]}</span>
                </button>
              </li>
            ))}
            {stats.numOfOverdue > 0 && (
              <li>
                <button
                  type="button"
                  data-tone="overdue"
                  onClick={() => onShow({ due: 'overdue', view: 'list' })}
                >
                  <Icon icon={Flag} size={12} />
                  <span>{stats.numOfOverdue} overdue</span>
                  <Icon icon={ArrowRight} size={12} className={styles.statCount} />
                </button>
              </li>
            )}
          </ul>
        </>
      )}
    </RailSection>
  );
}

/** The latest notes as a short list of titles and when they were edited, "+" for a new one. */
function NotesSection({ project, onShowAll }: { project: Project; onShowAll: () => void }) {
  const openEntity = useOpenEntity();
  const createNote = useCreateNote();
  const { formatRelative } = useFormat('minute');
  const notes = useQuery(overviewNotesQuery(project.id)).data?.items ?? [];
  return (
    <RailSection
      title="Notes"
      action={
        <Button
          size="icon-sm"
          variant="ghost"
          icon={Add}
          aria-label="New note"
          onClick={() => createNote({ projectId: project.id })}
        />
      }
    >
      {notes.length === 0 ? (
        <p className={styles.quiet}>No notes in this project yet.</p>
      ) : (
        <>
          <ul className={styles.notes}>
            {notes.map((note) => (
              <li key={note.id}>
                <button type="button" onClick={() => openEntity({ id: note.id })}>
                  <Icon icon={Notes} size={14} />
                  <span className={styles.noteTitle}>{note.title || 'Untitled'}</span>
                  <span className={styles.noteTime}>{formatRelative(note.updatedAt)}</span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className={styles.railLink} onClick={onShowAll}>
            All notes
            <Icon icon={ArrowRight} size={12} />
          </button>
        </>
      )}
    </RailSection>
  );
}
