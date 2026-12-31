import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { Projects } from '@renderer/components/ui/icons';
import { toDateString } from '@common/dates';
import type { Project } from '@common/types';
import {
  Button,
  glyphColor,
  HomeCards,
  HomeMeetingRow,
  HomeRow,
  HomeRowNote,
  HomeSection,
  Icon,
  NoteCard,
  Progress,
  PROJECT_STATUS_LABELS,
  ProviderTile,
  resolveColor,
  SetupRow,
  StatusIcon,
  Text,
  useFormat,
} from '@renderer/components';
import { dueText } from '@renderer/components/lib/format';
import { entityLink } from '@renderer/shared/lib/entities';
import { useOpenEntity } from '@renderer/shared/hooks/use-open-entity';
import { comingTitle, type HomeSectionChoice, type SetupStep } from '../lib/summary';
import { useCreateProject } from '@renderer/features/projects/hooks/use-create-project';
import { HomeTaskList } from './HomeTaskList';
import { useMutationErrorToast } from '@renderer/shared/lib/mutation-errors';
import { useWorkspaceApi } from '@renderer/shared/hooks/use-workspace-api';

type Section<K> = Extract<NonNullable<HomeSectionChoice>, { kind: K }>;

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** Home's one section, as `summarizeHome` chose it. */
export function HomeSectionView({ section }: { section: NonNullable<HomeSectionChoice> }) {
  switch (section.kind) {
    case 'meetings':
      return <MeetingsSection section={section} />;
    case 'tasks':
      return <TasksSection section={section} />;
    case 'projects':
      return <ProjectsSection section={section} />;
    case 'notes':
      return <NotesSection section={section} />;
    case 'getStarted':
      return <GetStartedSection steps={section.steps} />;
  }
}

/** Goes to one of the workspace's pages. */
function useGoTo() {
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  const navigate = useNavigate();
  return (page: 'tasks' | 'focus' | 'projects' | 'notes' | 'calendar' | 'integrations') =>
    navigate({
      // Integrations is a section of the settings
      to:
        page === 'integrations'
          ? '/app/$workspaceId/settings/integrations'
          : `/app/$workspaceId/${page}`,
      params: { workspaceId },
    });
}

function MeetingsSection({ section }: { section: Section<'meetings'> }) {
  const { trpc } = useWorkspaceApi();
  const goTo = useGoTo();
  const openEntity = useOpenEntity();
  // through main, which checks the link (docs/security/untrusted-content.md)
  // a meeting link that can't be opened says so, as the sidebar's Join does, rather than doing
  // nothing
  const { mutate: openUrl } = useMutation({
    ...trpc.workspace.openUrl.mutationOptions(),
    onError: useMutationErrorToast("Couldn't open the meeting link"),
  });
  // time scheduled for tasks is on the day beside the meetings: the section is then the schedule
  const mixed = section.rows.some(({ meeting }) => 'block' in meeting);
  return (
    <HomeSection
      title={mixed ? 'Schedule' : 'Events'}
      count={section.rows.filter((row) => !row.muted).length + section.more}
      link="Calendar"
      onLinkClick={() => goTo('calendar')}
      more={
        section.more > 0
          ? mixed
            ? `${section.more} more today`
            : `${plural(section.more, 'more event')} today`
          : undefined
      }
    >
      {section.rows.map(({ meeting, current, joinable, muted }) =>
        'block' in meeting ? (
          <HomeMeetingRow
            key={meeting.key}
            event={{
              title: comingTitle(meeting),
              startAt: meeting.start,
              endAt: meeting.end,
              allDay: false,
              meetingUrl: null,
              color: null,
            }}
            glyph={<StatusIcon status={meeting.block.task.status} size={16} />}
            current={current}
            muted={muted}
            // the calendar's week of that time, with the task beside it
            onOpen={() => openEntity({ id: meeting.block.id, startAt: meeting.start })}
          />
        ) : (
          <HomeMeetingRow
            key={meeting.key}
            event={{ ...meeting.event, startAt: meeting.start, endAt: meeting.end }}
            calendarColor={meeting.event.calendar.color}
            current={current}
            muted={muted}
            onJoin={
              joinable && meeting.event.meetingUrl
                ? () => openUrl({ url: meeting.event.meetingUrl! })
                : undefined
            }
            onOpen={() =>
              openEntity({
                id: meeting.event.id,
                startAt: meeting.start,
                // a meeting of a series opens as that meeting
                originalStart: meeting.event.recurrenceRule ? meeting.originalStart : undefined,
              })
            }
          />
        ),
      )}
    </HomeSection>
  );
}

/**
 * The tasks due today, to act on now; with none due today, the overdue ones. Every overdue task is
 * counted under the rows either way, in the overdue red.
 */
function TasksSection({ section }: { section: Section<'tasks'> }) {
  const goTo = useGoTo();
  const today = section.showing === 'today';
  const more = section.more > 0 ? `${section.more} more ${today ? 'due today' : 'overdue'}` : null;
  const overdue = today && section.overdue > 0 && (
    <Text size="xs" tone="overdue">
      {plural(section.overdue, 'task')} overdue
    </Text>
  );
  return (
    <HomeSection
      title={today ? 'Due today' : 'Overdue'}
      count={today ? section.today : section.overdue}
      // what is due today is what Focus is for; the overdue ones are the Tasks page's
      link={today ? 'Focus' : 'All tasks'}
      onLinkClick={() => goTo(today ? 'focus' : 'tasks')}
      more={
        more || overdue ? (
          <>
            {more}
            {more && overdue && ' · '}
            {overdue}
          </>
        ) : undefined
      }
    >
      <HomeTaskList tasks={section.rows} />
    </HomeSection>
  );
}

function ProjectsSection({ section }: { section: Section<'projects'> }) {
  const goTo = useGoTo();
  return (
    <HomeSection
      // projects coming due, else (with no recent note) the open projects changed last
      title={section.due ? 'Projects due soon' : 'Recent projects'}
      link="All projects"
      onLinkClick={() => goTo('projects')}
    >
      {section.rows.map((project) => (
        <HomeProjectRow key={project.id} project={project} />
      ))}
    </HomeSection>
  );
}

/** A project: its folder, name, progress (from `projects.stats`), then its due date or status. */
function HomeProjectRow({ project }: { project: Project }) {
  const { trpc } = useWorkspaceApi();
  const openEntity = useOpenEntity();
  const format = useFormat();
  const stats = useQuery(trpc.projects.stats.queryOptions({ id: project.id })).data;
  const done = stats?.numOfCompleted ?? 0;
  const total = stats?.totalTasks ?? 0;
  const overdue = project.dueDate !== null && project.dueDate < toDateString(format.now);
  return (
    <HomeRow
      icon={
        <Icon icon={Projects} style={{ color: glyphColor(resolveColor(project.color, 'blue')) }} />
      }
      title={project.title}
      meta={
        project.dueDate ? dueText(project.dueDate, format) : PROJECT_STATUS_LABELS[project.status]
      }
      metaTone={overdue ? 'overdue' : undefined}
      onOpen={() => openEntity({ id: project.id })}
    >
      <Progress
        value={total ? Math.round((done / total) * 100) : 0}
        aria-label={`${project.title}: ${done} of ${total} tasks done`}
        style={{ width: 96 }}
      />
      <HomeRowNote style={{ width: 36 }}>
        {done}/{total}
      </HomeRowNote>
    </HomeRow>
  );
}

function NotesSection({ section }: { section: Section<'notes'> }) {
  const goTo = useGoTo();
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  return (
    <HomeSection title="Recent notes" link="All notes" onLinkClick={() => goTo('notes')}>
      <HomeCards>
        {section.rows.map((note) => (
          <NoteCard
            key={note.id}
            note={{ ...note, project: null, link: null }}
            render={<Link {...entityLink(workspaceId, { id: note.id })!} />}
          />
        ))}
      </HomeCards>
    </HomeSection>
  );
}

const SETUP: Record<SetupStep, { title: string; description: string; action: string }> = {
  calendar: {
    title: 'Connect Google Calendar',
    action: 'Connect Google Calendar',
    description: 'Your events show up here, and move to the top just before they start.',
  },
  linear: {
    title: 'Connect Linear',
    action: 'Connect Linear',
    description: 'Issues assigned to you show up as tasks, and stay in sync.',
  },
  project: {
    title: 'Start a project',
    action: 'Create a project',
    description: 'Group tasks and notes toward a goal, and see its progress here.',
  },
};

/**
 * The steps of a new workspace. The providers connect on Integrations; Start a project opens the
 * Create project dialog.
 */
function GetStartedSection({ steps }: { steps: SetupStep[] }) {
  const goTo = useGoTo();
  const createProject = useCreateProject();
  return (
    <HomeSection title="Get started">
      {steps.map((step) => (
        <SetupRow
          key={step}
          icon={
            step === 'calendar' ? (
              <ProviderTile provider="google-calendar" />
            ) : step === 'linear' ? (
              <ProviderTile provider="linear" />
            ) : (
              Projects
            )
          }
          title={SETUP[step].title}
          description={SETUP[step].description}
          action={
            <Button
              size="sm"
              // what it connects or creates: the section shows several
              aria-label={SETUP[step].action}
              onClick={() => (step === 'project' ? createProject() : goTo('integrations'))}
            >
              {step === 'project' ? 'Create' : 'Connect'}
            </Button>
          }
        />
      ))}
    </HomeSection>
  );
}
