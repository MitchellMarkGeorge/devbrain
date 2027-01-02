import type { Meta, StoryObj } from '@storybook/react-vite';
import { Projects as ProjectsIcon } from '../../ui/icons';
import { TaskStatus } from '@common/types';
import { StatusIcon } from '../../entities/StatusIcon';
import { Icon } from '../../ui/Icon';
import { Progress } from '../../ui/Progress';
import { storyDate } from '../../lib/story-dates';
import { HomeMeetingRow, HomeRow, HomeRowNote, type HomeMeetingData } from './HomeRow';
import { HomeRowSkeleton } from './HomeRowSkeleton';

function meeting(title: string, startAt: Date, color: string, link = false): HomeMeetingData {
  return {
    title,
    startAt,
    endAt: new Date(startAt.getTime() + 30 * 60_000),
    allDay: false,
    meetingUrl: link ? 'https://meet.google.com/abc-defg-hij' : null,
    color,
  };
}

const meta = {
  title: 'Home/HomeRow',
  component: HomeRow,
  args: {
    icon: <Icon icon={ProjectsIcon} style={{ color: 'var(--swatch-blue)' }} />,
    title: 'Auth Overhaul',
    meta: 'Due Jul 1',
  },
  decorators: [
    (Story) => (
      <div style={{ width: 736, padding: 24 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof HomeRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/**
 * Meetings, from core's events at 9:48 AM, in columns that line up: the next one counts down in
 * the title colour, with Join (the page passes `onJoin` from 5 minutes before the start); later
 * ones show their span; time scheduled for a task among them, with the task's status icon
 * (`glyph`); tomorrow's first meeting dimmed, with its weekday.
 */
export const Meetings: Story = {
  render: () => (
    <div>
      <HomeMeetingRow
        current
        event={meeting('Sprint Planning', storyDate(0, 10), 'green', true)}
        onJoin={() => {}}
      />
      <HomeMeetingRow event={meeting('Mitchell / Jesse 1:1', storyDate(0, 10, 30), 'green')} />
      <HomeMeetingRow
        event={meeting('Write PKCE migration guide', storyDate(0, 11), 'green')}
        glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={16} />}
      />
      <HomeMeetingRow event={meeting('Design Review', storyDate(0, 13), 'blue')} />
      <HomeMeetingRow muted event={meeting('Daily Standup', storyDate(1, 9, 30), 'green')} />
    </div>
  ),
};

/** Recent projects: the folder in the project's colour, a 96px bar and "3/12", then the due date or status. */
export const Projects: Story = {
  render: () => (
    <div>
      <HomeRow
        icon={<Icon icon={ProjectsIcon} style={{ color: 'var(--swatch-blue)' }} />}
        title="Auth Overhaul"
        meta="Due Jul 1"
      >
        <Progress value={25} aria-label="Auth Overhaul: 3 of 12 tasks done" style={{ width: 96 }} />
        <HomeRowNote style={{ width: 36 }}>3/12</HomeRowNote>
      </HomeRow>
      <HomeRow
        icon={<Icon icon={ProjectsIcon} style={{ color: 'var(--swatch-pink)' }} />}
        title="ML Platform"
        meta="On hold"
      >
        <Progress value={60} aria-label="ML Platform: 6 of 10 tasks done" style={{ width: 96 }} />
        <HomeRowNote style={{ width: 36 }}>6/10</HomeRowNote>
      </HomeRow>
      {/* a date in another year fits the meta's column, so the bars still line up */}
      <HomeRow
        icon={<Icon icon={ProjectsIcon} style={{ color: 'var(--swatch-red)' }} />}
        title="Web Experiences – Customer-Facing Improvements"
        meta="Due Dec 31, 2027"
      >
        <Progress value={0} aria-label="Web Experiences: 0 of 3 tasks done" style={{ width: 96 }} />
        <HomeRowNote style={{ width: 36 }}>0/3</HomeRowNote>
      </HomeRow>
    </div>
  ),
};

/** The meetings in the light theme. */
export const MeetingsLight: Story = { ...Meetings, globals: { theme: 'light' } };

/**
 * The next meeting more than an hour away: its countdown in the title colour. Within the hour, and
 * while it runs, it is amber (`date-today`), as in **Meetings**.
 */
export const NextLater: Story = {
  render: () => (
    <div>
      <HomeMeetingRow current event={meeting('Design Review', storyDate(0, 13), 'blue')} />
      <HomeMeetingRow event={meeting('Retrospective', storyDate(0, 16), 'green')} />
    </div>
  ),
};

/** `HomeRowSkeleton`: Home's rows while it loads, above a loaded row, the parts lined up. */
export const Loading: Story = {
  render: (args) => (
    <div>
      <HomeRowSkeleton titleWidth={200} />
      <HomeRowSkeleton titleWidth={260} />
      <HomeRow {...args} />
    </div>
  ),
};
