import type { Meta, StoryObj } from '@storybook/react-vite';
import { Stack } from '../../layout/Flex';
import { Status } from './Status';

const meta = {
  title: 'Integrations/Status',
  component: Status,
  args: { tone: 'ok', children: 'Synced 3 min ago' },
} satisfies Meta<typeof Status>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { globals: { theme: 'dark' } };

function Tones() {
  return (
    <Stack gap="3">
      <Status tone="ok">Synced 3 min ago</Status>
      <Status tone="attention">Signed out</Status>
      <Status tone="attention">Couldn’t sync · Reconnect</Status>
      <Status tone="off">Off</Status>
    </Stack>
  );
}

/** Green while it syncs, amber when it needs you (a sync that failed too), grey when it's off. */
export const AllTones: Story = {
  name: 'Every tone',
  render: () => <Tones />,
  globals: { theme: 'dark' },
};

export const AllTonesLight: Story = {
  name: 'Every tone (light)',
  render: () => <Tones />,
  globals: { theme: 'light' },
};
