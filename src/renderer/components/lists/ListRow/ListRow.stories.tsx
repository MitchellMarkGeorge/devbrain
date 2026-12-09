import type { Meta, StoryObj } from '@storybook/react-vite';
import { Notes, Projects } from '../../ui/Icon/icons';
import { Button } from '../../ui/Button';
import { EntityPill } from '../../entities/EntityPill';
import { Icon } from '../../ui/Icon';
import { TaskStatus } from '@common/types';
import { ListRow } from './ListRow';

const meta = {
  title: 'Lists/ListRow',
  component: ListRow,
  args: {
    icon: <Icon icon={Notes} size={16} />,
    title: 'PKCE design notes',
    excerpt: 'S256 challenge, 96-char verifier, 10-minute code TTL.',
    meta: '2h ago',
    onSelect: () => {},
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 1152 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ListRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    children: (
      <EntityPill
        entity={{
          type: 'task',
          title: 'Write PKCE migration guide',
          status: TaskStatus.IN_PROGRESS,
        }}
      />
    ),
  },
};

/** Rest, hover (checkbox shows), selected, keyboard focus and muted. */
export const States: Story = {
  render: (args) => (
    <div>
      <ListRow {...args} />
      <ListRow {...args} state="hover" />
      <ListRow {...args} selected />
      <ListRow {...args} state="focus" />
      <ListRow {...args} muted />
    </div>
  ),
};

/** Buttons that show while the row is pointed at or focused, after the meta text. */
export const HoverActions: Story = {
  args: {
    icon: <Icon icon={Projects} size={16} />,
    title: 'AI Action Items',
    excerpt: undefined,
    meta: 'Trashed 1d ago',
    metaWidth: 88,
    state: 'hover',
    actions: (
      <>
        <Button variant="outline" size="xs">
          Restore
        </Button>
        <Button variant="destructive" size="xs">
          Delete
        </Button>
      </>
    ),
  },
};
