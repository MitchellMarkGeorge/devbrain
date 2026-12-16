import type { Meta, StoryObj } from '@storybook/react-vite';
import { Notes, Projects } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { EntityPill } from '../../entities/EntityPill';
import { Icon } from '../../ui/Icon';
import { TaskStatus } from '@common/types';
import { ListRow } from './ListRow';
import { ListRowSkeleton } from './ListRowSkeleton';

const meta = {
  title: 'Lists/ListRow',
  component: ListRow,
  args: {
    icon: <Icon icon={Notes} size={14} />,
    title: 'PKCE design notes',
    excerpt: 'S256 challenge, 96-char verifier, 10-minute code TTL.',
    meta: '2h ago',
    onSelect: () => {},
  },
  decorators: [
    (Story) => (
      // a row is a grid's: drawn alone, it is in one
      <div role="grid" aria-label="Rows" style={{ maxWidth: 1152 }}>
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

/** Compact, in a short list that doesn't select: no selection strip, the glyph 8px in. */
export const Compact: Story = {
  args: { ...Default.args, compact: true, onSelect: undefined },
};

/** Rest, hover (the hover fill; the checkbox fades in), selected (the accent's tint), keyboard focus and muted. */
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
        <Button size="sm">Restore</Button>
        <Button variant="destructive" size="sm">
          Delete
        </Button>
      </>
    ),
  },
};

/** Selected neighbours join into one tinted block; while selecting, every row shows its checkbox. */
export const SelectedBlock: Story = {
  name: 'Selected, joined',
  render: (args) => (
    <div>
      <ListRow {...args} selecting />
      <ListRow {...args} selected selecting joinNext />
      <ListRow {...args} selected selecting joinPrev />
      <ListRow {...args} selecting />
    </div>
  ),
};

export const StatesDark: Story = {
  name: 'States (dark)',
  globals: { theme: 'dark' },
  render: States.render,
};
export const StatesLight: Story = {
  name: 'States (light)',
  globals: { theme: 'light' },
  render: States.render,
};

/** A leaving row closes up as it fades; under reduced motion it is simply gone. */
export const ReducedMotion: Story = {
  name: 'Reduced motion',
  globals: { motion: 'reduce' },
  render: (args) => (
    <div>
      <ListRow {...args} />
      <ListRow {...args} state="hover" />
      <ListRow {...args} leaving />
      <ListRow {...args} />
    </div>
  ),
};

/**
 * `ListRowSkeleton`: a row while its list loads, on `ListRow`'s own grid: under each placeholder,
 * the loaded row's part sits in the same place.
 */
export const Loading: Story = {
  render: () => (
    <div>
      <ListRowSkeleton titleWidth={136} excerptWidth={220} pills={[132]} />
      <ListRow
        icon={<Icon icon={Notes} size={14} />}
        title="PKCE design notes"
        excerpt="S256 challenge, 96-char verifier, 10-minute code TTL."
        meta="2h ago"
      >
        <EntityPill entity={{ type: 'project', title: 'Auth overhaul', color: 'blue' }} size="sm" />
      </ListRow>
      <ListRowSkeleton titleWidth={180} />
    </div>
  ),
};
