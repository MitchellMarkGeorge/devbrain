import type { Meta, StoryObj } from '@storybook/react-vite';
import type { NoteId } from '@common/ids';
import { storyAgo } from '../../lib/story-dates';
import { PKCE_NOTE, SAMPLE_NOTES } from '../../notes/NoteCard/fixtures';
import { GroupHeading } from '../GroupHeading';
import { NoteList, type NoteListGroup, type NoteListRow } from './NoteList';

const NOTES: NoteListRow[] = [PKCE_NOTE, ...SAMPLE_NOTES].map((note, i) => ({
  ...note,
  id: `nte_${i}` as NoteId,
}));

// a long workspace: only the rows in view are drawn
const MANY: NoteListRow[] = Array.from({ length: 1000 }, (_, i) => ({
  ...NOTES[i % NOTES.length],
  id: `nte_many_${i}` as NoteId,
  title: `${NOTES[i % NOTES.length].title} (${i + 1})`,
  updatedAt: storyAgo(30 * (i + 1)),
}));

// the notes by when they were last edited, as the Notes page groups them
const GROUPS: NoteListGroup[] = [
  { id: 'today', label: 'Today', notes: NOTES.slice(0, 2) },
  { id: 'yesterday', label: 'Yesterday', notes: NOTES.slice(2, 3) },
  { id: 'week', label: 'This week', notes: NOTES.slice(3, 5) },
  { id: 'earlier', label: 'Earlier', notes: NOTES.slice(5) },
].map(({ id, label, notes }) => ({
  id,
  notes,
  heading: <GroupHeading label={label} icon={null} count={notes.length} />,
}));

const meta = {
  title: 'Lists/NoteList',
  component: NoteList,
  args: { notes: NOTES, onOpen: () => {} },
  decorators: [
    (Story) => (
      <div style={{ display: 'flex', flexDirection: 'column', height: 480, maxWidth: 1152 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NoteList>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Notes list view (Figma `7158:11693`): a row per note, newest edit first. */
export const Default: Story = {};

/** Two rows next to each other selected: they join into one block, and every row shows its checkbox. */
export const Selected: Story = { args: { defaultSelected: [NOTES[1].id, NOTES[2].id] } };

/** 1,000 notes: about 30 rows are drawn, and the scrollbar is the whole list's. */
export const Long: Story = { args: { notes: MANY } };

/**
 * Grouped (the Notes page's list, by when each note was last edited): each group's heading, then
 * its rows; the current heading sticks to the top as its group scrolls.
 */
export const Grouped: Story = { args: { notes: undefined, groups: GROUPS } };

/** Grouped, with rows in two groups selected: a heading breaks the selected block. */
export const GroupedSelected: Story = {
  args: {
    notes: undefined,
    groups: GROUPS,
    defaultSelected: [NOTES[1].id, NOTES[2].id],
  },
};
