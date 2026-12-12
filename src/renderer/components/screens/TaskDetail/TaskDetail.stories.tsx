import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority } from '@common/types';
import { TaskStatus } from '@common/types';
import { Calendar, Add, PullRequest, Scheduled } from '../../ui/icons';
import { EditorTitle } from '../../editor/EditorContent';
import { AddSlot } from '../../detail/AddSlot';
import { Button } from '../../ui/Button';
import { DateRange } from '../../detail/DateRange';
import { DetailSection } from '../../detail/DetailSection';
import { EntityPill, SplitPill, SplitPillChevron } from '../../entities/EntityPill';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProgressRing } from '../../ui/ProgressRing';
import {
  PropertyAddMenu,
  PropertyField,
  PropertyGroup,
  PropertyList,
  PropertyRow,
  PropertyValue,
  TASK_ADD_ITEMS,
  type PropertyRowAddItem,
} from '../../detail/PropertyRow';
import { StatusIcon } from '../../entities/StatusIcon';
import { SyncedBadge } from '../../entities/SyncedBadge';
import { SourcePill } from '../../entities/SourcePill';
import { TaskList } from '../../lists/TaskList';
import { TaskNoteCard } from '../../detail/TaskNoteCard';
import { MentionsSection } from '../../detail/MentionsSection';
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
  /** what "+ Add" offers: the properties still unset */
  addItems?: PropertyRowAddItem[];
  /** what mentions it: a section at the foot */
  mentioned?: boolean;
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
  addItems = TASK_ADD_ITEMS.filter((i) => i.key === 'parent' || i.key === 'pull-request'),
  mentioned = true,
}: TaskPageProps) {
  return (
    <ScreenFrame page="Tasks" title={title} actions={<DemoDetailActions />}>
      <PageContent layout="document">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
          <EditorTitle size="page">{title}</EditorTitle>
          <PropertyRow
            properties={properties}
            links={links}
            note={note}
            addable={addable}
            addItems={addItems}
          />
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
          {mentioned && <MentionsSection mentions={SAMPLE_MENTIONS} />}
        </div>
      </PageContent>
    </ScreenFrame>
  );
}

const PROJECT = (
  <SplitPill aria-label="Project">
    <EntityPill interactive entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }} />
    <SplitPillChevron aria-label="Change project" />
  </SplitPill>
);

const EVENT = (
  <SplitPill aria-label="Linked event">
    <EntityPill
      interactive
      prefix="Linked to"
      entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }}
    />
    <SplitPillChevron aria-label="Change linked event" />
  </SplitPill>
);

/**
 * Task detail (7158:6266): a local task with dates, project, subtasks and its note. Only what is
 * set is a pill; the project and the linked event open in one click and change from their
 * chevrons; what mentions it is a section at the foot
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
          {PROJECT}
        </>
      }
      links={EVENT}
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

/** Task detail (subtask) (7158:7794): the parent pill on the links line, no note yet */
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
          <DateRange due="Jun 24" startPrompt={false} />
          {PROJECT}
        </>
      }
      addItems={TASK_ADD_ITEMS.filter((i) => i.key === 'start' || i.key === 'pull-request')}
      mentioned={false}
      links={
        <SplitPill aria-label="Parent task">
          <EntityPill
            interactive
            prefix="Subtask of"
            entity={{
              type: 'parent',
              title: 'Implement OAuth2 PKCE flow',
              status: TaskStatus.IN_PROGRESS,
            }}
          />
          <SplitPillChevron aria-label="Change parent task" />
        </SplitPill>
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

/**
 * Task detail – synced from Linear (7175:32210): Linear's values as words (nothing here changes
 * them), its project a pill that opens it, "+ Add" offering only what is DevBrain's, a sync note. The event it links to is
 * DevBrain's, so it changes as a local task's does
 */
export const TaskDetailSynced: Story = {
  name: 'Task detail – synced from Linear',
  render: () => (
    <TaskPage
      title="Implement OAuth2 PKCE flow"
      addItems={TASK_ADD_ITEMS.filter((i) => i.key === 'schedule')}
      properties={
        <>
          <PropertyValue glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
            In Review
          </PropertyValue>
          <PropertyValue glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
            Urgent
          </PropertyValue>
          <PropertyValue glyph={Calendar}>Jun 24</PropertyValue>
          <EntityPill
            interactive
            entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }}
          />
        </>
      }
      links={
        <>
          <SyncedBadge detail="ENG-124">Linear</SyncedBadge>
          {EVENT}
        </>
      }
      note="Synced 3 min ago"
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

/**
 * Task detail beside its rail: a page wide enough (1,000px and up) puts the properties in a plain
 * column beside the content, in groups (Properties, Linked), each row its name and the same pill
 * as the pill rows, only what is set, and "+ Add" at its foot. Nothing is above the title; a
 * subtask's parent is under it.
 */
export const TaskDetailRail: Story = {
  name: 'Task detail – rail',
  render: () => (
    <ScreenFrame page="Tasks" title="Mobile fallback" actions={<DemoDetailActions />}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          gap: 48,
          padding: '48px 24px 64px',
          alignItems: 'flex-start',
          overflow: 'auto',
          height: '100%',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 32, flex: 1, maxWidth: 680 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <EditorTitle size="page">Mobile fallback</EditorTitle>
            <div>
              <SplitPill aria-label="Parent task">
                <EntityPill
                  interactive
                  prefix="Subtask of"
                  entity={{
                    type: 'parent',
                    title: 'Implement OAuth2 PKCE flow',
                    status: TaskStatus.IN_PROGRESS,
                  }}
                />
                <SplitPillChevron aria-label="Change parent task" />
              </SplitPill>
            </div>
          </div>
          <Description
            paragraphs={[
              'Some in-app browsers block the custom-scheme redirect that PKCE relies on. Detect them and hand sign-in to the system browser so it still completes.',
            ]}
          />
          <DetailSection spacing="page" title="Task note">
            <AddSlot size="lg">Add a task note</AddSlot>
          </DetailSection>
          <MentionsSection mentions={SAMPLE_MENTIONS} />
        </div>
        <aside
          aria-label="Task details"
          style={{ display: 'flex', flexDirection: 'column', gap: 24, width: 272, flex: 'none' }}
        >
          <PropertyGroup label="Properties">
            <PropertyList>
              <PropertyField label="Status">
                <EntityPill
                  interactive
                  glyph={<StatusIcon status={TaskStatus.NOT_STARTED} size={12} />}
                >
                  Not started
                </EntityPill>
              </PropertyField>
              <PropertyField label="Priority">
                <EntityPill
                  interactive
                  glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}
                >
                  High
                </EntityPill>
              </PropertyField>
              <PropertyField label="Due">
                <EntityPill interactive glyph={Calendar} tone="overdue">
                  Jun 24
                </EntityPill>
              </PropertyField>
              <PropertyField label="Project">{PROJECT}</PropertyField>
            </PropertyList>
          </PropertyGroup>
          <PropertyGroup label="Linked">
            <PropertyList>
              <PropertyField label="Event">
                {/* its row names it, so the pill needs no "Linked to" */}
                <SplitPill aria-label="Linked event">
                  <EntityPill
                    interactive
                    entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }}
                  />
                  <SplitPillChevron aria-label="Change linked event" />
                </SplitPill>
              </PropertyField>
            </PropertyList>
          </PropertyGroup>
          <div>
            <PropertyAddMenu
              items={TASK_ADD_ITEMS.filter((i) => i.key === 'start' || i.key === 'schedule')}
            />
          </div>
        </aside>
      </div>
    </ScreenFrame>
  ),
};

/**
 * Task detail – synced from Linear, beside its rail: Linear's status, priority and dates as words
 * (`PropertyValue`), as nothing here changes them; its project a pill that opens it, with no
 * chevron. The time scheduled and the link are DevBrain's, so they change as a local task's do, and
 * "+ Add" offers only those. The Linear group's rows say which issue it is (its key, opening it in
 * Linear) and when it last synced.
 */
export const TaskDetailRailSynced: Story = {
  name: 'Task detail – rail, synced from Linear',
  render: () => (
    <ScreenFrame page="Tasks" title="Implement OAuth2 PKCE flow" actions={<DemoDetailActions />}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          gap: 48,
          padding: '48px 24px 64px',
          alignItems: 'flex-start',
          overflow: 'auto',
          height: '100%',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 32, flex: 1, maxWidth: 680 }}>
          <EditorTitle size="page">Implement OAuth2 PKCE flow</EditorTitle>
          <Description paragraphs={PKCE_DESCRIPTION} />
          <DetailSection
            spacing="page"
            title="Subtasks"
            glyph={<ProgressRing value={3} total={PKCE_SUBTASKS.length} size={12} />}
            count={`3/${PKCE_SUBTASKS.length}`}
          >
            <TaskList tasks={PKCE_SUBTASKS} selectionBar={false} style={{ marginLeft: -36 }} />
          </DetailSection>
          <DetailSection spacing="page" title="Task note">
            <TaskNoteCard
              title="Implement OAuth2 PKCE flow"
              project="Auth Overhaul"
              projectColor="blue"
              tasksSummary="2 tasks, 1 in progress"
              updated="2h ago"
            />
          </DetailSection>
          <MentionsSection mentions={SAMPLE_MENTIONS} />
        </div>
        <aside
          aria-label="Task details"
          style={{ display: 'flex', flexDirection: 'column', gap: 24, width: 272, flex: 'none' }}
        >
          <PropertyGroup label="Properties">
            <PropertyList>
              <PropertyField label="Status">
                <PropertyValue glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
                  In Review
                </PropertyValue>
              </PropertyField>
              <PropertyField label="Priority">
                <PropertyValue glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
                  Urgent
                </PropertyValue>
              </PropertyField>
              <PropertyField label="Due">
                <PropertyValue glyph={Calendar}>Jun 24</PropertyValue>
              </PropertyField>
              <PropertyField label="Project">
                <EntityPill
                  interactive
                  entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }}
                />
              </PropertyField>
              <PropertyField label="Scheduled">
                <EntityPill interactive glyph={Scheduled}>
                  Thu, Jun 18, 2:00 PM
                </EntityPill>
              </PropertyField>
            </PropertyList>
          </PropertyGroup>
          <PropertyGroup label="Linked">
            <PropertyList>
              <PropertyField label="Event">
                <SplitPill aria-label="Linked event">
                  <EntityPill
                    interactive
                    entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }}
                  />
                  <SplitPillChevron aria-label="Change linked event" />
                </SplitPill>
              </PropertyField>
              <PropertyField label="Pull request">
                <EntityPill interactive glyph={PullRequest}>
                  api#482
                </EntityPill>
              </PropertyField>
            </PropertyList>
          </PropertyGroup>
          <PropertyGroup label="Linear">
            <PropertyList>
              <PropertyField label="Issue">
                <SourcePill>ENG-124</SourcePill>
              </PropertyField>
              <PropertyField label="Synced">
                <PropertyValue>3 min ago</PropertyValue>
              </PropertyField>
            </PropertyList>
          </PropertyGroup>
        </aside>
      </div>
    </ScreenFrame>
  ),
};
