import type { Meta, StoryObj } from '@storybook/react-vite';
import { NoteCard } from '../../notes/NoteCard';
import { CardGrid } from '../../shell/CardGrid';
import { PageContent } from '../../shell/Page';
import { ScreenFrame } from '../Shell/AppFrame';
import { NOTES } from './data';
import { NotesHeader } from './notesScreen';

const meta = {
  title: 'Screens/Notes/NotesCards',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function NotesCardsScreen({ width, height }: { width?: number; height?: number }) {
  return (
    <ScreenFrame page="Notes" title="Notes" width={width} height={height}>
      <NotesHeader layout="cards" />
      {/* three across, two in a compact window */}
      <PageContent layout="grid">
        <CardGrid gap="md">
          {NOTES.map((note) => (
            <NoteCard key={note.title} note={note} />
          ))}
        </CardGrid>
      </PageContent>
    </ScreenFrame>
  );
}

/** Display › Cards, as Quiet draws it: title, three lines of the note, its link or project, when. */
export const Cards: Story = { render: () => <NotesCardsScreen /> };

/** Figma "Notes cards — two columns below ~800px of content" (7608:58920), a 960×640 window */
export const TwoColumns: Story = {
  name: 'Cards — two columns (960px window)',
  render: () => <NotesCardsScreen width={960} height={640} />,
};
