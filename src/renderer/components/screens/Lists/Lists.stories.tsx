import type { Meta, StoryObj } from '@storybook/react-vite';
import { DemoToolbarEnd, DemoToolbarStart } from '../../lists/ListToolbar/fixtures';
import { Projects, Favorite, Delete } from '../../ui/icons';
import { NoteList } from '../../lists/NoteList';
import { SelectionBar, SelectionBarAction } from '../../lists/SelectionBar';
import { ProjectRow } from '../../lists/ProjectRow';
import { SAMPLE_PROJECTS } from '../../projects/ProjectCard/fixtures';
import { PageContent, PageToolbar } from '../../shell/Page';
import { NOTE_GROUPS, NOTE_ROWS, NotesHeader } from '../Notes/notesScreen';
import { ScreenFrame } from '../Shell/AppFrame';

const meta = {
  title: 'Screens/Lists',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The notes page as Quiet draws it (Proposals/Quiet/Notes): New note, Filter and Display in the
 * header, then the notes grouped by when they were last edited, one 36px row each.
 */
export const NotesList: Story = {
  name: 'Notes (list)',
  render: () => (
    <ScreenFrame page="Notes" title="Notes">
      <NotesHeader />
      <PageContent layout="list">
        <NoteList groups={NOTE_GROUPS} aria-label="Notes" />
      </PageContent>
    </ScreenFrame>
  ),
};

/** Two notes selected: every row shows its checkbox, and the bar floats over the list. */
export const NotesListSelected: Story = {
  name: 'Notes (list), two selected',
  render: () => (
    <ScreenFrame page="Notes" title="Notes">
      <NotesHeader />
      <PageContent layout="list" style={{ position: 'relative' }}>
        <NoteList
          groups={NOTE_GROUPS}
          aria-label="Notes"
          defaultSelected={[NOTE_ROWS[0].id, NOTE_ROWS[1].id]}
        />
        <div
          style={{
            position: 'absolute',
            insetInline: 0,
            bottom: 'var(--space-4)',
            display: 'flex',
            justifyContent: 'center',
          }}
        >
          <SelectionBar
            open
            count={2}
            floating={false}
            onClear={() => {}}
            showMore={false}
            actions={
              <>
                <SelectionBarAction icon={Projects} label="Move" keys="M" />
                <SelectionBarAction icon={Favorite} label="Favorite" keys="F" />
                <SelectionBarAction icon={Delete} label="Trash" keys="⌘⌫" />
              </>
            }
          />
        </div>
      </PageContent>
    </ScreenFrame>
  ),
};

/** The notes in a 960×640 window: each row's preview gives way first. */
export const NotesListCompact: Story = {
  name: 'Notes (list), a compact window',
  render: () => (
    <ScreenFrame page="Notes" title="Notes" width={960} height={640}>
      <NotesHeader />
      <PageContent layout="list">
        <NoteList groups={NOTE_GROUPS} aria-label="Notes" />
      </PageContent>
    </ScreenFrame>
  ),
};

/** Figma "Projects (list)" (7158:15157): the second row pointed at. */
export const ProjectsList: Story = {
  name: 'Projects (list)',
  render: () => (
    <ScreenFrame page="Projects" title="Projects">
      <PageToolbar
        start={<DemoToolbarStart list="projects" />}
        end={<DemoToolbarEnd list="projects" />}
      />
      <PageContent layout="list">
        <div role="grid" aria-label="Projects">
          {SAMPLE_PROJECTS.slice(0, 5).map((sample, i) => (
            <ProjectRow
              key={sample.project.title}
              {...sample}
              state={i === 1 ? 'hover' : undefined}
              onSelect={() => {}}
            />
          ))}
        </div>
      </PageContent>
    </ScreenFrame>
  ),
};
