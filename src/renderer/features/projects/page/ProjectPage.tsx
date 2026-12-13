import type { FocusEvent, KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { fromDateString, toDateString } from '@common/dates';
import { useNavigate } from '@tanstack/react-router';
import { Tasks, Notes, Overview, type IconComponent } from '@renderer/components/ui/icons';
import { ProjectStatus, type Project } from '@common/types';
import {
  DatePicker,
  EditorTitle,
  Inert,
  PageFavoriteButton,
  ProjectHeader,
  Tabs,
  TabsList,
  TabsTab,
  useFormat,
  Page,
} from '@renderer/components';
import { ipc, trpc } from '@renderer/ipc';
import { NotFoundPage } from '@renderer/shared/components/NotFoundPage';
import { SectionPage } from '@renderer/shared/components/SectionPage';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useRecordView } from '@renderer/shared/hooks/use-record-view';
import { useConfirmRestore } from '@renderer/shared/hooks/use-confirm-restore';
import { TrashedActions, TrashedStatus } from '@renderer/shared/components/Trashed';
import { useTrashActions } from '@renderer/features/trash/hooks/use-trash-actions';
import { ipcErrorCode } from '@renderer/shared/lib/workspace/errors';
import { isSynced } from '@renderer/features/tasks/api/queries';
import { ItemMentionsPill } from '@renderer/shared/components/ItemMentions';
import { projectRoute } from '../api/route-api';
import type { ProjectTab } from '../api/search';
import { ProjectTile } from '../components/colour';
import { ProjectStatusPill } from '../components/ProjectStatusPill';
import { useProjectActions } from '../hooks/use-project-actions';
import { ProjectDescription } from '../components/detail/ProjectDescription';
import { ProjectMenu } from '../components/detail/ProjectMenu';
import { ProjectNotesTab } from '../components/detail/ProjectNotesTab';
import { ProjectOverview } from '../components/detail/ProjectOverview';
import { ProjectTasksTab } from '../components/detail/ProjectTasksTab';
import styles from '../components/detail/ProjectPage.module.css';

const TAB_ICONS: Record<ProjectTab, IconComponent> = {
  overview: Overview,
  tasks: Tasks,
  notes: Notes,
};

const TAB_LABELS: Record<ProjectTab, string> = {
  overview: 'Overview',
  tasks: 'Tasks',
  notes: 'Notes',
};

/**
 * A project's page (`/app/$workspaceId/projects/$projectId`, Figma `7159:12540`, `7159:13218`,
 * `7159:13886`): the star and the "…" menu in the header, then the tabs in `?tab` (each an entry in the history), as quiet pills at
 * the card's top left:
 * Overview (the project as a document, beside a rail of its progress and notes),
 * Tasks (the tasks views with the project fixed) and Notes (its notes as cards). A synced project's
 * fields are its provider's, so they are read-only here. One in the trash (opened from Trash) is
 * shown read-only under a "This project is in the trash" bar until it is restored. The loader has
 * the project before the first frame; a project deleted while it is open shows not-found.
 */
export function ProjectPage() {
  const { projectId } = projectRoute.useParams();
  const project = useQuery(trpc.projects.get.queryOptions({ id: projectId }));
  useRecordView(projectId);
  if (project.data === undefined) {
    if (project.isError && ipcErrorCode(project.error) === 'not_found') return <NotFoundPage />;
    // not loaded yet (the loader normally has it): the section's crumb, so the header is there
    return <SectionPage title="Projects" />;
  }
  // a new project, a fresh page: the name and description start from it
  return <ProjectPageContent key={project.data.id} project={project.data} />;
}

function ProjectPageContent({ project }: { project: Project }) {
  const { workspaceId } = projectRoute.useParams();
  const search = projectRoute.useSearch();
  const navigate = projectRoute.useNavigate();
  const appNavigate = useNavigate();
  const actions = useProjectActions();
  const tab = search.tab ?? 'overview';
  const showError = useMutationErrorToast();
  const confirmRestore = useConfirmRestore();
  const trashActions = useTrashActions();
  // opened from Trash: shown as it is, read-only, until it's restored
  const trashed = project.archivedAt !== null;

  // a tab has an entry of its own, so Back and Forward step through the tabs opened; switching
  // leaves the other tab's params
  const setTab = (next: ProjectTab) =>
    navigate({ search: { tab: next === 'overview' ? undefined : next } });

  // to the projects list, in this entry's place: the tabs opened are entries behind it, so going
  // back would show another tab of the project just moved to the trash
  async function trash() {
    if (!(await actions.trash(project))) return;
    appNavigate({ to: '/app/$workspaceId/projects', params: { workspaceId }, replace: true });
  }

  // one sync moved to the trash comes back detached, after asking
  async function restore() {
    if (!(await confirmRestore([project]))) return;
    ipc.archive.restoreProject
      .mutate({ id: project.id })
      .catch((error: unknown) => showError(error, 'Couldn’t restore the project'));
  }

  // gone for good: to the projects list, in this entry's place, as after moving it to the trash
  async function deleteForever() {
    if (!(await trashActions.remove({ ...project, entityType: 'projects' }))) return;
    appNavigate({ to: '/app/$workspaceId/projects', params: { workspaceId }, replace: true });
  }

  return (
    <Page
      title={project.title}
      actions={
        trashed ? (
          <TrashedActions onRestore={() => void restore()} onDelete={() => void deleteForever()} />
        ) : (
          <>
            <PageFavoriteButton
              favorite={project.favoritedAt !== null}
              onFavoriteChange={(favorite) => actions.setFavorite(project, favorite)}
            />
            <ProjectMenu project={project} actions={actions} onTrash={() => trash()} />
          </>
        )
      }
    >
      <div className={styles.tabsBar}>
        <Tabs
          variant="ghost"
          className={styles.tabs}
          value={tab}
          onValueChange={(value) => setTab(value as ProjectTab)}
        >
          <TabsList aria-label="Project">
            {(Object.keys(TAB_LABELS) as ProjectTab[]).map((value) => (
              <TabsTab key={value} value={value} icon={TAB_ICONS[value]}>
                {TAB_LABELS[value]}
              </TabsTab>
            ))}
          </TabsList>
        </Tabs>
        {/* beside the tabs, so it shows on every tab; Restore is in the title bar */}
        {project.archivedAt && (
          <TrashedStatus archivedAt={project.archivedAt} className={styles.trashed} />
        )}
      </div>
      {/* inert while trashed: the tabs still switch, and what they show can't be changed */}
      <Inert when={trashed} data-trashed={trashed ? '' : undefined}>
        {tab === 'overview' && (
          <ProjectOverview project={project} header={<ProjectPageHeader project={project} />} />
        )}
        {tab === 'tasks' && <ProjectTasksTab project={project} />}
        {tab === 'notes' && <ProjectNotesTab project={project} />}
      </Inert>
    </Page>
  );
}

/**
 * The overview's header: the tile (Change colour), the name, status, dates with how long is left,
 * and the description, all editable but a synced project's. The name is an `EditorTitle`, saved
 * as a task's is: on leaving it or Enter, if it changed and isn't empty; Escape puts it back.
 */
function ProjectPageHeader({ project }: { project: Project }) {
  const { now } = useFormat();
  const actions = useProjectActions();
  const synced = isSynced(project);

  function saveTitle(event: FocusEvent<HTMLHeadingElement>) {
    const title = (event.currentTarget.textContent ?? '').trim();
    if (title === project.title) return;
    if (title === '') event.currentTarget.textContent = project.title;
    else actions.update(project, { title });
  }

  function onTitleKey(event: KeyboardEvent<HTMLHeadingElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === 'Escape') {
      event.currentTarget.textContent = project.title;
      event.currentTarget.blur();
    }
  }

  return (
    <ProjectHeader
      className={styles.header}
      project={project}
      icon={
        <ProjectTile
          color={project.color}
          disabled={synced}
          onChange={(color) => actions.update(project, { color })}
        />
      }
      title={
        <EditorTitle
          // keyed on the name, so a rename elsewhere (or a sync) shows here
          key={project.title}
          size="lg"
          placeholder="Project name"
          contentEditable={!synced}
          suppressContentEditableWarning
          spellCheck={false}
          aria-label="Name"
          onBlur={saveTitle}
          onKeyDown={onTitleKey}
        >
          {project.title}
        </EditorTitle>
      }
      statusPill={
        <ProjectStatusPill
          status={project.status}
          disabled={synced}
          onChange={(status) => actions.setStatus(project, status)}
        />
      }
      duePicker={
        synced ? undefined : (
          <DatePicker
            today={now}
            value={project.dueDate ? fromDateString(project.dueDate) : undefined}
            onChange={(date) =>
              actions.update(project, { dueDate: date ? toDateString(date) : null })
            }
            onClear={project.dueDate ? () => actions.update(project, { dueDate: null }) : undefined}
          />
        )
      }
      startPicker={
        synced ? undefined : (
          <DatePicker
            today={now}
            value={project.startDate ? fromDateString(project.startDate) : undefined}
            onChange={(date) =>
              actions.update(project, { startDate: date ? toDateString(date) : null })
            }
            onClear={
              project.startDate ? () => actions.update(project, { startDate: null }) : undefined
            }
          />
        )
      }
      links={<ItemMentionsPill targetId={project.id} />}
      meta={<TimeLeft project={project} />}
      description={<ProjectDescription project={project} />}
    />
  );
}

/** How long is left, in whole days ("6 days left", "Due today", "2 days overdue", "Done Nov 12"). */
function TimeLeft({ project }: { project: Project }) {
  const { now, formatDate } = useFormat();
  const { dueDate, status, completedAt } = project;
  if (status === ProjectStatus.COMPLETED) {
    return completedAt ? <>Done {formatDate(completedAt)}</> : null;
  }
  if (!dueDate) return null;
  const today = DateTime.fromJSDate(now).startOf('day');
  const days = Math.round(DateTime.fromJSDate(fromDateString(dueDate)).diff(today, 'days').days);
  if (days < 0) {
    return (
      <span className={styles.late}>
        {-days} {days === -1 ? 'day' : 'days'} overdue
      </span>
    );
  }
  return <>{days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : `${days} days left`}</>;
}
