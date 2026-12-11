import type { Meta, StoryObj } from '@storybook/react-vite';
import { Flex } from '../../layout/Flex';
import { Text } from '../../layout/Text';
import { Spinner } from './Spinner';

const meta = {
  title: 'UI/Spinner',
  component: Spinner,
  args: { label: 'Loading' },
} satisfies Meta<typeof Spinner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { globals: { theme: 'dark' } };

export const Light: Story = { globals: { theme: 'light' } };

/** 16px beside a line of text, 20px on its own above a dialog's words. */
export const Sizes: Story = {
  render: () => (
    <Flex gap="4" align="center">
      <Spinner size={16} label="Loading" />
      <Spinner size={20} label="Loading" />
    </Flex>
  ),
  globals: { theme: 'dark' },
};

/** In the secondary grey beside what it waits for: the text's colour is the turning quarter. */
export const WithWords: Story = {
  render: () => (
    <Flex gap="2" align="center">
      <Text tone="muted" size="sm" style={{ display: 'inline-flex' }}>
        <Spinner />
      </Text>
      <Text tone="muted" size="sm">
        Syncing…
      </Text>
    </Flex>
  ),
  globals: { theme: 'dark' },
};
