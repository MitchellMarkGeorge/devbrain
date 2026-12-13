import { useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowRight, Calendar, Flag, Tasks } from '@renderer/components/ui/icons';
import { fromDateString, toDateString } from '@common/dates';
import { LinkState, ProjectStatus, TaskStatus, type DateString } from '@common/types';
import type { Project, ProjectStats } from '@common/types';
import {
  Button,
  DatePicker,
  DateRange,
  EditorTitle,
  EntityPill,
  Icon,
  PROJECT_STATUS_LABELS,
  ProjectStatusIcon,
  PropertyAddMenu,
  PropertyField,
  PropertyGroup,
  PropertyList,
  PropertyRow,
  PropertyValue,
  PROVIDER_LABELS,
  percentOf,
  providerOf,
  ScrollArea,
  SourcePill,
  statusVar,
  SyncedBadge,
  useFormat,
  usePageSize,
  type PropertyRowAddItem,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { ItemMentionsPill } from '@renderer/shared/components/ItemMentions';
import type { TasksSearch } from '@renderer/features/tasks/api/search';
import { isSynced } from '@renderer/features/tasks/api/queries';
import { DatePill } from '@renderer/features/tasks/components/menus/pickers';
import { projectRoute } from '../../api/route-api';
import { ProjectTile } from '../colour';
import { ProjectStatusPill } from '../ProjectStatusPill';
import { useProjectActions } from '../../hooks/use-project-actions';
import { ProjectDescription } from './ProjectDescription';
import styles from './ProjectPage.module.css';

/**
 * The Overview tab, laid out as a task's page: the project as a document in a centred column (its
 * tile and name, what mentions it, then its description, the page's body) and, where the page is
 * wide (`usePageSize()`), a quiet rail beside it of two plain groups as the task page's
 * (`TaskRail`): Properties (status, start, due, and its source when synced) and Progress (the
 * percent, "3 of 12 done", a bar split by status, and the overdue tasks when there are any). Where
 * the page is narrow the rail goes, and the same are pills under the name. The tasks and notes are
 * in their tabs. It scrolls in its own scroller under the tabs.
 */
export function ProjectOverview({ project }: { project: Project }) {
  const wide = usePageSize() === 'wide';
  const pills = useProjectPills(project);
  return (
    <ScrollArea
      className={styles.overview}
      contentClassName={styles.overviewContent}
      viewportProps={{ 'data-slot': 'page-scroll' } as object}
      data-testid="project-overview"
    >
      <div className={styles.layout}>
        <div className={styles.main}>
          <div className={styles.titleBlock}>
            <div className={styles.titleRow}>
              <ProjectTile
                color={project.color}
                disabled={pills.synced}
                onChange={(color) => pills.actions.update(project, { color })}
              />
              <ProjectTitle project={project} />
            </div>
            {/* beside the rail, only what mentions it is under the name */}
            {wide && (
              <div className={styles.links}>
                <ItemMentionsPill targetId={project.id} />
              </div>
            )}
          </div>
          {!wide && <ProjectPropertyRows pills={pills} />}
          <ProjectDescription project={project} />
        </div>
        {wide && (
          <aside className={styles.rail} aria-label="Project details">
            <ProjectRail pills={pills} />
          </aside>
        )}
      </div>
    </ScrollArea>
  );
}

/**
 * The project's name, an `EditorTitle` saved as a task's is: on leaving it or Enter, if it changed
 * and isn't empty; Escape puts it back. A synced project's is its provider's.
 */
function ProjectTitle({ project }: { project: Project }) {
  const actions = useProjectActions();
  const synced = isSynced(project);
  function save(event: FocusEvent<HTMLHeadingElement>) {
    const title = (event.currentTarget.textContent ?? '').trim();
    if (title === project.title) return;
    if (title === '') event.currentTarget.textContent = project.title;
    else actions.update(project, { title });
  }
  function onKey(event: KeyboardEvent<HTMLHeadingElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === 'Escape') {
      event.currentTarget.textContent = project.title;
      event.currentTarget.blur();
    }
  }
  return (
    <EditorTitle
      // keyed on the name, so a rename elsewhere (or a sync) shows here
      key={project.title}
      size="page"
      placeholder="Project name"
      contentEditable={!synced}
      suppressContentEditableWarning
      spellCheck={false}
      aria-label="Name"
      onBlur={save}
      onKeyDown={onKey}
    >
      {project.title}
    </EditorTitle>
  );
}

// the dates "+ Add" offers while they are unset
const ADD_ITEMS: PropertyRowAddItem[] = [
  { key: 'start', label: 'Start date', icon: Calendar },
  { key: 'due', label: 'Due date', icon: Calendar },
];

/** What Progress opens the Tasks tab on: all of them, or the overdue ones. */
type TasksLink = Pick<TasksSearch, 'due'> & { view?: 'list' };

/**
 * The project's properties as the rail and the pill rows both draw them, as the task page's
 * `useTaskPills`: each value the pill that opens its picker (or, for a synced project, a plain
 * value: its fields are its provider's), the stats, and what "+ Add" offers.
 */
function useProjectPills(project: Project) {
  const { now, formatDate } = useFormat('minute');
  const actions = useProjectActions();
  const navigate = projectRoute.useNavigate();
  const synced = isSynced(project);
  const trashed = project.archivedAt !== null;
  const external = project.external ?? null;
  const detached = external?.state === LinkState.DETACHED;
  // a date just added from "+ Add": its pill shows, with its picker open
  const [adding, setAdding] = useState<'start' | 'due' | null>(null);
  const closeAdding = (open: boolean) => !open && setAdding(null);
  // a project in the trash has no active tasks to count (they went with it), and stats refuses it
  const stats = useQuery({
    ...trpc.projects.stats.queryOptions({ id: project.id }),
    enabled: !trashed,
    retry: false,
  }).data;
  const day = (date: DateString | null) => (date ? fromDateString(date) : null);
  const tone = dueToneOf(project, now);
  const setDate = (field: 'startDate' | 'dueDate', date: Date | null) =>
    actions.update(project, { [field]: date ? toDateString(date) : null });

  const status = synced ? (
    <PropertyValue glyph={<ProjectStatusIcon status={project.status} size={12} />}>
      {PROJECT_STATUS_LABELS[project.status]}
    </PropertyValue>
  ) : (
    <ProjectStatusPill
      status={project.status}
      onChange={(next) => actions.setStatus(project, next)}
    />
  );

  const dateValue = (date: DateString, label: string, dateTone?: 'today' | 'overdue') => (
    <PropertyValue glyph={Calendar} tone={dateTone} aria-label={`${label} ${formatDate(date)}`}>
      {formatDate(date)}
    </PropertyValue>
  );
  const start = synced
    ? project.startDate && dateValue(project.startDate, 'Starts')
    : (project.startDate || adding === 'start') && (
        <DatePill
          value={day(project.startDate)}
          placeholder="Start date"
          defaultOpen={adding === 'start'}
          onOpenChange={closeAdding}
          onChange={(date) => setDate('startDate', date)}
        />
      );
  const due = synced
    ? project.dueDate && dateValue(project.dueDate, 'Due', tone)
    : (project.dueDate || adding === 'due') && (
        <DatePill
          value={day(project.dueDate)}
          placeholder="Due date"
          tone={tone}
          defaultOpen={adding === 'due'}
          onOpenChange={closeAdding}
          onChange={(date) => setDate('dueDate', date)}
        />
      );
  // the pill rows draw the two dates as one range
  const dates = synced ? (
    <>
      {start}
      {due}
    </>
  ) : (
    <>
      {(project.dueDate || project.startDate) && (
        <DateRange
          start={project.startDate ? formatDate(project.startDate) : undefined}
          due={project.dueDate ? formatDate(project.dueDate) : 'Due date'}
          dueTone={tone}
          startPrompt={false}
          duePicker={
            <DatePicker
              today={now}
              value={project.dueDate ? fromDateString(project.dueDate) : undefined}
              onChange={(date) => setDate('dueDate', date ?? null)}
              onClear={project.dueDate ? () => setDate('dueDate', null) : undefined}
            />
          }
          startPicker={
            <DatePicker
              today={now}
              value={project.startDate ? fromDateString(project.startDate) : undefined}
              onChange={(date) => setDate('startDate', date ?? null)}
              onClear={project.startDate ? () => setDate('startDate', null) : undefined}
            />
          }
        />
      )}
      {adding === 'due' && !project.dueDate && due}
      {adding === 'start' && !project.startDate && start}
    </>
  );

  const addItems = trashed
    ? []
    : ADD_ITEMS.filter(
        (item) =>
          !synced &&
          ((item.key === 'start' && !project.startDate) ||
            (item.key === 'due' && !project.dueDate)),
      );

  return {
    project,
    actions,
    synced,
    trashed,
    external,
    detached,
    stats,
    status,
    start,
    due,
    dates,
    addItems,
    onAdd: (key: string) => setAdding(key as 'start' | 'due'),
    // the Tasks tab, filtered: where the progress rows go
    showTasks: (search: TasksLink) => navigate({ search: { tab: 'tasks', ...search } }),
  };
}

type ProjectPills = ReturnType<typeof useProjectPills>;

// a due date's tone, as a task's: today or overdue, until the project is done
function dueToneOf(project: Project, now: Date): 'today' | 'overdue' | undefined {
  if (!project.dueDate || project.status === ProjectStatus.COMPLETED) return undefined;
  const today = toDateString(now);
  return project.dueDate < today ? 'overdue' : project.dueDate === today ? 'today' : undefined;
}

/**
 * The rail beside the document: only what a project is (its status and dates, and where it comes
 * from for a synced one) and how far along it is. Everything else has a home of its own: the
 * colour on the tile, the notes in the Notes tab, the tasks by status in the Tasks tab.
 */
function ProjectRail({ pills }: { pills: ProjectPills }) {
  const { external } = pills;
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  return (
    <div className={styles.railGroups}>
      <PropertyGroup label="Properties">
        <PropertyList>
          <PropertyField label="Status">{pills.status}</PropertyField>
          {pills.start && <PropertyField label="Start">{pills.start}</PropertyField>}
          {pills.due && <PropertyField label="Due">{pills.due}</PropertyField>}
          {external && (
            <PropertyField label="Source">
              <SourcePill
                provider={providerOf(external)}
                detached={pills.detached}
                onClick={() => openUrl({ url: external.url })}
              >
                {PROVIDER_LABELS[providerOf(external) ?? 'linear']}
              </SourcePill>
            </PropertyField>
          )}
        </PropertyList>
        {pills.addItems.length > 0 && (
          <div className={styles.railAdd}>
            <PropertyAddMenu items={pills.addItems} onAdd={pills.onAdd} />
          </div>
        )}
      </PropertyGroup>
      {!pills.trashed && pills.stats && (
        <PropertyGroup label="Progress">
          <Progress pills={pills} />
        </PropertyGroup>
      )}
    </div>
  );
}

/**
 * The properties as pill rows under the name, where the page is too narrow for the rail: status,
 * the dates as one range and how far along it is ("3 of 12 done", opening the Tasks tab), the
 * overdue tasks when there are any, then "+ Add"; on the second line where it comes from (Linear)
 * and what mentions it.
 */
function ProjectPropertyRows({ pills }: { pills: ProjectPills }) {
  const { external, stats } = pills;
  const total = stats?.totalTasks ?? 0;
  return (
    <PropertyRow
      properties={
        <>
          {pills.status}
          {pills.dates}
          {stats && !pills.trashed && total > 0 && (
            <EntityPill interactive glyph={Tasks} onClick={() => pills.showTasks({})}>
              {stats.numOfCompleted} of {total} done
            </EntityPill>
          )}
          {stats && !pills.trashed && stats.numOfOverdue > 0 && (
            <EntityPill
              interactive
              glyph={Flag}
              tone="overdue"
              onClick={() => pills.showTasks({ due: 'overdue', view: 'list' })}
            >
              {stats.numOfOverdue} overdue
            </EntityPill>
          )}
        </>
      }
      links={
        <>
          {external && (
            <SyncedBadge
              state={pills.detached ? 'detached' : 'synced'}
              provider={providerOf(external)}
            >
              {pills.detached ? 'Detached from ' : ''}
              {PROVIDER_LABELS[providerOf(external) ?? 'linear']}
            </SyncedBadge>
          )}
          <ItemMentionsPill targetId={pills.project.id} />
        </>
      }
      addItems={pills.addItems}
      onAdd={pills.onAdd}
    />
  );
}

// the bar's segments, in the order the work moves
const SEGMENTS = [
  { status: TaskStatus.COMPLETED, label: 'completed', key: 'numOfCompleted' },
  { status: TaskStatus.IN_PROGRESS, label: 'in progress', key: 'numOfInProgress' },
  { status: TaskStatus.NOT_STARTED, label: 'not started', key: 'numOfNotStarted' },
] as const satisfies readonly { status: TaskStatus; label: string; key: keyof ProjectStats }[];

/**
 * How far along it is, in the rail: the percent and "3 of 12 done", one bar split by status, and,
 * only when there are some, the overdue tasks in the date's red, opening them in the Tasks tab.
 * A project with no tasks says so, with Move tasks here (not for a synced one, whose tasks are its
 * provider's).
 */
function Progress({ pills }: { pills: ProjectPills }) {
  const { stats, synced, showTasks } = pills;
  if (!stats) return null;
  const total = stats.totalTasks;
  if (total === 0) {
    return (
      <div className={styles.progress} data-testid="project-no-tasks">
        <p className={styles.quiet}>No tasks yet.</p>
        {!synced && <MoveTasksHere />}
      </div>
    );
  }
  return (
    <div className={styles.progress}>
      <div className={styles.progressFigure}>
        <span className={styles.percent}>{percentOf(stats.numOfCompleted, total)}%</span>
        <span className={styles.quiet}>
          {stats.numOfCompleted} of {total} done
        </span>
      </div>
      <div
        className={styles.bar}
        role="img"
        aria-label={SEGMENTS.map((s) => `${stats[s.key]} ${s.label}`).join(', ')}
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
      {stats.numOfOverdue > 0 && (
        <button
          type="button"
          className={styles.overdue}
          onClick={() => showTasks({ due: 'overdue', view: 'list' })}
        >
          <Icon icon={Flag} size={12} />
          {stats.numOfOverdue} overdue
          <Icon icon={ArrowRight} size={12} />
        </button>
      )}
    </div>
  );
}

/** "Move tasks here": the tasks in no project, to move in from their menus. */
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
      Move tasks here
    </Button>
  );
}
