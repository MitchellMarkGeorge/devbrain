import { useState } from 'react';
import { ProjectStatus, TaskPriority, TaskStatus } from '@common/types';
import { RichTextEditor } from '@renderer/editor/RichTextEditor';
import { KeyScope } from '@renderer/keyboard';
// the app's own New project styles and tile
import project from '@renderer/features/projects/components/create/CreateProjectDialog.module.css';
import { ProjectColourTile } from '@renderer/features/projects/components/colour';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowRight, Calendar, Time, Place, Add, Repeat, Meeting, Close } from '../../ui/icons';
import { Button } from '../../ui/Button';
import {
  CreateDialogBody,
  CreateDialogContent,
  CreateDialogDescription,
  CreateDialogExpand,
  CreateDialogField,
  CreateDialogFieldList,
  CreateDialogFields,
  CreateDialogFooter,
  CreateDialogProperties,
  CreateDialogTitleInput,
} from '../../detail/CreateDialog';
import { Dialog, DialogClose } from '../../ui/Dialog';
import { DraftTaskList, DraftTaskRow } from '../../lists/DraftTaskRow';
import { TaskComposer, TaskComposerTrigger } from '../../detail/TaskComposer';
import { EntityPill } from '../../entities/EntityPill';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { Input } from '../../ui/Input';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProjectStatusIcon } from '../../entities/ProjectStatusIcon';
import { StatusIcon } from '../../entities/StatusIcon';
import { Switch } from '../../ui/Switch';
import { TaskList } from '../../lists/TaskList';
import { PageContent } from '../../shell/Page';
import { ScreenFrame } from '../Shell/AppFrame';
import {
  sampleEventLink,
  sampleLinear,
  sampleNoteLink,
  sampleProject,
  sampleTask,
} from '../../lists/TaskRow/fixtures';
import { storyDay } from '../../lib/story-dates';

/** "+ Add subtask" opening a `TaskComposer`, as the dialogs draw their drafted tasks' adder */
function DraftAdder({
  label,
  placeholder,
  onAdd,
}: {
  label: string;
  placeholder: string;
  onAdd: (title: string) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!open)
    return <TaskComposerTrigger onClick={() => setOpen(true)}>{label}</TaskComposerTrigger>;
  return (
    <TaskComposer
      description={false}
      submitVariant="default"
      placeholder={placeholder}
      submitLabel={label}
      pills={
        <>
          <EntityPill interactive glyph={<PriorityIcon priority={TaskPriority.LOW} size={12} />}>
            Low
          </EntityPill>
          <EntityPill interactive glyph={Calendar}>
            Due date
          </EntityPill>
        </>
      }
      onSubmit={({ title }) => onAdd(title)}
      onCancel={() => setOpen(false)}
    />
  );
}

const meta = {
  title: 'Screens/Create',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** The tasks list behind the dialog */
function TasksPage() {
  return (
    <PageContent layout="list" style={{ paddingTop: 12 }}>
      <TaskList
        selectionBar={false}
        tasks={[
          sampleTask({
            title: 'Implement OAuth2 PKCE flow',
            status: TaskStatus.IN_PROGRESS,
            priority: TaskPriority.HIGH,
            dueDate: storyDay(2),
            external: sampleLinear('ENG-124'),
            subtaskProgress: { completed: 3, total: 4 },
            project: sampleProject('Auth Overhaul', 'blue'),
            link: sampleEventLink('Mitchell / Jesse 1:1'),
          }),
          sampleTask({
            title: 'Refactor token refresh logic',
            status: TaskStatus.IN_PROGRESS,
            priority: TaskPriority.HIGH,
            dueDate: storyDay(-4),
            project: sampleProject('Auth Overhaul', 'blue'),
          }),
          sampleTask({
            title: 'Audit token storage',
            priority: TaskPriority.HIGH,
            dueDate: storyDay(-3),
            external: sampleLinear('ENG-118'),
            project: sampleProject('Auth Overhaul', 'blue'),
          }),
          sampleTask({
            title: 'Write PKCE migration guide',
            priority: TaskPriority.MEDIUM,
            dueDate: storyDay(0),
            project: sampleProject('Auth Overhaul', 'blue'),
            link: sampleNoteLink('PKCE design notes'),
          }),
          sampleTask({
            title: 'Integrate database connection',
            priority: TaskPriority.MEDIUM,
            dueDate: storyDay(4),
            external: sampleLinear('ENG-140'),
            project: sampleProject('API Gateway v2', 'amber'),
          }),
          sampleTask({
            title: 'Create user interface mockups',
            dueDate: storyDay(8),
            subtaskProgress: { completed: 1, total: 4 },
            project: sampleProject('User Interface Revamp', 'indigo'),
          }),
          sampleTask({
            title: 'Set up API Gateway',
            status: TaskStatus.COMPLETED,
            priority: TaskPriority.MEDIUM,
            dueDate: storyDay(-7),
            external: sampleLinear('ENG-102'),
            project: sampleProject('API Gateway v2', 'amber'),
          }),
        ]}
      />
    </PageContent>
  );
}

function Footer({ action, createMore }: { action: string; createMore?: boolean }) {
  const [more, setMore] = useState(false);
  return (
    <CreateDialogFooter createMore={createMore ? more : undefined} onCreateMoreChange={setMore}>
      <DialogClose render={<Button />}>Cancel</DialogClose>
      <Button variant="primary" keys="⌘↵">
        {action}
      </Button>
    </CreateDialogFooter>
  );
}

// New task, Expand turning it into the page variant and back
function NewTask({ expand = false, description = '' }: { expand?: boolean; description?: string }) {
  const [expanded, setExpanded] = useState(expand);
  return (
    <Dialog defaultOpen>
      <CreateDialogContent size={expanded ? 'document' : 'task'} aria-label="New task">
        <CreateDialogExpand expanded={expanded} onExpandedChange={setExpanded} />
        <CreateDialogBody>
          <CreateDialogFields>
            <CreateDialogTitleInput placeholder="Task title" aria-label="Title" />
            <CreateDialogDescription>
              <RichTextEditor
                label="Description"
                initialValue={description}
                compact={!expanded}
                fill={expanded}
                placeholder="Add description…"
              />
            </CreateDialogDescription>
          </CreateDialogFields>
          <CreateDialogProperties onMore={() => undefined}>
            <EntityPill glyph={<StatusIcon status={TaskStatus.NOT_STARTED} size={12} />}>
              Not started
            </EntityPill>
            <EntityPill glyph={<PriorityIcon priority={TaskPriority.LOW} size={12} />}>
              Low
            </EntityPill>
            <EntityPill glyph={Calendar}>Due date</EntityPill>
            <EntityPill glyph={Add}>Project</EntityPill>
            <EntityPill glyph={Add}>Link to event or note</EntityPill>
          </CreateDialogProperties>
        </CreateDialogBody>
        <Footer action="Create task" createMore />
      </CreateDialogContent>
    </Dialog>
  );
}

const TABLE = [
  '| Client | Flow | Status |',
  '| --- | --- | --- |',
  '| Desktop | PKCE | Done |',
  '| Mobile | PKCE + WebView | Open |',
].join('\n');

/** Create task (7175:39512): the empty dialog over the tasks list. Expand (top right) makes it a page */
export const CreateTask: Story = {
  name: 'Create task',
  render: () => (
    <ScreenFrame page="Tasks" title="Tasks">
      <TasksPage />
      <NewTask />
    </ScreenFrame>
  ),
};

/**
 * Create task with a table in its description: the dialog's narrow margins get the table's
 * minimal controls (its handles on its edges, nothing outside it). Expand for the full ones.
 */
export const CreateTaskTable: Story = {
  name: 'Create task – table',
  render: () => (
    <ScreenFrame page="Tasks" title="Tasks">
      <TasksPage />
      <NewTask description={TABLE} />
    </ScreenFrame>
  ),
};

/**
 * Create task expanded (Expand): laid out as a page, as New project is: the title, the properties,
 * a line, the description filling the room, with the table's full controls.
 */
export const CreateTaskExpanded: Story = {
  name: 'Create task – expanded',
  render: () => (
    <ScreenFrame page="Tasks" title="Tasks">
      <TasksPage />
      <NewTask expand description={TABLE} />
    </ScreenFrame>
  ),
};

/**
 * Create task with time scheduled: the calendar's New, Scheduled task, or "…", Schedule time. A
 * row under the properties, as an event's When is: the day, the start and end, and a × that takes
 * the time off. The due date stays a property, apart from it.
 */
export const CreateTaskScheduled: Story = {
  name: 'Create task – scheduled',
  render: () => (
    <ScreenFrame page="Tasks" title="Tasks">
      <TasksPage />
      <Dialog defaultOpen>
        <CreateDialogContent aria-label="New task">
          <CreateDialogBody>
            <CreateDialogFields>
              <CreateDialogTitleInput
                aria-label="Title"
                defaultValue="Draft the token rotation RFC"
              />
              <CreateDialogDescription>
                <RichTextEditor
                  label="Description"
                  initialValue=""
                  compact
                  placeholder="Add description…"
                />
              </CreateDialogDescription>
            </CreateDialogFields>
            <CreateDialogProperties onMore={() => undefined}>
              <EntityPill glyph={<StatusIcon status={TaskStatus.NOT_STARTED} size={12} />}>
                Not started
              </EntityPill>
              <EntityPill glyph={<PriorityIcon priority={TaskPriority.LOW} size={12} />}>
                Low
              </EntityPill>
              <EntityPill glyph={Calendar}>Due date</EntityPill>
              <EntityPill glyph={Add}>Project</EntityPill>
            </CreateDialogProperties>
            <CreateDialogFieldList>
              <CreateDialogField icon={Time} label="Scheduled">
                <EntityPill>Wed, Jun 24</EntityPill>
                <EntityPill>2:00 PM</EntityPill>
                <Icon icon={ArrowRight} size={12} style={{ color: 'var(--muted-foreground)' }} />
                <EntityPill>3:00 PM</EntityPill>
                <span style={{ marginLeft: 'auto' }}>
                  <IconButton size="sm" tone="muted" icon={Close} label="Don’t schedule time" />
                </span>
              </CreateDialogField>
            </CreateDialogFieldList>
          </CreateDialogBody>
          <Footer action="Create task" createMore />
        </CreateDialogContent>
      </Dialog>
    </ScreenFrame>
  ),
};

/** CreateTaskDialog state=with subtasks: subtasks typed before the task exists */
export const CreateTaskWithSubtasks: Story = {
  name: 'Create task – with subtasks',
  render: function Render() {
    const [subtasks, setSubtasks] = useState([
      'Register a passkey on the account page',
      'Verify the passkey assertion at sign-in',
    ]);
    return (
      <ScreenFrame page="Tasks" title="Tasks">
        <TasksPage />
        <Dialog defaultOpen>
          <CreateDialogContent aria-label="New task">
            <CreateDialogBody>
              <CreateDialogFields>
                <CreateDialogTitleInput defaultValue="Add passkey sign-in" aria-label="Title" />
                <CreateDialogDescription>
                  <RichTextEditor
                    label="Description"
                    initialValue="Offer passkeys next to the password on web and mobile; PKCE stays the OAuth flow."
                  />
                </CreateDialogDescription>
              </CreateDialogFields>
              <CreateDialogProperties onMore={() => undefined}>
                <EntityPill glyph={<StatusIcon status={TaskStatus.NOT_STARTED} size={12} />}>
                  Not started
                </EntityPill>
                <EntityPill glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
                  High
                </EntityPill>
                <EntityPill glyph={Calendar}>Jun 26</EntityPill>
                <EntityPill entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }} />
                <EntityPill glyph={Add}>Link to event or note</EntityPill>
              </CreateDialogProperties>
              <DraftTaskList
                label="Subtasks"
                count={subtasks.length}
                adder={
                  <DraftAdder
                    label="Add subtask"
                    placeholder="Subtask title"
                    onAdd={(title) => setSubtasks((s) => [...s, title])}
                  />
                }
              >
                {subtasks.map((title) => (
                  <DraftTaskRow
                    key={title}
                    title={title}
                    onRemove={() => setSubtasks((s) => s.filter((t) => t !== title))}
                  />
                ))}
              </DraftTaskList>
            </CreateDialogBody>
            <Footer action="Create task" createMore />
          </CreateDialogContent>
        </Dialog>
      </ScreenFrame>
    );
  },
};

/**
 * Create project: written as a page, as its Overview is. The tile, the name and the pills, then
 * the description in the editor filling the dialog, and the first tasks in a box under it.
 */
export const CreateProject: Story = {
  name: 'Create project',
  render: function Render() {
    const [tasks, setTasks] = useState(['Audit WebAuthn libraries']);
    return (
      <ScreenFrame page="Projects" title="Projects">
        <TasksPage />
        <Dialog defaultOpen>
          <CreateDialogContent size="document" aria-label="New project">
            {/* as the app wraps them: the form is the dialog's key scope */}
            <KeyScope name="dialog" render={<form onSubmit={(event) => event.preventDefault()} />}>
              <CreateDialogBody className={project.body}>
                <div className={project.tile}>
                  <ProjectColourTile color="#2b7fff" onChange={() => undefined} />
                </div>
                <CreateDialogTitleInput defaultValue="Passkey Support" aria-label="Name" />
                <CreateDialogProperties className={project.properties}>
                  <EntityPill
                    glyph={<ProjectStatusIcon status={ProjectStatus.NOT_STARTED} size={12} />}
                  >
                    Not started
                  </EntityPill>
                  <EntityPill glyph={Calendar}>Start date</EntityPill>
                  <EntityPill glyph={Calendar}>Due date</EntityPill>
                </CreateDialogProperties>
                <RichTextEditor
                  className={project.description}
                  fill
                  label="Description"
                  initialValue=""
                  placeholder="Write a description, a project brief, or collect ideas…"
                />
                <DraftTaskList
                  className={project.tasks}
                  label="Tasks"
                  count={tasks.length}
                  adder={
                    <DraftAdder
                      label="Add task"
                      placeholder="Task title"
                      onAdd={(title) => setTasks((list) => [...list, title])}
                    />
                  }
                >
                  {tasks.map((title) => (
                    <DraftTaskRow
                      key={title}
                      title={title}
                      onRemove={() => setTasks((list) => list.filter((t) => t !== title))}
                    />
                  ))}
                </DraftTaskList>
              </CreateDialogBody>
              <CreateDialogFooter>
                <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
                <Button>Create project</Button>
              </CreateDialogFooter>
            </KeyScope>
          </CreateDialogContent>
        </Dialog>
      </ScreenFrame>
    );
  },
};

/** Create event (7175:42495): the 480px event dialog, filled */
export const CreateEvent: Story = {
  name: 'Create event',
  render: () => (
    <ScreenFrame page="Calendar" title="Calendar">
      <div style={{ flex: 1 }} />
      <Dialog defaultOpen>
        <CreateDialogContent size="event" aria-label="New event">
          <CreateDialogBody>
            <CreateDialogTitleInput defaultValue="PKCE rollout sync" aria-label="Title" />
            <CreateDialogFieldList>
              <CreateDialogField icon={Time} label="When">
                <EntityPill>Mon, Jun 22</EntityPill>
                <EntityPill>1:00 PM</EntityPill>
                <Icon icon={ArrowRight} size={12} style={{ color: 'var(--muted-foreground)' }} />
                <EntityPill>2:00 PM</EntityPill>
                <span style={{ marginLeft: 'auto' }}>
                  <Switch>All day</Switch>
                </span>
              </CreateDialogField>
              <CreateDialogField icon={Repeat} label="Repeat">
                <EntityPill>Every weekday</EntityPill>
              </CreateDialogField>
              <CreateDialogField icon={Calendar} label="Calendar">
                <EntityPill entity={{ type: 'event', title: 'Work', color: 'blue' }} />
              </CreateDialogField>
              <CreateDialogField icon={Place} label="Location">
                <Input defaultValue="Room 4B" placeholder="Add location" aria-label="Location" />
              </CreateDialogField>
              <CreateDialogField icon={Meeting} label="Meeting link">
                <Input
                  defaultValue="meet.example.com/pkce-sync"
                  placeholder="Add meeting link"
                  aria-label="Meeting link"
                />
              </CreateDialogField>
            </CreateDialogFieldList>
            <CreateDialogDescription>
              <RichTextEditor
                label="Description"
                initialValue="Daily check-in while the PKCE flag rolls out to mobile."
                compact
                placeholder="Add description…"
              />
            </CreateDialogDescription>
          </CreateDialogBody>
          <Footer action="Create event" />
        </CreateDialogContent>
      </Dialog>
    </ScreenFrame>
  ),
};
