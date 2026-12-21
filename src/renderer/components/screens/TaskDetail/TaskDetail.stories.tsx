import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority } from '@common/types';
import { TaskStatus } from '@common/types';
import { Add, Calendar, Notes, PullRequest, Time, Open, Unlink } from '../../ui/icons';
import { EditorTitle } from '../../editor/EditorContent';
import { Button } from '../../ui/Button';
import { DateRange } from '../../detail/DateRange';
import { DetailSection } from '../../detail/DetailSection';
import { EntityPill } from '../../entities/EntityPill';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProgressRing } from '../../ui/ProgressRing';
import {
  PropertyField,
  PropertyGroup,
  PropertyRail,
  PropertyList,
  PropertyRow,
  PropertyAddMenu,
  PropertyValue,
  TASK_ADD_ITEMS,
  type PropertyRowAddItem,
} from '../../detail/PropertyRow';
import { StatusIcon } from '../../entities/StatusIcon';
import { SyncedBadge } from '../../entities/SyncedBadge';
import { SourcePill } from '../../entities/SourcePill';
import { TaskList } from '../../lists/TaskList';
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
  /** it has a task note: a pill ending the links; without one, "+ Add" offers it */
  taskNote?: boolean;
  /** what "+ Add" offers: the properties still unset */
  addItems?: PropertyRowAddItem[];
  /** what mentions it: a pill after the task note's */
  mentioned?: boolean;
}

// its task note, as a pill opening the note on its own page
const TASK_NOTE = (
  <EntityPill interactive glyph={Notes}>
    Task note
  </EntityPill>
);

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
  taskNote = false,
  addItems = TASK_ADD_ITEMS.filter((i) => i.key === 'parent' || i.key === 'pull-request'),
  mentioned = true,
}: TaskPageProps) {
  return (
    <ScreenFrame page="Tasks" title={title} actions={<DemoDetailActions />}>
      <PageContent layout="document">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
          {/* the pill row 12px under the title, where the wide page's pills are */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <EditorTitle size="page">{title}</EditorTitle>
            <PropertyRow
              properties={properties}
              links={
                <>
                  {links}
                  {taskNote && TASK_NOTE}
                  {mentioned && <MentionsPill mentions={SAMPLE_MENTIONS} />}
                </>
              }
              note={note}
              addable={addable}
              addItems={addItems}
            />
          </div>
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
        </div>
      </PageContent>
    </ScreenFrame>
  );
}

const PROJECT = (
  <EntityPill interactive entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }} />
);

const EVENT = (
  <EntityPill
    interactive
    prefix="Linked to"
    entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }}
  />
);

/**
 * Task detail (7158:6266): a local task with dates, project, subtasks and its note. Only what is
 * set is a pill; the project and the linked event open in one click and change from their
 * chevrons; its task note and what mentions it are pills ending the links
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
      taskNote
    />
  ),
};

/**
 * Task detail (subtask) (7158:7794): the parent pill among the links; no note yet, so "+ Add"
 * offers one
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
          <DateRange due="Jun 24" startPrompt={false} />
          {PROJECT}
        </>
      }
      addItems={TASK_ADD_ITEMS.filter((i) =>
        ['start', 'pull-request', 'task-note'].includes(i.key),
      )}
      mentioned={false}
      links={
        <EntityPill
          interactive
          prefix="Subtask of"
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
      taskNote
    />
  ),
};

// the pills under a wide task page's title: a subtask's parent, its task note, what mentions it
const PILLS_STYLE = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 } as const;

// the task page's rail: its cards one under the other, the names' column 72px (TaskRail.module.css)
const RAIL_STYLE = {
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  ['--property-label-width' as string]: '72px',
} as const;

/**
 * Task detail beside its rail: a page wide enough (940px of page and up) puts the properties in a
 * column beside the content, in headed sections (`PropertyRail`, compact, no card): "Properties"
 * (status, priority, dates, then "+ Add" for what is unset), "Project", and "Linked" once it
 * holds something. A value is the same pill as the pill rows with no capsule until it is
 * pointed at (`plain` values). Nothing is above the title; under it, one row of pills as a
 * note's page has: a subtask's parent, its task note and what mentions it.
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
            {/* one row: its parent, then what mentions it (no task note yet: "+ Add" offers one) */}
            <div role="group" aria-label="Links" style={PILLS_STYLE}>
              <EntityPill
                interactive
                prefix="Subtask of"
                entity={{
                  type: 'parent',
                  title: 'Implement OAuth2 PKCE flow',
                  status: TaskStatus.IN_PROGRESS,
                }}
              />
              <MentionsPill mentions={SAMPLE_MENTIONS} />
            </div>
          </div>
          <Description
            paragraphs={[
              'Some in-app browsers block the custom-scheme redirect that PKCE relies on. Detect them and hand sign-in to the system browser so it still completes.',
            ]}
          />
        </div>
        <aside aria-label="Task details" style={{ width: 272, flex: 'none', ...RAIL_STYLE }}>
          <PropertyRail density="compact" surface="none">
            <PropertyGroup label="Properties">
              <PropertyList values="plain" names="hidden">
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
                <PropertyField label="Add">
                  <PropertyAddMenu
                    items={TASK_ADD_ITEMS.filter((item) =>
                      ['schedule', 'pull-request', 'task-note'].includes(item.key),
                    )}
                  />
                </PropertyField>
              </PropertyList>
            </PropertyGroup>
          </PropertyRail>
          <PropertyRail density="compact" surface="none">
            <PropertyGroup label="Project">
              <PropertyList values="plain" names="hidden">
                <PropertyField label="Project">{PROJECT}</PropertyField>
              </PropertyList>
            </PropertyGroup>
          </PropertyRail>
          <PropertyRail density="compact" surface="none">
            <PropertyGroup label="Linked">
              <PropertyList values="plain" names="hidden">
                <PropertyField label="Event">
                  {/* its section names it, so the pill needs no "Linked to" */}
                  <EntityPill
                    interactive
                    entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }}
                  />
                </PropertyField>
              </PropertyList>
            </PropertyGroup>
          </PropertyRail>
        </aside>
      </div>
    </ScreenFrame>
  ),
};

/**
 * Task detail – synced from Linear, beside its rail: Linear's status, priority and dates as words
 * (`PropertyValue`), as nothing here changes them; its project a pill that opens it, with no
 * chevron. The time scheduled and the link are DevBrain's, so they change as a local task's do, and
 * "+ Add" offers only those. A second card, "Synced from Linear", says which issue it is (its key,
 * opening it in Linear), its status there and when it last synced, with Open in Linear and Detach.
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <EditorTitle size="page">Implement OAuth2 PKCE flow</EditorTitle>
            <div role="group" aria-label="Links" style={PILLS_STYLE}>
              {TASK_NOTE}
              <MentionsPill mentions={SAMPLE_MENTIONS} />
            </div>
          </div>
          <Description paragraphs={PKCE_DESCRIPTION} />
          <DetailSection
            spacing="page"
            title="Subtasks"
            glyph={<ProgressRing value={3} total={PKCE_SUBTASKS.length} size={12} />}
            count={`3/${PKCE_SUBTASKS.length}`}
          >
            <TaskList tasks={PKCE_SUBTASKS} selectionBar={false} style={{ marginLeft: -36 }} />
          </DetailSection>
        </div>
        <aside aria-label="Task details" style={{ width: 272, flex: 'none', ...RAIL_STYLE }}>
          <PropertyRail density="compact" surface="none">
            <PropertyGroup label="Properties">
              <PropertyList values="plain" names="hidden">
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
                <PropertyField label="Scheduled">
                  <EntityPill interactive glyph={Time}>
                    Jun 18, 2:00 PM
                  </EntityPill>
                </PropertyField>
              </PropertyList>
            </PropertyGroup>
          </PropertyRail>
          <PropertyRail density="compact" surface="none">
            <PropertyGroup label="Project">
              <PropertyList values="plain" names="hidden">
                <PropertyField label="Project">
                  <EntityPill
                    interactive
                    entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }}
                  />
                </PropertyField>
              </PropertyList>
            </PropertyGroup>
          </PropertyRail>
          <PropertyRail density="compact" surface="none">
            <PropertyGroup label="Linked">
              <PropertyList values="plain" names="hidden">
                <PropertyField label="Event">
                  <EntityPill
                    interactive
                    entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }}
                  />
                </PropertyField>
                <PropertyField label="Pull request">
                  <EntityPill interactive glyph={PullRequest}>
                    api#482
                  </EntityPill>
                </PropertyField>
              </PropertyList>
            </PropertyGroup>
          </PropertyRail>
          {/* where it comes from, in a card of its own */}
          <PropertyRail density="compact">
            <PropertyGroup label="Synced from Linear">
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <SourcePill>ENG-124</SourcePill>
                <span
                  style={{
                    color: 'var(--muted-foreground)',
                    fontSize: 'var(--text-xs)',
                    lineHeight: 'var(--text-xs-leading)',
                  }}
                >
                  In Review · 3m ago
                </span>
              </div>
              <div style={{ display: 'flex', gap: 4, marginLeft: -8 }}>
                <Button variant="ghost" size="sm" icon={Open}>
                  Open in Linear
                </Button>
                <Button variant="ghost" size="sm" icon={Unlink}>
                  Detach
                </Button>
              </div>
            </PropertyGroup>
          </PropertyRail>
        </aside>
      </div>
    </ScreenFrame>
  ),
};
