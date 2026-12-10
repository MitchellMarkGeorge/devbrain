import type { Meta, StoryObj } from '@storybook/react-vite';
import { Grid } from '../../layout/Grid';
import { HomeCards } from '../../home/HomeSection';
import { ReducedMotion } from '../../lib/story-motion';
import { NoteCard } from './NoteCard';
import { SAMPLE_NOTES, sampleNote } from './fixtures';

const meta = {
  title: 'Notes/NoteCard',
  component: NoteCard,
  args: { note: { ...SAMPLE_NOTES[0], project: null } },
} satisfies Meta<typeof NoteCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Without a project or link: the preview up to three lines, then when it was edited; 140px */
export const Default: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 280 }}>
        <Story />
      </div>
    ),
  ],
};

/** Ends with the linked event or task (else the project) and when it was edited */
export const WithLink: Story = {
  decorators: Default.decorators,
  args: { note: SAMPLE_NOTES[0] },
};

/** A note with no text yet: "Empty note" where the preview goes, in `subtle-foreground` */
export const Empty: Story = {
  decorators: Default.decorators,
  args: { note: sampleNote({ title: 'Kickoff agenda' }) },
};

/** Home's small card: 86px, one line of title and one of preview, the time, no pill */
export const Small: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 259 }}>
        <Story />
      </div>
    ),
  ],
  args: { size: 'sm', note: SAMPLE_NOTES[0] },
};

/** Home's Recent notes as its first section: three small cards in a `HomeCards` row */
export const HomeRow: Story = {
  render: () => (
    <div style={{ width: 800 }}>
      <HomeCards>
        {SAMPLE_NOTES.map((note) => (
          <NoteCard key={note.title} note={note} size="sm" />
        ))}
      </HomeCards>
    </div>
  ),
};

/** Edited times are Intl's narrow relative times against `now`. */
export const NotesCardView: Story = {
  render: () => (
    <div style={{ maxWidth: 840 }}>
      <Grid minColumnWidth="240px" gap="3">
        {SAMPLE_NOTES.map((note) => (
          <NoteCard key={note.title} note={note} />
        ))}
        <NoteCard note={sampleNote({ title: 'Untitled idea', preview: 'Menu bar quick add?' })} />
      </Grid>
    </div>
  ),
};

export const CardViewDark: Story = {
  ...NotesCardView,
  name: 'Notes card view (dark)',
  globals: { theme: 'dark' },
};
export const CardViewLight: Story = {
  ...NotesCardView,
  name: 'Notes card view (light)',
  globals: { theme: 'light' },
};

/** Reduced motion: the edge lifts on hover at once. */
export const ReducedMotionCheck: Story = {
  name: 'Reduced motion',
  decorators: Default.decorators,
  render: (args) => (
    <ReducedMotion>
      <NoteCard {...args} />
    </ReducedMotion>
  ),
};
