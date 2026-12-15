import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent } from 'storybook/test';
import { Flex } from '../../layout/Flex';
import { SWATCHES } from '../../types';
import { ProjectTile } from './ProjectTile';

const meta = {
  title: 'Entities/ProjectTile',
  component: ProjectTile,
  args: { color: 'indigo' },
  argTypes: { color: { control: 'select', options: [null, ...SWATCHES] } },
} satisfies Meta<typeof ProjectTile>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A synced project's: the tile alone, a `span` */
export const Default: Story = {};

/** Each swatch, and no colour (blue) */
export const Colors: Story = {
  render: () => (
    <Flex gap="3">
      {SWATCHES.map((swatch) => (
        <ProjectTile key={swatch} color={swatch} />
      ))}
      <ProjectTile color={null} />
    </Flex>
  ),
};

/** As a button, the page's colour picker's trigger: pointed at it takes a deeper tint */
export const Button: Story = {
  render: (args) => (
    <ProjectTile {...args} render={<button type="button" aria-label="Change colour" />} />
  ),
};

/** Keyboard focus: `shadow-focus`, the accent ring every control takes */
export const Focus: Story = {
  render: (args) => (
    <ProjectTile {...args} render={<button type="button" aria-label="Change colour" />} />
  ),
  play: async () => {
    await userEvent.tab();
  },
};
