import type { Meta, StoryObj } from '@storybook/react-vite';
import type { CSSProperties } from 'react';
import type { ProjectId } from '@common/ids';
import { ProjectStatus } from '@common/types';
import { Calendar as DueIcon, Favorite, Status as StatusGlyph } from '../../ui/icons';
import { DemoHeader, DemoToolbarEnd, DemoToolbarStart } from '../../lists/ListToolbar/fixtures';
import { GroupHeading } from '../../lists/GroupHeading';
import { NoteRow } from '../../lists/NoteRow';
import { ProjectList, type ProjectListGroup, type ProjectListRow } from '../../lists/ProjectList';
import { SelectionBar, SelectionBarAction } from '../../lists/SelectionBar';
import { PROJECT_STATUS_LABELS, ProjectStatusIcon } from '../../entities/ProjectStatusIcon';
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

const PROJECTS: ProjectListRow[] = SAMPLE_PROJECTS.map(({ project, stats }, i) => ({
  ...project,
  id: `prj_${i}` as ProjectId,
  stats: {
    ...stats,
    numOfNotStarted: 0,
    numOfInProgress: 0,
    numOfCancelled: 0,
    numOfOverdue: 0,
  },
}));

// the All view's groups, by status, as the page draws them
const GROUPS: ProjectListGroup[] = [
  ProjectStatus.ACTIVE,
  ProjectStatus.NOT_STARTED,
  ProjectStatus.ON_HOLD,
  ProjectStatus.COMPLETED,
].flatMap((status) => {
  const projects = PROJECTS.filter((project) => project.status === status);
  return projects.length === 0
    ? []
    : [
        {
          id: String(status),
          heading: (
            <GroupHeading
              label={PROJECT_STATUS_LABELS[status]}
              icon={<ProjectStatusIcon status={status} size={14} />}
              count={projects.length}
            />
          ),
          projects,
        },
      ];
});

// the selection bar, centred over the page, 16px above its bottom edge
const pinnedBar: CSSProperties = {
  position: 'absolute',
  left: 0,
  right: 0,
  bottom: 16,
  display: 'flex',
  justifyContent: 'center',
  pointerEvents: 'none',
};

/** The Projects page (as the app draws it): its header, then the list. */
function ProjectsScreen({ view, selected }: { view: 'active' | 'all'; selected?: string[] }) {
  return (
    <ScreenFrame page="Projects" title="Projects">
      <DemoHeader list="projects" view={view} />
      {/* positioned, for the pinned selection bar */}
      <PageContent layout="list" style={{ position: 'relative' }}>
        {view === 'all' ? (
          <ProjectList
            aria-label="Projects"
            groups={GROUPS}
            showStatus={false}
            defaultSelected={selected}
          />
        ) : (
          <ProjectList
            aria-label="Projects"
            projects={PROJECTS.filter((project) => project.status === ProjectStatus.ACTIVE)}
            defaultSelected={selected}
          />
        )}
        {selected && (
          <div style={pinnedBar}>
            <SelectionBar
              count={selected.length}
              floating={false}
              style={{ pointerEvents: 'auto' }}
              actions={
                <>
                  <SelectionBarAction icon={StatusGlyph} label="Status" keys="S" />
                  <SelectionBarAction icon={DueIcon} label="Due" keys="D" />
                  <SelectionBarAction icon={Favorite} label="Favorite" keys="F" />
                </>
              }
              onClear={() => {}}
            />
          </div>
        )}
      </PageContent>
    </ScreenFrame>
  );
}

/** The Projects page's Active view (the default): one list, each row with its status. */
export const ProjectsList: Story = {
  name: 'Projects (list)',
  render: () => <ProjectsScreen view="active" />,
};

/** The All view: grouped by status under the bands, each row without its status pill. */
export const ProjectsAll: Story = {
  name: 'Projects (all, by status)',
  render: () => <ProjectsScreen view="all" />,
};

/** Two projects selected: every row shows its checkbox, and the selection bar floats over the list. */
export const ProjectsSelected: Story = {
  name: 'Projects, two selected',
  render: () => <ProjectsScreen view="all" selected={[PROJECTS[1].id, PROJECTS[2].id]} />,
};
