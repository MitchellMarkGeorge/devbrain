import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority } from '@common/types';
import { DemoHeader } from '../../lists/ListToolbar/fixtures';
import { TooltipProvider } from '../../ui/Tooltip';

/*
 * The tasks page's header at the two window widths (1184px of page, and the compact window's
 * 904px): the views on the left, the Filter button and Display on the right, and the filters that
 * are set on a row of their own under them, wrapping in a narrow window.
 */

function TasksToolbar({ compact = false }: { compact?: boolean }) {
  return (
    <TooltipProvider>
      <div style={{ width: compact ? 904 : 1184, background: 'var(--panel)' }}>
        <DemoHeader filters={{ priority: [String(TaskPriority.HIGH)], source: 'external' }} />
      </div>
    </TooltipProvider>
  );
}

const meta = {
  title: 'Screens/Toolbar/TasksToolbar',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** Open, Upcoming, Completed, All; Filter and Display; the Priority and Source chips under them */
export const Wide: Story = { render: () => <TasksToolbar /> };

/** A compact window: the same header in less width */
export const Compact: Story = { render: () => <TasksToolbar compact /> };
