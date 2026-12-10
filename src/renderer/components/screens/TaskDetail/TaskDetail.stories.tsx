import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority } from '@common/types';
import { TaskStatus } from '@common/types';
import { Calendar, Add } from '../../ui/icons';
import { Heading } from '../../layout/Heading';
import { AddSlot } from '../../detail/AddSlot';
import { Button } from '../../ui/Button';
import { DateRange } from '../../detail/DateRange';
import { DetailSection } from '../../detail/DetailSection';
import { EntityPill } from '../../entities/EntityPill';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProgressRing } from '../../ui/ProgressRing';
import {
  PropertyField,
  PropertyItem,
  PropertyList,
  PropertyRow,
  TASK_ADD_ITEMS,
} from '../../detail/PropertyRow';
import { Card } from '../../ui/Card';
import { Icon } from '../../ui/Icon';
import { Text } from '../../layout/Text';
import { SwatchDot } from '../../ui/SwatchDot';
import { CalendarDate } from '../../ui/icons';
import { StatusIcon } from '../../entities/StatusIcon';
import { SyncedBadge } from '../../entities/SyncedBadge';
import { TaskList } from '../../lists/TaskList';
import { TaskNoteCard } from '../../detail/TaskNoteCard';
import { MentionsPill } from '../../detail/MentionsSection';
import { SAMPLE_MENTIONS } from '../../lists/MentionRow/fixtures';
import type { TaskRowData } from '../../lists/TaskRow';
import { PageContent } from '../../shell/Page';
import { DemoDetailActions, ScreenFrame } from '../Shell/AppFrame';
import { PKCE_DESCRIPTION, PKCE_SUBTASKS } from './data';
import { sampleLinear, sampleTask } from '../../lists/TaskRow/fixtures';
import { storyDay } from '../../lib/story-dates';
import type { TaskId } from '@common/ids';

const meta = {
  title: 'Screens/TaskDetail',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Description({ paragraphs }: { paragraphs: string[] }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        fontSize: 14,
        lineHeight: '20px',
      }}
    >
      {paragraphs.map((p) => (
        <p key={p} style={{ margin: 0 }}>
          {p}
        </p>
      ))}
    </div>
  );
}

interface TaskPageProps {
  title: string;
  properties: React.ReactNode;
  links?: React.ReactNode;
  note?: string;
  addable?: boolean;
  description: string[];
  subtasks: TaskRowData[];
  done: number;
  canAdd?: boolean;
  taskNote?: React.ReactNode;
  /**
   * the rail's cards beside the content, as the page draws them where it is wide enough (from
   * `detail-wide-min-width`); left out, the properties are the pill rows under the title
   */
  rail?: React.ReactNode;
}

function TaskPage({
  title,
  properties,
  links,
  note,
  addable = true,
  description,
  subtasks,
  done,
  canAdd = true,
  taskNote,
  rail,
}: TaskPageProps) {
  const content = (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 32,
        flex: '1 1 auto',
        minWidth: 0,
        maxWidth: rail ? 'var(--detail-content-max-width)' : undefined,
      }}
    >
      <Heading level={1} variant="document">
        {title}
      </Heading>
      {!rail && (
        <PropertyRow
          properties={properties}
          links={links}
          note={note}
          addable={addable}
          addItems={TASK_ADD_ITEMS.filter(
            (i) => i.key === 'parent' || i.key === 'event' || i.key === 'pull-request',
          )}
        />
      )}
      <Description paragraphs={description} />
      <DetailSection
        spacing="page"
        title="Subtasks"
        glyph={<ProgressRing value={done} total={subtasks.length} size={12} />}
        count={`${done}/${subtasks.length}`}
        action={
          canAdd && (
            <Button size="sm" icon={Add}>
              Add
            </Button>
          )
        }
      >
        {/* the rows' selection strip hangs into the page margin, so the status icons line up
                12px in from the column like the Figma page */}
        <TaskList tasks={subtasks} selectionBar={false} style={{ marginLeft: -36 }} />
      </DetailSection>
      <DetailSection spacing="page" title="Task note">
        {taskNote}
      </DetailSection>
    </div>
  );
  return (
    <ScreenFrame page="Tasks" title={title} actions={<DemoDetailActions />}>
      {rail ? (
        // the content and the rail, centred together, 48px apart (TaskPage.module.css)
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '32px 24px 48px' }}>
          <div
            style={{ display: 'flex', gap: 48, alignItems: 'flex-start', justifyContent: 'center' }}
          >
            {content}
            <aside
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                flex: 'none',
                width: 'var(--detail-rail-width)',
              }}
            >
              {rail}
            </aside>
          </div>
        </div>
      ) : (
        <PageContent layout="document">{content}</PageContent>
      )}
    </ScreenFrame>
  );
}

/** A rail card: its small label, then what it holds */
function RailCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Card size="compact" style={{ gap: 8 }}>
      <Text size="xs" weight="medium" tone="muted">
        {label}
      </Text>
      {children}
    </Card>
  );
}

const LOCAL_RAIL = (
  <RailCard label="Properties">
    <PropertyList>
      <PropertyItem label="Status">
        <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
        In progress
      </PropertyItem>
      <PropertyItem label="Priority">
        <PriorityIcon priority={TaskPriority.HIGH} size={14} />
        High
      </PropertyItem>
      <PropertyItem label="Start">
        <Icon icon={CalendarDate} size={14} />
        Jun 15
      </PropertyItem>
      <PropertyItem label="Due">
        <Icon icon={CalendarDate} size={14} />
        Jun 24
      </PropertyItem>
      <PropertyItem label="Project">
        <SwatchDot color="blue" />
        Auth Overhaul
      </PropertyItem>
      <PropertyItem label="Link" empty>
        <Icon icon={Add} size={14} />
        Add link
      </PropertyItem>
    </PropertyList>
  </RailCard>
);

/**
 * Task detail (7158:6266): a local task with dates, project, subtasks and its note, its
 * properties in the rail beside the content (Proposals/Quiet/Task page)
 */
export const TaskDetail: Story = {
  render: () => (
    <TaskPage
      title="Implement OAuth2 PKCE flow"
      properties={
        <>
          <EntityPill glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
            In progress
          </EntityPill>
          <EntityPill glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
            High
          </EntityPill>
          <DateRange start="Jun 15" due="Jun 24" />
          <EntityPill entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }} />
        </>
      }
      links={<MentionsPill mentions={SAMPLE_MENTIONS} />}
      rail={LOCAL_RAIL}
      description={PKCE_DESCRIPTION}
      subtasks={PKCE_SUBTASKS}
      done={3}
      taskNote={
        <TaskNoteCard
          title="Implement OAuth2 PKCE flow"
          project="Auth Overhaul"
          projectColor="blue"
          tasksSummary="2 tasks, 1 in progress"
          updated="2h ago"
        />
      }
    />
  ),
};

/**
 * Task detail (subtask) (7158:7794), in a page too narrow for the rail: the properties as pill
 * rows under the title, the parent pill on the links line, no note yet
 */
export const TaskDetailSubtask: Story = {
  name: 'Task detail (subtask)',
  render: () => (
    <TaskPage
      title="Mobile fallback"
      properties={
        <>
          <EntityPill glyph={<StatusIcon status={TaskStatus.NOT_STARTED} size={12} />}>
            Not started
          </EntityPill>
          <EntityPill glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
            High
          </EntityPill>
          <DateRange start="Jun 15" due="Jun 24" />
          <EntityPill entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }} />
        </>
      }
      links={
        <EntityPill
          entity={{
            type: 'parent',
            title: 'Implement OAuth2 PKCE flow',
            status: TaskStatus.IN_PROGRESS,
          }}
        />
      }
      description={[
        'Some in-app browsers block the custom-scheme redirect that PKCE relies on. Detect them and hand sign-in to the system browser so it still completes.',
        'The fallback reuses the same code verifier and S256 challenge, so the token exchange endpoint needs no changes.',
      ]}
      subtasks={[
        sampleTask({
          id: 'tsk_eng-129' as TaskId,
          title: 'Detect in-app browsers',
          status: TaskStatus.COMPLETED,
          priority: TaskPriority.MEDIUM,
          dueDate: storyDay(-3),
          external: sampleLinear('ENG-129'),
        }),
        sampleTask({
          id: 'tsk_eng-130' as TaskId,
          title: 'System browser handoff',
          priority: TaskPriority.HIGH,
          dueDate: storyDay(2),
          external: sampleLinear('ENG-130'),
        }),
      ]}
      done={1}
      taskNote={<AddSlot size="lg">Add a task note</AddSlot>}
    />
  ),
};

/** Task detail – synced from Linear (7175:32210): Linear's values read-only in the rail, and its source card */
export const TaskDetailSynced: Story = {
  name: 'Task detail – synced from Linear',
  render: () => (
    <TaskPage
      title="Implement OAuth2 PKCE flow"
      addable={false}
      properties={
        <>
          <EntityPill glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
            In Review
          </EntityPill>
          <EntityPill glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
            Urgent
          </EntityPill>
          <EntityPill glyph={Calendar}>Jun 24</EntityPill>
          <EntityPill entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }} />
        </>
      }
      links={
        <>
          <SyncedBadge detail="ENG-124">Linear</SyncedBadge>
          <EntityPill entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }} />
        </>
      }
      note="Synced 3 min ago"
      rail={
        <>
          <RailCard label="Properties">
            <PropertyList>
              <PropertyField label="Status">
                <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
                In Review
              </PropertyField>
              <PropertyField label="Priority">
                <PriorityIcon priority={TaskPriority.HIGH} size={14} />
                Urgent
              </PropertyField>
              <PropertyField label="Due">
                <Icon icon={CalendarDate} size={14} />
                Jun 24
              </PropertyField>
              <PropertyField label="Link">
                <EntityPill
                  interactive
                  entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }}
                />
              </PropertyField>
            </PropertyList>
          </RailCard>
          <RailCard label="Synced from Linear">
            <SyncedBadge detail="ENG-124">Linear</SyncedBadge>
            <Text size="xs" tone="muted">
              In Review · 3 min ago
            </Text>
          </RailCard>
        </>
      }
      description={PKCE_DESCRIPTION}
      subtasks={PKCE_SUBTASKS}
      done={3}
      canAdd={false}
      taskNote={
        <TaskNoteCard
          title="Implement OAuth2 PKCE flow"
          project="Auth Overhaul"
          projectColor="blue"
          tasksSummary="2 tasks, 1 in progress"
          updated="2h ago"
        />
      }
    />
  ),
};
