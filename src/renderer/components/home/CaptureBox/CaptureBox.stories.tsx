import type { Meta, StoryObj } from '@storybook/react-vite';
import { Calendar, Flag, Projects } from '../../ui/icons';
import { STORY_NOW } from '../../lib/story-dates';
import { HomeBackdrop } from '../HomeBackdrop';
import { CaptureBox, CaptureBoxPicker } from './CaptureBox';

const meta = {
  title: 'Home/CaptureBox',
  component: CaptureBox,
  args: {
    tip: 'Type “tomorrow” or “#Auth Overhaul” and the details fill in. Press Enter to add.',
  },
  decorators: [
    // over Home's light, as the page draws it: the composer is glass
    (Story) => (
      <HomeBackdrop now={STORY_NOW} style={{ padding: '96px 48px 48px', minHeight: 360 }}>
        <div style={{ width: 720, margin: '0 auto' }}>
          <Story />
        </div>
      </HomeBackdrop>
    ),
  ],
} satisfies Meta<typeof CaptureBox>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Empty, as Home opens: Task chosen, and its project, due date and priority pickers (the unset
 * ones muted), and Add task, the page's one primary.
 */
export const Default: Story = {};

/** The same in the light theme, where the glass is white over the morning's amber. */
export const Light: Story = { globals: { theme: 'light' } };

/** Typing: the field has the keyboard, so the box takes a field's focus, the accent edge and ring. */
export const Focused: Story = {
  args: { defaultValue: 'Draft Q3 roadmap' },
  play: async ({ canvasElement }) => {
    canvasElement.querySelector('input')?.focus();
  },
};

/** Recognised words are marked and fill their pickers. */
export const Recognised: Story = {
  args: {
    defaultValue: 'Write the PKCE migration guide tomorrow #Auth Overhaul',
    highlights: ['tomorrow', '#Auth Overhaul'],
    pickers: (
      <>
        <CaptureBoxPicker icon={Projects} iconColor="blue">
          Auth Overhaul
        </CaptureBoxPicker>
        <CaptureBoxPicker icon={Calendar}>Tomorrow</CaptureBoxPicker>
        <CaptureBoxPicker icon={Flag} muted>
          Priority
        </CaptureBoxPicker>
      </>
    ),
  },
};

/** Event: calendar, time and length, and "Add event". */
export const Event: Story = { args: { defaultKind: 'event' } };

/** Note: only the project. */
export const Note: Story = { args: { defaultKind: 'note' } };

/** A new workspace's tip. */
export const FirstRun: Story = {
  args: { tip: 'Try “Draft Q3 roadmap tomorrow”. Press Enter to add it.' },
};
