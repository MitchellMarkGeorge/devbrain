import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskStatus } from '@common/types';
import { MentionMenu } from './MentionMenu';

const meta = {
  title: 'Editor/MentionMenu',
  component: MentionMenu,
  args: {
    groups: [
      {
        label: 'Tasks',
        items: [
          {
            kind: 'task',
            id: '124',
            title: 'Implement OAuth2 PKCE flow',
            status: TaskStatus.IN_PROGRESS,
            meta: 'Jun 24',
          },
          {
            kind: 'task',
            id: '201',
            title: 'Write PKCE migration guide',
            status: TaskStatus.NOT_STARTED,
            meta: 'Today',
          },
        ],
      },
      {
        label: 'Notes',
        items: [
          { kind: 'note', id: 'n1', title: 'PKCE design notes', meta: '2h ago' },
          { kind: 'note', id: 'n2', title: 'Architecture ADR #4 — PKCE', meta: 'Yesterday' },
        ],
      },
      {
        label: 'Events',
        items: [
          {
            kind: 'event',
            id: 'e1',
            title: 'Mitchell / Jesse 1:1',
            color: 'green',
            meta: '10:30 AM',
          },
          {
            kind: 'event',
            id: 'e2',
            title: 'Auth Overhaul Design Review',
            color: 'blue',
            meta: 'Tue',
          },
        ],
      },
    ],
  },
} satisfies Meta<typeof MentionMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

/** "@pkce": tasks, notes and events that match */
export const Default: Story = {};

/**
 * "@1:1": a repeating event is listed as its meetings around now, the next then the one before,
 * each with its day, so a note mentions one meeting (docs/calendar/occurrence-links.md, "Mentions")
 */
export const Meetings: Story = {
  args: {
    groups: [
      { label: 'Tasks', items: [] },
      { label: 'Notes', items: [] },
      {
        label: 'Events',
        items: [
          {
            kind: 'event',
            id: 'e1',
            title: 'Mitchell / Jesse 1:1',
            color: 'green',
            meta: 'Tue, Jun 23',
            originalStart: new Date('2026-06-23T14:30:00Z'),
          },
          {
            kind: 'event',
            id: 'e1',
            title: 'Mitchell / Jesse 1:1',
            color: 'green',
            meta: 'Tue, Jun 16',
            originalStart: new Date('2026-06-16T14:30:00Z'),
          },
          {
            kind: 'event',
            id: 'e2',
            title: 'Auth Overhaul Design Review',
            color: 'blue',
            meta: 'Wed, Jun 24',
          },
        ],
      },
    ],
  },
};

const NONE = [
  { label: 'Tasks', items: [] },
  { label: 'Notes', items: [] },
  { label: 'Events', items: [] },
];

/** "@": before anything is typed, what to type */
export const Hint: Story = {
  args: { groups: NONE, empty: 'Type to search tasks, notes and events' },
};

/** "@pkce" where a note can be made: Create note is the last row, and the first match is highlighted */
export const CreateNote: Story = {
  args: { createNote: 'pkce' },
};

/** "@New idea": nothing matches, so Create note is the only row, and Enter makes the note */
export const NothingMatches: Story = {
  args: { groups: NONE, createNote: 'New idea' },
};

/** "@zzz" where no note can be made (a create dialog's description): the quiet text alone */
export const NothingMatchesWithoutCreate: Story = {
  args: { groups: NONE },
};
