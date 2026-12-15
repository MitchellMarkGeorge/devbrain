import type { Meta, StoryObj } from '@storybook/react-vite';
import { Place, Search } from '../icons';
import { userEvent } from 'storybook/test';
import { Stack } from '../../layout/Flex';
import { Input } from './Input';

const meta = {
  title: 'UI/Input',
  component: Input,
  args: { placeholder: 'Project name', 'aria-label': 'Project name' },
  argTypes: { invalid: { control: 'boolean' }, disabled: { control: 'boolean' } },
  decorators: [(Story) => <div style={{ width: 320 }}>{Story()}</div>],
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const States: Story = {
  render: () => (
    <Stack gap="3">
      <Input placeholder="Project name" aria-label="Empty" />
      <Input defaultValue="DevBrain launch" aria-label="Filled" />
      <Input defaultValue="" placeholder="Required" invalid aria-label="Invalid" />
      <Input defaultValue="Read only for synced tasks" disabled aria-label="Disabled" />
    </Stack>
  ),
};

export const Invalid: Story = { args: { invalid: true, defaultValue: '' } };

export const Disabled: Story = { args: { disabled: true, defaultValue: 'ENG-124' } };

/** A search field: a leading 14px icon in the secondary grey */
export const WithIcon: Story = {
  args: { icon: Search, placeholder: 'Search notes', defaultValue: '' },
  render: (args) => (
    <div style={{ width: 280 }}>
      <Input {...args} />
    </div>
  ),
};

/**
 * A picker's search (`variant="bare"`): no box, a hairline under it to the popover's edges, as
 * "To schedule" draws "Search tasks"
 */
export const Bare: Story = {
  args: { variant: 'bare', icon: Search, placeholder: 'Search tasks', defaultValue: '' },
  render: (args) => (
    <div
      style={{
        width: 320,
        borderRadius: 'var(--radius-xl)',
        background: 'var(--overlay)',
        boxShadow: 'var(--shadow-overlay)',
        paddingBottom: 48,
      }}
    >
      <Input {...args} />
    </div>
  ),
};

/**
 * A value edited in place among a sheet's properties (`variant="inline"`, an event's location): no
 * box until pointed at or focused, then the panel's `hover` fill; focus adds the accent edge
 */
export const Inline: Story = {
  args: { variant: 'inline', icon: Place, placeholder: 'Add location', defaultValue: 'Room 4B' },
  render: (args) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: 280 }}>
      <Input {...args} aria-label="Location" />
      <Input {...args} aria-label="Meeting link" defaultValue="" placeholder="Add meeting link" />
    </div>
  ),
};

/** The inline field focused */
export const InlineFocus: Story = {
  ...Inline,
  play: async () => {
    await userEvent.tab();
  },
};

/** Focused: the edge turns to the accent at 80%, with a 3px ring of the accent at 22% */
export const Focus: Story = {
  args: { defaultValue: 'Auth Overhaul' },
  play: async () => {
    await userEvent.tab();
  },
};

/** Invalid and focused: the same in red */
export const InvalidFocus: Story = {
  args: { invalid: true, defaultValue: 'Auth Overhaul' },
  play: async () => {
    await userEvent.tab();
  },
};

/** Reduced motion: the edge and ring change at once, with no fade */
export const ReducedMotion: Story = {
  globals: { motion: 'reduce' },
  args: { defaultValue: 'Auth Overhaul' },
};
