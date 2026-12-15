import { useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowRight, Calendar, Flag, Tasks } from '@renderer/components/ui/icons';
import { fromDateString, toDateString } from '@common/dates';
import { LinkState, ProjectStatus, TaskStatus, type DateString, type Project } from '@common/types';
import {
  Button,
  DatePicker,
  DetailSection,
  Icon,
  NoteRow,
  DateRange,
  EditorTitle,
  EntityPill,
  PROJECT_STATUS_LABELS,
  ProjectStatusIcon,
  PropertyAddMenu,
  PropertyField,
  PropertyGroup,
  PropertyList,
  PropertyRail,
  PropertyRow,
  PropertyValue,
  PROVIDER_LABELS,
  percentOf,
  ProgressRing,
  providerOf,
  ScrollArea,
  SourcePill,
  SyncedBadge,
  useFormat,
  usePageSize,
  type PropertyRowAddItem,
} from '@renderer/components';
import { trpc } from '@renderer/ipc';
import { ItemMentionsSection } from '@renderer/shared/components/ItemMentions';
import { TrashedStatus } from '@renderer/shared/components/Trashed';
import { mentionsQuery } from '@renderer/shared/api/mentions';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { HomeTaskList } from '@renderer/features/home/components/HomeTaskList';
import type { TasksSearch } from '@renderer/features/tasks/api/search';
import { isSynced } from '@renderer/features/tasks/api/queries';
import { DatePill } from '@renderer/features/tasks/components/menus/pickers';
import { overviewNotesQuery, upNextCountQuery, upNextQuery } from '../../api/queries';
import { projectRoute } from '../../api/route-api';
import { ProjectColourTile } from '../colour';
import { ProjectStatusPill } from '../ProjectStatusPill';
import { useProjectActions } from '../../hooks/use-project-actions';
import { ProjectDescription } from './ProjectDescription';
import styles from './ProjectPage.module.css';

/**
 * The Overview tab, laid out as a task's page: the project as a document in a centred column (its
 * tile and name, what mentions it, then its description, the page's body) and, where the page is
 * wide (`usePageSize()`), a quiet rail beside it: one Properties list, as the task page's
 * (`TaskRail`): status, start, due, progress (the ring and "3 of 12 · 25%", as the project's row
 * and card show it), the overdue tasks only when there are some; then, for a synced project, the task page's
 * Linear group. Where the page is narrow the rail goes, and the same are pills under the name. The tasks and notes are
 * in their tabs. It scrolls in its own scroller under the tabs.
 */
export function ProjectOverview({ project }: { project: Project }) {
  const wide = usePageSize() === 'wide';
  const pills = useProjectPills(project);
  const sections = useProjectSections(project);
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
              <ProjectColourTile
                color={project.color}
                disabled={pills.synced}
                onChange={(color) => pills.actions.update(project, { color })}
              />
              <ProjectTitle project={project} />
            </div>
            {/* opened from Trash: when it went there, under the name, as a task's page says it */}
            {project.archivedAt && <TrashedStatus archivedAt={project.archivedAt} />}
          </div>
          {!wide && <ProjectPropertyRows pills={pills} />}
          {/* the page's body; with nothing under it, it reaches the foot of the page */}
          <ProjectDescription project={project} fill={!sections.any} />
          <ProjectSections project={project} sections={sections} />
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
  function save(event: FocusEvent<HTMLElement>) {
    const title = (event.currentTarget.textContent ?? '').trim();
    if (title === project.title) return;
    if (title === '') event.currentTarget.textContent = project.title;
    else actions.update(project, { title });
  }
  function onKey(event: KeyboardEvent<HTMLElement>) {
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

// what "+ Add" offers: the dates while they are unset, and tasks while it has none
const ADD_ITEMS: PropertyRowAddItem[] = [
  { key: 'start', label: 'Start date', icon: Calendar },
  { key: 'due', label: 'Due date', icon: Calendar },
  { key: 'tasks', label: 'Move tasks here', icon: Tasks },
];

/** What the progress pills open the Tasks tab on: all of them, or the overdue ones. */
type TasksLink = Pick<TasksSearch, 'due'> & { view?: 'list' };

/**
 * The project's properties as the rail and the pill rows both draw them, as the task page's
 * `useTaskPills`: each value the pill that opens its picker (or, for a synced project, a plain
 * value: its fields are its provider's), the stats, and what "+ Add" offers.
 */
function useProjectPills(project: Project) {
  const { now, formatDate, formatRelative } = useFormat('minute');
  const actions = useProjectActions();
  const navigate = projectRoute.useNavigate();
  const appNavigate = useNavigate();
  const { workspaceId } = projectRoute.useParams();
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
  }).data;
  const day = (date: DateString | null) => (date ? fromDateString(date) : null);
  const tone = dueToneOf(project, now);
  const setDate = (field: 'startDate' | 'dueDate', date: Date | null) =>
    actions.update(project, { [field]: date ? toDateString(date) : null });

  const status = synced ? (
    <PropertyValue glyph={<ProjectStatusIcon status={project.status} size={12} decorative />}>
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

  // the Tasks tab, filtered: where the progress pills go
  const showTasks = (search: TasksLink) => navigate({ search: { tab: 'tasks', ...search } });
  const total = stats?.totalTasks ?? 0;
  // how far along it is, as a project's row and card show it: the ring, "3 of 12 · 25%"
  const progress =
    stats && !trashed ? (
      total > 0 ? (
        <EntityPill
          interactive
          glyph={<ProgressRing value={stats.numOfCompleted} total={total} size={12} />}
          aria-label={`${stats.numOfCompleted} of ${total} tasks done, ${percentOf(stats.numOfCompleted, total)}%`}
          onClick={() => showTasks({})}
        >
          {stats.numOfCompleted} of {total} · {percentOf(stats.numOfCompleted, total)}%
        </EntityPill>
      ) : (
        <PropertyValue className={styles.empty}>No tasks</PropertyValue>
      )
    ) : null;
  // the overdue tasks, only when there are some: red is for what needs you
  const overdue = stats && !trashed && stats.numOfOverdue > 0 && (
    <EntityPill
      interactive
      glyph={Flag}
      tone="overdue"
      onClick={() => showTasks({ due: 'overdue', view: 'list' })}
    >
      {stats.numOfOverdue} {stats.numOfOverdue === 1 ? 'task' : 'tasks'}
    </EntityPill>
  );

  const addItems = trashed
    ? []
    : ADD_ITEMS.filter(
        (item) =>
          !synced &&
          ((item.key === 'start' && !project.startDate) ||
            (item.key === 'due' && !project.dueDate) ||
            // a project with no tasks yet: the tasks in no project, to move in from their menus
            (item.key === 'tasks' && stats !== undefined && total === 0)),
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
    progress,
    overdue,
    // when it last synced, as the task page's Linear group says it
    syncedAgo: external ? formatRelative(external.lastSyncedAt) : undefined,
    addItems,
    onAdd: (key: string) =>
      key === 'tasks'
        ? appNavigate({
            to: '/app/$workspaceId/tasks',
            params: { workspaceId },
            search: { project: 'none' },
          })
        : setAdding(key as 'start' | 'due'),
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
 * The rail beside the document, a card (`PropertyRail`, its groups with no headings, each named by its `aria-label`,
 * a hairline between them, each name over its value): what a project is and how far along it is,
 * as one Properties list
 * (status, dates, progress as its rows and cards show it, the overdue tasks only when there are
 * some), then for a synced project the task page's Linear group (the project, opening it in
 * Linear, and when it last synced, or that edits stay in DevBrain once detached). Everything else
 * has a home of its own: the colour on the tile, the notes in the Notes tab, the tasks by status
 * in the Tasks tab.
 */
function ProjectRail({ pills }: { pills: ProjectPills }) {
  const { external } = pills;
  const { mutate: openUrl } = useMutation(trpc.workspace.openUrl.mutationOptions());
  return (
    <PropertyRail>
      <PropertyGroup label="Properties" heading={false}>
        <PropertyList layout="stacked">
          <PropertyField label="Status">{pills.status}</PropertyField>
          {pills.start && <PropertyField label="Start">{pills.start}</PropertyField>}
          {pills.due && <PropertyField label="Due">{pills.due}</PropertyField>}
          {pills.progress && <PropertyField label="Progress">{pills.progress}</PropertyField>}
          {pills.overdue && <PropertyField label="Overdue">{pills.overdue}</PropertyField>}
        </PropertyList>
        {pills.addItems.length > 0 && (
          <div className={styles.railAdd}>
            <PropertyAddMenu items={pills.addItems} onAdd={pills.onAdd} />
          </div>
        )}
      </PropertyGroup>
      {external && (
        <PropertyGroup label={PROVIDER_LABELS[providerOf(external) ?? 'linear']} heading={false}>
          <PropertyList layout="stacked">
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
    </PropertyRail>
  );
}

/**
 * The properties as pill rows under the name, where the page is too narrow for the rail: status,
 * the dates as one range, the progress pill and the overdue one (only when there are some), then
 * "+ Add"; on the second line where it comes from (Linear) and what mentions it.
 */
function ProjectPropertyRows({ pills }: { pills: ProjectPills }) {
  const { external } = pills;
  return (
    <PropertyRow
      properties={
        <>
          {pills.status}
          {pills.dates}
          {pills.stats && pills.stats.totalTasks > 0 && pills.progress}
          {pills.overdue}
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
        </>
      }
      addItems={pills.addItems}
      onAdd={pills.onAdd}
    />
  );
}

/** What the sections under the description draw, from the queries the page's loader primed. */
function useProjectSections(project: Project) {
  const trashed = project.archivedAt !== null;
  const upNext = useQuery({ ...upNextQuery(project.id), enabled: !trashed }).data?.items ?? [];
  // every open task, however many the section's query read
  const openCount = useQuery({ ...upNextCountQuery(project.id), enabled: !trashed }).data;
  const notes = useQuery(overviewNotesQuery(project.id)).data?.items ?? [];
  const mentions = useQuery(mentionsQuery(project.id)).data ?? [];
  // in progress first, then the rest, each soonest due first as core sent them: three at most
  const next = [
    ...upNext.filter((task) => task.status === TaskStatus.IN_PROGRESS),
    ...upNext.filter((task) => task.status !== TaskStatus.IN_PROGRESS),
  ].slice(0, 3);
  return {
    next,
    // more open tasks than the section shows: its heading counts them all
    openCount,
    notes,
    any: next.length > 0 || notes.length > 0 || mentions.length > 0,
  };
}

/** A section's link to its tab, at its heading's end: "All tasks →". */
function TabLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <Button size="sm" variant="ghost" onClick={onClick}>
      {children}
      <Icon icon={ArrowRight} size={12} />
    </Button>
  );
}

/**
 * The sections under the description, as a task's page has them under its own: Up next (the
 * open tasks, in progress first, three at most, as Home's compact rows), Notes (the three edited
 * last, as the Notes page's rows), and Mentioned in. Each that has nothing is left out; Up next and
 * Notes link to their tabs.
 */
function ProjectSections({
  project,
  sections,
}: {
  project: Project;
  sections: ReturnType<typeof useProjectSections>;
}) {
  const navigate = projectRoute.useNavigate();
  const openEntity = useOpenEntity();
  const { next, openCount, notes } = sections;
  return (
    <>
      {next.length > 0 && (
        <DetailSection
          title="Up next"
          count={openCount}
          spacing="page"
          tone="quiet"
          // under the page's title (its h1)
          headingLevel={2}
          action={
            <TabLink onClick={() => navigate({ search: { tab: 'tasks' } })}>All tasks</TabLink>
          }
        >
          <HomeTaskList tasks={next} label="Up next" showProject={false} />
        </DetailSection>
      )}
      {notes.length > 0 && (
        <DetailSection
          title="Notes"
          spacing="page"
          tone="quiet"
          // under the page's title (its h1)
          headingLevel={2}
          action={
            <TabLink onClick={() => navigate({ search: { tab: 'notes' } })}>All notes</TabLink>
          }
        >
          <div role="grid" aria-label="Notes" className={styles.sectionRows}>
            {notes.map((note) => (
              <NoteRow
                key={note.id}
                data-note-id={note.id}
                // every one is this project's
                note={{ ...note, project: null }}
                compact
                tabIndex={0}
                onOpen={() => openEntity({ id: note.id })}
                onOpenEntity={openEntity}
              />
            ))}
          </div>
        </DetailSection>
      )}
      <ItemMentionsSection targetId={project.id} page headingLevel={2} />
    </>
  );
}
