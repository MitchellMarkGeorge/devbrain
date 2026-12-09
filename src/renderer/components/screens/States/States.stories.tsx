import type { Meta, StoryObj } from '@storybook/react-vite';
import { Add } from '../../ui/Icon/icons';
import { Button } from '../../ui/Button';
import { CardGrid } from '../../shell/CardGrid';
import { EmptyIllustration, EmptyState } from '../../ui/EmptyState';
import { PageContent, PageToolbar } from '../../shell/Page';
import { NoteCardSkeleton, Skeleton } from '../../ui/Skeleton';
import { DemoToolbarEnd, DemoToolbarStart } from '../../lists/ListToolbar/fixtures';
import { TaskRow } from '../../lists/TaskRow';
import { ScreenFrame } from '../Shell/AppFrame';
import { FIGMA_TASKS, TasksToolbar } from '../Shell/fixtures';

const meta = {
  title: 'Screens/States/States',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** Figma "Tasks (list) — empty" (7175:35659): the empty state 160px under the toolbar, with its drawing (Figma still has the icon tile). */
export const TasksEmpty: Story = {
  render: () => (
    <ScreenFrame page="Tasks" title="Tasks">
      <TasksToolbar />
      <PageContent layout="list">
        <EmptyState
          illustration={<EmptyIllustration name="checklist" />}
          title="No tasks yet"
          description="Tasks you add, and Linear issues assigned to you, show up here."
          action={
            <Button size="sm" icon={Add}>
              New Task
            </Button>
          }
        />
      </PageContent>
    </ScreenFrame>
  ),
};

/** Figma "Notes (cards) — loading" (7175:36096): six card skeletons; the count's place pulses in the toolbar. */
export const NotesLoading: Story = {
  render: () => (
    <ScreenFrame page="Notes" title="Notes">
      <PageToolbar
        start={<DemoToolbarStart list="notes" />}
        end={
          <>
            <Skeleton shape="circle" width={44} height={12} />
            <DemoToolbarEnd list="notes" layout="cards" />
          </>
        }
      />
      <PageContent layout="grid" aria-busy>
        <CardGrid gap="md">
          {Array.from({ length: 6 }, (_, i) => (
            <NoteCardSkeleton key={i} />
          ))}
        </CardGrid>
      </PageContent>
    </ScreenFrame>
  ),
};

/** Figma "Tasks (list) — sync failed" (7175:37244): the sync line at the top of the sidebar's footer. */
export const SyncFailed: Story = {
  render: () => (
    <ScreenFrame page="Tasks" title="Tasks" sync="error">
      <TasksToolbar />
      <PageContent layout="list">
        {FIGMA_TASKS.filter((t) => t.id !== 'tsk_mobile').map((task) => (
          <TaskRow key={task.id} task={task} />
        ))}
      </PageContent>
    </ScreenFrame>
  ),
};
