import type { Meta, StoryObj } from '@storybook/react-vite';
import { DemoToolbarEnd, DemoToolbarStart } from '../../lists/ListToolbar/fixtures';
import { NoteRow } from '../../lists/NoteRow';
import { ProjectRow } from '../../lists/ProjectRow';
import { SAMPLE_PROJECTS } from '../../projects/ProjectCard/fixtures';
import { PageContent, PageToolbar } from '../../shell/Page';
import { NOTES } from '../Notes/data';
import { ScreenFrame } from '../Shell/AppFrame';

const meta = {
  title: 'Screens/Lists',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** Figma "Notes (list)" (7158:11693): the second row pointed at. */
export const NotesList: Story = {
  name: 'Notes (list)',
  render: () => (
    <ScreenFrame page="Notes" title="Notes">
      <PageToolbar
        start={<DemoToolbarStart list="notes" />}
        end={<DemoToolbarEnd list="notes" />}
      />
      <PageContent layout="list">
        <div role="grid" aria-label="Notes">
          {NOTES.map((note, i) => (
            <NoteRow
              key={note.title}
              note={note}
              state={i === 1 ? 'hover' : undefined}
              onSelect={() => {}}
            />
          ))}
        </div>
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
