import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent } from 'storybook/test';
import { Stack } from '../../layout/Flex';
import { Switch } from './Switch';

const meta = {
  title: 'UI/Switch',
  component: Switch,
  args: { children: 'Create another' },
  argTypes: { checked: { control: 'boolean' }, disabled: { control: 'boolean' } },
} satisfies Meta<typeof Switch>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const States: Story = {
  render: () => (
    <Stack gap="3">
      <Switch>Off</Switch>
      <Switch defaultChecked>On</Switch>
      <Switch disabled>Disabled</Switch>
      <Switch disabled defaultChecked>
        Disabled, on
      </Switch>
      <Switch aria-label="Without a label" defaultChecked />
    </Stack>
  ),
};

/** Focused from the keyboard */
export const Focus: Story = {
  args: { defaultChecked: true },
  play: async () => {
    await userEvent.tab();
  },
};

/** Reduced motion: the thumb moves and the track turns the accent at once, with no slide */
export const ReducedMotion: Story = {
  globals: { motion: 'reduce' },
};
