import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent } from 'storybook/test';
import { Flex } from '../../layout/Flex';
import { Radio, RadioGroup } from './Radio';

const meta = {
  title: 'UI/Radio',
  component: RadioGroup,
  args: { 'aria-label': 'Start page', defaultValue: 'home' },
  render: (args) => (
    <RadioGroup {...args}>
      <Radio value="home">Home</Radio>
      <Radio value="tasks">Tasks</Radio>
      <Radio value="last">The page you were on</Radio>
    </RadioGroup>
  ),
} satisfies Meta<typeof RadioGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

/** One choice from a few, each with its label */
export const Default: Story = {};

/** Unchosen, chosen and disabled */
export const States: Story = {
  render: () => (
    <Flex gap="4" align="center">
      <RadioGroup aria-label="Unchosen">
        <Radio value="a" aria-label="Unchosen" />
      </RadioGroup>
      <RadioGroup aria-label="Chosen" defaultValue="a">
        <Radio value="a" aria-label="Chosen" />
      </RadioGroup>
      <RadioGroup aria-label="Disabled" disabled>
        <Radio value="a" aria-label="Disabled" />
      </RadioGroup>
      <RadioGroup aria-label="Disabled, chosen" disabled defaultValue="a">
        <Radio value="a" aria-label="Disabled, chosen" />
      </RadioGroup>
    </Flex>
  ),
};

/** Focused from the keyboard: the edge comes up and the focus ring shows */
export const Focus: Story = {
  play: async () => {
    await userEvent.tab();
  },
};

/** Reduced motion: choosing fills the radio at once */
export const ReducedMotion: Story = {
  globals: { motion: 'reduce' },
};
