import type { Meta, StoryObj } from '@storybook/react-vite';
import { PKCE_NOTE, SAMPLE_NOTES } from '../../notes/NoteCard/fixtures';
import { NoteRow } from './NoteRow';
import { NoteRowSkeleton } from './NoteRowSkeleton';

const meta = {
  title: 'Lists/NoteRow',
  component: NoteRow,
  args: { note: PKCE_NOTE, onSelect: () => {} },
  decorators: [
    (Story) => (
      // a row is a grid's: drawn alone, it is in one
      <div role="grid" aria-label="Notes" style={{ maxWidth: 1152 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NoteRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A task's note: its preview, the task and project pills, and when it was edited. */
export const Default: Story = {};
export const Hover: Story = { args: { state: 'hover' } };
export const Selected: Story = { args: { selected: true } };
/** A long excerpt shortens first; the title and pills keep their width. */
export const Narrow: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 640 }}>
        <Story />
      </div>
    ),
  ],
};

/** Notes edited at different times, linked to an event, a project, or nothing. */
export const List: Story = {
  render: () => (
    <div>
      {SAMPLE_NOTES.map((note) => (
        <NoteRow key={note.title} note={note} onSelect={() => {}} />
      ))}
    </div>
  ),
};

/** Pointed at, selected (joined with its selected neighbour) and focused, then at rest. */
export const States: Story = {
  render: () => (
    <div>
      <NoteRow note={SAMPLE_NOTES[0]} state="hover" onSelect={() => {}} />
      <NoteRow note={SAMPLE_NOTES[1]} selected selecting joinNext onSelect={() => {}} />
      <NoteRow note={SAMPLE_NOTES[2]} selected selecting joinPrev onSelect={() => {}} />
      <NoteRow note={PKCE_NOTE} state="focus" selecting onSelect={() => {}} />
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

/** Reduced motion: the checkbox and the fill change at once. */
export const ReducedMotion: Story = {
  ...States,
  name: 'Reduced motion',
  globals: { motion: 'reduce' },
};

/** `NoteRowSkeleton`: the notes while they load, the parts where a note's will be. */
export const Loading: Story = {
  render: () => (
    <div>
      <NoteRowSkeleton titleWidth={160} />
      <NoteRowSkeleton titleWidth={220} excerptWidth={160} pill={false} />
      <NoteRow note={SAMPLE_NOTES[0]} onSelect={() => {}} />
    </div>
  ),
};
