import { useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { DateTime } from 'luxon';
import { ArrowRight, Calendar, Notes, Flag, Tasks } from '@renderer/components/ui/icons';
import { fromDateString, toDateString } from '@common/dates';
import { LinkState, ProjectStatus, TaskStatus, type DateString } from '@common/types';
import type { Project, ProjectStats } from '@common/types';
import {
  Button,
  DatePicker,
  DateRange,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  EditorTitle,
  EntityPill,
  Icon,
  PillPopover,
  PROJECT_STATUS_LABELS,
  ProjectGlyph,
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
  StatusIcon,
  SyncedBadge,
  useFormat,
  usePageSize,
  type PropertyRowAddItem,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { ItemMentionsPill } from '@renderer/shared/components/ItemMentions';
import { swatchOf } from '@renderer/shared/lib/workspace/colors';
import type { TasksSearch, StatusFilter } from '@renderer/features/tasks/api/search';
import { isSynced } from '@renderer/features/tasks/api/queries';
import { DatePill } from '@renderer/features/tasks/components/menus/pickers';
import { overviewNotesQuery } from '../../api/queries';
import { projectRoute } from '../../api/route-api';
import { ColourItems, ProjectTile, swatchName } from '../colour';
import { ProjectStatusPill } from '../ProjectStatusPill';
import { useProjectActions } from '../../hooks/use-project-actions';
import { ProjectDescription } from './ProjectDescription';
import styles from './ProjectPage.module.css';

/**
 * The Overview tab, laid out as a task's page: the project as a document in a centred column (its
 * tile and name, what mentions it, then its description, the page's body) and, where the page is
 * wide (`usePageSize()`), a rail beside it of plain groups as the task page's (`TaskRail`):
 * Properties (status, start, due, colour), Progress (the percent, a bar split by status, a row per
 * status and for the overdue tasks, each opening the Tasks tab on them), Notes (the three edited
 * last, and All notes) and, for a synced project, Linear. Where the page is narrow the rail goes,
 * and the properties are pill rows under the name, Progress a pill that opens the same rows. The
 * tasks themselves are in the Tasks tab. It scrolls in its own scroller under the tabs.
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

/** What a progress row opens the Tasks tab on. */
type TasksLink = Pick<TasksSearch, 'status' | 'statuses' | 'due'> & { view?: 'list' };

/**
 * The project's properties as the rail and the pill rows both draw them, as the task page's
 * `useTaskPills`: each value the pill that opens its picker (or, for a synced project, a plain
 * value: its fields are its provider's), the stats, and what "+ Add" offers.
 */
function useProjectPills(project: Project) {
  const { now, formatDate, formatRelative } = useFormat('minute');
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
  const done = project.status === ProjectStatus.COMPLETED;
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

  // a synced project's colour is its provider's
  const swatch = swatchOf(project.color);
  const colourGlyph = <ProjectGlyph color={swatch} />;
  const colour = synced ? (
    <PropertyValue glyph={colourGlyph}>{swatchName(swatch)}</PropertyValue>
  ) : (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <EntityPill interactive glyph={colourGlyph}>
            {swatchName(swatch)}
          </EntityPill>
        }
      />
      <DropdownMenuContent align="start" width="sm">
        <ColourItems
          color={project.color}
          onChange={(color) => actions.update(project, { color })}
        />
      </DropdownMenuContent>
    </DropdownMenu>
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
    colour,
    timeLeft: timeLeftOf(project, now, formatDate, done),
    tone,
    addItems,
    onAdd: (key: string) => setAdding(key as 'start' | 'due'),
    syncedAgo: external ? formatRelative(external.lastSyncedAt) : undefined,
    // the Tasks tab, filtered: where the progress rows go
    showTasks: (search: TasksLink) => navigate({ search: { tab: 'tasks', ...search } }),
    showNotes: () => navigate({ search: { tab: 'notes' } }),
  };
}

type ProjectPills = ReturnType<typeof useProjectPills>;

// a due date's tone, as a task's: today or overdue, until the project is done
function dueToneOf(project: Project, now: Date): 'today' | 'overdue' | undefined {
  if (!project.dueDate || project.status === ProjectStatus.COMPLETED) return undefined;
  const today = toDateString(now);
  return project.dueDate < today ? 'overdue' : project.dueDate === today ? 'today' : undefined;
}

/** How long is left, in whole days ("6 days left", "Due today", "2 days overdue", "Done Nov 12"). */
function timeLeftOf(
  project: Project,
  now: Date,
  formatDate: (date: Date | DateString) => string,
  done: boolean,
): string | undefined {
  if (done) return project.completedAt ? `Done ${formatDate(project.completedAt)}` : undefined;
  if (!project.dueDate) return undefined;
  const today = DateTime.fromJSDate(now).startOf('day');
  const days = Math.round(
    DateTime.fromJSDate(fromDateString(project.dueDate)).diff(today, 'days').days,
  );
  if (days < 0) return `${-days} ${days === -1 ? 'day' : 'days'} overdue`;
  return days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : `${days} days left`;
}

/**
 * The rail beside the document, as the task page's: plain groups, each property a row of its name
 * and the pill that changes it, with "+ Add" for an unset date.
 */
function ProjectRail({ pills }: { pills: ProjectPills }) {
  const { project, external } = pills;
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  return (
    <div className={styles.railGroups}>
      <PropertyGroup label="Properties">
        <PropertyList>
          <PropertyField label="Status">{pills.status}</PropertyField>
          {pills.start && <PropertyField label="Start">{pills.start}</PropertyField>}
          {pills.due && <PropertyField label="Due">{pills.due}</PropertyField>}
          {pills.timeLeft && (
            <PropertyField
              label="Time left"
              tone={pills.tone === 'overdue' ? 'overdue' : undefined}
            >
              <PropertyValue>{pills.timeLeft}</PropertyValue>
            </PropertyField>
          )}
          <PropertyField label="Colour">{pills.colour}</PropertyField>
        </PropertyList>
        {pills.addItems.length > 0 && (
          <div className={styles.railAdd}>
            <PropertyAddMenu items={pills.addItems} onAdd={pills.onAdd} />
          </div>
        )}
      </PropertyGroup>
      {!pills.trashed && (
        <PropertyGroup label="Progress">
          <ProgressBody pills={pills} />
        </PropertyGroup>
      )}
      <NotesGroup project={project} onShowAll={pills.showNotes} />
      {external && (
        <PropertyGroup label={PROVIDER_LABELS[providerOf(external) ?? 'linear']}>
          <PropertyList>
            <PropertyField label="Project">
              <SourcePill
                provider={providerOf(external)}
                detached={pills.detached}
                onClick={() => openUrl({ url: external.url })}
              >
                {PROVIDER_LABELS[providerOf(external) ?? 'linear']}
              </SourcePill>
            </PropertyField>
            {pills.detached ? (
              <PropertyField label="Detached">
                <PropertyValue>Edits stay in DevBrain</PropertyValue>
              </PropertyField>
            ) : (
              <PropertyField label="Synced">
                <PropertyValue>{pills.syncedAgo}</PropertyValue>
              </PropertyField>
            )}
          </PropertyList>
        </PropertyGroup>
      )}
    </div>
  );
}

/**
 * The properties as pill rows under the name, where the page is too narrow for the rail: status,
 * the dates as one range, and Progress as a pill opening its rows, then "+ Add"; on the second
 * line where it comes from (Linear) and what mentions it, then how long is left.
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
          {stats && !pills.trashed && (
            <PillPopover
              glyph={Tasks}
              label={total === 0 ? 'No tasks yet' : `${stats.numOfCompleted} of ${total} done`}
              heading="Progress"
            >
              <div className={styles.progressPopover}>
                <ProgressBody pills={pills} />
              </div>
            </PillPopover>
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
      note={pills.timeLeft}
      addItems={pills.addItems}
      onAdd={pills.onAdd}
    />
  );
}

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
 * Progress, the rail's group and the narrow page's popover alike: the percent large with "N of M
 * done", one bar split by status, then a row per status and one for the overdue tasks, each
 * opening the Tasks tab on its tasks (the overdue ones in the list view, where overdue subtasks
 * show too). A project with no tasks says so, with Move tasks here; a synced project's tasks are
 * its provider's, so it has no Move tasks here.
 */
function ProgressBody({ pills }: { pills: ProjectPills }) {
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
        <span className={styles.percent}>
          {percentOf(stats.numOfCompleted, total)}
          <span className={styles.percentSign}>%</span>
        </span>
        <span className={styles.quiet}>
          {stats.numOfCompleted} of {total} done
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
                showTasks(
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
              onClick={() => showTasks({ due: 'overdue', view: 'list' })}
            >
              <Icon icon={Flag} size={12} />
              <span>{stats.numOfOverdue} overdue</span>
              <Icon icon={ArrowRight} size={12} className={styles.statCount} />
            </button>
          </li>
        )}
      </ul>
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

/** The three notes edited last, each opening its note, and All notes (the Notes tab). */
function NotesGroup({ project, onShowAll }: { project: Project; onShowAll: () => void }) {
  const openEntity = useOpenEntity();
  const { formatRelative } = useFormat('minute');
  const notes = useQuery(overviewNotesQuery(project.id)).data?.items ?? [];
  return (
    <PropertyGroup label="Notes">
      {notes.length === 0 ? (
        <p className={styles.quiet}>No notes yet.</p>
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
    </PropertyGroup>
  );
}
