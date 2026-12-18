import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProjectStatus, TaskPriority, TaskStatus } from '@common/types';
import { Calendar, Projects, Add } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { Dialog, DialogClose, DialogTrigger } from '../../ui/Dialog';
import { EntityPill } from '../../entities/EntityPill';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { StatusIcon } from '../../entities/StatusIcon';
import { ProjectStatusIcon } from '../../entities/ProjectStatusIcon';
import { Icon } from '../../ui/Icon';
import { TooltipProvider } from '../../ui/Tooltip';
import {
  CreateDialogBody,
  CreateDialogContent,
  CreateDialogDescription,
  CreateDialogFields,
  CreateDialogFooter,
  CreateDialogProperties,
  CreateDialogTitleInput,
} from './CreateDialog';
import { StoryEntityPill } from '@renderer/editor/story-host';

const meta = {
  title: 'Detail/CreateDialog',
  component: CreateDialogContent,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <TooltipProvider>
        <div style={{ height: 520, padding: 24 }}>
          <Story />
        </div>
      </TooltipProvider>
    ),
  ],
} satisfies Meta<typeof CreateDialogContent>;

export default meta;
type Story = StoryObj<typeof meta>;

function NewTask({
  open,
  subtask,
  description,
}: {
  open?: boolean;
  subtask?: boolean;
  description?: string;
}) {
  return (
    <Dialog defaultOpen={open}>
      <DialogTrigger render={<Button icon={Add} />}>New task</DialogTrigger>
      <CreateDialogContent aria-label={subtask ? 'New subtask' : 'New task'}>
        <CreateDialogBody>
          {subtask && (
            <EntityPill
              entity={{
                type: 'task',
                title: 'Implement OAuth2 PKCE flow',
                status: TaskStatus.IN_PROGRESS,
              }}
              prefix="Subtask of"
              style={{ alignSelf: 'flex-start' }}
            />
          )}
          <CreateDialogFields>
            <CreateDialogTitleInput
              placeholder={subtask ? 'Subtask title' : 'Task title'}
              aria-label="Title"
            />
            <CreateDialogDescription entityPill={StoryEntityPill} initialValue={description} />
          </CreateDialogFields>
          <CreateDialogProperties onMore={() => undefined}>
            <EntityPill glyph={<StatusIcon status={TaskStatus.NOT_STARTED} size={12} />}>
              Not started
            </EntityPill>
            <EntityPill glyph={<PriorityIcon priority={TaskPriority.LOW} size={12} />}>
              Low
            </EntityPill>
            <EntityPill glyph={Calendar}>Due date</EntityPill>
            {subtask ? (
              // its parent's project, until another is picked
              <EntityPill entity={{ type: 'project', title: 'Auth migration', color: 'blue' }} />
            ) : (
              <>
                <EntityPill glyph={Add}>Project</EntityPill>
                <EntityPill glyph={Add}>Link to event or note</EntityPill>
              </>
            )}
          </CreateDialogProperties>
        </CreateDialogBody>
        <CreateDialogFooter createMore={false}>
          <DialogClose render={<Button />}>Cancel</DialogClose>
          <Button variant="primary" keys="⌘↵" disabled>
            {subtask ? 'Create subtask' : 'Create task'}
          </Button>
        </CreateDialogFooter>
      </CreateDialogContent>
    </Dialog>
  );
}

/** state=empty: Create stays disabled until the title is set */
export const Empty: Story = { render: () => <NewTask open /> };

/**
 * state=subtask: opened from a task's Subtasks "Add". It starts in the parent's project, where the
 * settings say a subtask takes it, and the pill changes it like any task's.
 */
export const Subtask: Story = { render: () => <NewTask open subtask /> };

export const Closed: Story = { render: () => <NewTask /> };

/**
 * The description is the rich text editor, acting in the workspace through its host (here the
 * stories' stand-in): "@" finds tasks, notes and events, and a link is drawn as its entity's pill.
 */
export const WithMentions: Story = {
  render: () => (
    <NewTask
      open
      description="Follow-up to [Implement OAuth2 PKCE flow](devbrain://task/tsk_1), from [Auth0 call notes](devbrain://note/nte_1)."
    />
  ),
};

/**
 * size=document: New project, written as a page. The body (a tile, the name, pills and the
 * description filling the room; the app puts the drafted tasks under it) scrolling above the
 * footer.
 */
export const Document: Story = {
  decorators: [
    (Story) => (
      <div style={{ height: 800 }}>
        <Story />
      </div>
    ),
  ],
  render: () => (
    <Dialog defaultOpen>
      <DialogTrigger render={<Button icon={Add} />}>New Project</DialogTrigger>
      <CreateDialogContent size="document" aria-label="New project">
        <CreateDialogBody>
          <Icon icon={Projects} size={20} style={{ color: 'var(--swatch-blue)' }} />
          <CreateDialogTitleInput placeholder="Project name" aria-label="Name" />
          <CreateDialogProperties>
            <EntityPill glyph={<ProjectStatusIcon status={ProjectStatus.NOT_STARTED} size={12} />}>
              Not started
            </EntityPill>
            <EntityPill glyph={Calendar}>Start date</EntityPill>
            <EntityPill glyph={Calendar}>Due date</EntityPill>
          </CreateDialogProperties>
          <CreateDialogDescription
            entityPill={StoryEntityPill}
            fill
            placeholder="Write a description, a project brief, or collect ideas…"
          />
        </CreateDialogBody>
        <CreateDialogFooter>
          <DialogClose render={<Button />}>Cancel</DialogClose>
          <Button disabled>Create project</Button>
        </CreateDialogFooter>
      </CreateDialogContent>
    </Dialog>
  ),
};

/**
 * Reduced motion (the toolbar's Motion › Reduced): it appears and goes with no rise, slide or
 * fade, and ends the same.
 */
export const ReducedMotion: Story = { ...Empty, globals: { motion: 'reduce' } };
