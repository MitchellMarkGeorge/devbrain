/**
 * A proposal, not the design system: the Notes page and a note's page in the "Quiet" direction.
 * The list is the Tasks page's: 36px rows in groups, here by when each note was last edited, with
 * each note's preview after its title and its links as pills. A note's page is the document alone
 * in its column: where it sits (its project) above the title, what it links to as pills under it,
 * then the text. Notes have no properties to edit beyond those, so no rail.
 *
 * Compare with Screens/Notes, which shows the same notes today.
 */
import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskStatus } from '@common/types';
import {
  AtSign,
  Ellipsis,
  FolderInput,
  Link,
  ListFilter,
  Plus,
  SlidersHorizontal,
  Star,
  Trash2,
} from 'lucide-react';
import { StatusIcon } from '../../entities/StatusIcon';
import { ProviderLogo } from '../../entities/ProviderLogo';
import { ProgressRing } from '../../ui/ProgressRing';
import { EditorContent } from '../../editor/EditorContent';
import { storyAgo } from '../../lib/story-dates';
import { sampleNote } from '../../notes/NoteCard/fixtures';
import { sampleEventLink, sampleProject } from '../../lists/TaskRow/fixtures';
import { NOTES } from '../Notes/data';
import base from './QuietBase.module.css';
import blocks from './QuietComponents.module.css';
import rows from './QuietTasks.module.css';
import styles from './QuietPages.module.css';
import { cx, EmptyState, QButton, QPopover } from './QuietComponents';
import { QuietWindow } from './QuietFrame';
import { Group, SelectionBar } from './QuietRows';
import { NoteCard, NoteRow, ProjectPill, type RowState } from './QuietEntities';

const meta = {
  title: 'Proposals/Quiet/Notes',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const DAY = 60 * 24;

const ALL_NOTES = [
  sampleNote({
    title: 'Standup, Jun 22',
    updatedAt: storyAgo(25),
    preview: 'PKCE behind the flag on staging; the token audit is blocked on access to the vault.',
    link: sampleEventLink('Daily standup', 'green'),
  }),
  ...NOTES.slice(0, 2),
  sampleNote({
    title: 'Rate limit spike',
    updatedAt: storyAgo(2 * DAY),
    preview: 'A token bucket per key in Redis; sliding windows cost three times the memory.',
    project: sampleProject('API Gateway v2', 'amber'),
  }),
  ...NOTES.slice(2),
  sampleNote({
    title: 'Reading list',
    updatedAt: storyAgo(16 * DAY),
    preview: 'OAuth 2.1 draft, the BFF pattern for SPAs, DPoP for sender-constrained tokens.',
  }),
];

/** The groups: by when a note was last edited, newest first. */
const AGES = [
  { label: 'Today', min: 0, max: 1 },
  { label: 'Yesterday', min: 1, max: 2 },
  { label: 'This week', min: 2, max: 7 },
  { label: 'Earlier', min: 7, max: Infinity },
];

function ageOf(updatedAt: Date): number {
  return (storyAgo(0).getTime() - updatedAt.getTime()) / (DAY * 60_000);
}

/** The Notes page: Filter and Display at the end; the notes by when they were edited, or as cards. */
function NotesPage({
  layout = 'list',
  empty = false,
  width,
  height,
  states = {},
}: {
  layout?: 'list' | 'cards';
  empty?: boolean;
  /** rows pointed at or selected, by title */
  states?: Record<string, RowState>;
  width?: number;
  height?: number;
}) {
  const notes = empty ? [] : ALL_NOTES;
  const selected = Object.values(states).filter((s) => s === 'selected').length;
  return (
    <QuietWindow page="Notes" title="Notes" width={width} height={height}>
      <div className={styles.fill}>
        <header className={rows.header}>
          <div className={rows.controls}>
            <QButton variant="ghost" icon={Plus} keys="C">
              New note
            </QButton>
            <span className={rows.spacer} />
            <QButton icon={ListFilter}>Filter</QButton>
            <QButton icon={SlidersHorizontal}>Display</QButton>
          </div>
        </header>
        {notes.length === 0 ? (
          <div className={rows.emptyWrap}>
            <EmptyState
              illustration="pages"
              title="No notes yet"
              action={
                <QButton icon={Plus} keys="C">
                  New note
                </QButton>
              }
            >
              Meeting notes, designs and decisions: write them here, as plain Markdown files.
            </EmptyState>
          </div>
        ) : layout === 'cards' ? (
          <div className={styles.cardsPage}>
            <div className={styles.cards}>
              {notes.map((note) => (
                <NoteCard key={note.title} note={note} />
              ))}
            </div>
          </div>
        ) : (
          <div className={cx(rows.list, selected > 0 && styles.selecting)}>
            {AGES.map((age) => {
              const group = notes.filter((n) => {
                const days = ageOf(n.updatedAt);
                return days >= age.min && days < age.max;
              });
              if (!group.length) return null;
              return (
                <Group
                  key={age.label}
                  glyph={null}
                  label={age.label}
                  count={group.length}
                  addable={false}
                >
                  {group.map((note) => (
                    <NoteRow key={note.title} note={note} state={states[note.title]} />
                  ))}
                </Group>
              );
            })}
          </div>
        )}
        {selected > 0 && <SelectionBar count={selected} actions={NOTE_ACTIONS} />}
      </div>
    </QuietWindow>
  );
}

/** What the selection bar offers for notes, with their keys. */
const NOTE_ACTIONS = [
  { icon: FolderInput, label: 'Move', keys: 'M' },
  { icon: Star, label: 'Favorite', keys: 'F' },
  { icon: Trash2, label: 'Trash', keys: '⌘⌫' },
];

/* ---------- a note's page ---------- */

const NOTE_TASKS = [
  [TaskStatus.IN_PROGRESS, 'Implement OAuth2 PKCE flow', 'ENG-124', 'Today'],
  [TaskStatus.IN_PROGRESS, 'Refactor token refresh logic', 'ENG-131', 'Jun 18'],
  [TaskStatus.NOT_STARTED, 'Audit token storage', 'ENG-118', 'Jun 19'],
] as const;

/** A pill that opens a popover: the control surface, at the task page's pill size. */
const pill = (children: ReactNode, open?: boolean) => (
  <button
    type="button"
    aria-haspopup="dialog"
    aria-expanded={open || undefined}
    data-state={open ? 'open' : undefined}
    className={cx(base.control, blocks.propPill)}
  >
    {children}
  </button>
);

/** The tasks made from or linked to the note, in a popover under their pill. */
function TasksPopover() {
  return (
    <QPopover className={styles.hanging}>
      <div>
        <div className={styles.popHead}>
          Tasks
          <span className={blocks.sheetCount}>3</span>
          <span className={styles.spacer} />
          <QButton variant="ghost" size="sm" icon={Link}>
            Link
          </QButton>
          <QButton variant="ghost" size="sm" icon={Plus}>
            New
          </QButton>
        </div>
        <div className={styles.popRows}>
          {NOTE_TASKS.map(([status, title, key, due]) => (
            <div key={title} className={blocks.subRow}>
              <StatusIcon status={status} size={14} />
              <span className={blocks.subTitle}>{title}</span>
              <span className={cx(base.control, rows.pill, rows.source)}>
                <ProviderLogo provider="linear" size={12} />
                {key}
              </span>
              <span className={cx(blocks.subDate, due === 'Today' && rows.today)}>{due}</span>
            </div>
          ))}
        </div>
      </div>
    </QPopover>
  );
}

/** A note's page: project, title, when it was edited, its links as pills, then the document. */
function NotePage({ tasksOpen = false }: { tasksOpen?: boolean }) {
  return (
    <QuietWindow
      page="Notes"
      title="Architecture ADR #4 — PKCE"
      actions={
        <>
          <QButton variant="ghost" icon={Star} label="Favorite" />
          <QButton variant="ghost" icon={Ellipsis} label="More" />
        </>
      }
    >
      <div className={styles.note}>
        <article className={styles.noteColumn}>
          <div>
            <ProjectPill title="Auth Overhaul" color="blue" />
          </div>
          <h1 className={styles.noteTitle}>Architecture ADR #4 — PKCE</h1>
          <span className={styles.noteMeta}>Edited yesterday · 214 words</span>
          <div className={styles.notePills}>
            {pill(
              <>
                <StatusIcon status={TaskStatus.COMPLETED} size={12} />
                Write ADR #4
              </>,
            )}
            <span className={styles.anchor}>
              {pill(
                <>
                  <ProgressRing value={0} total={3} size={12} />3 tasks · 2 in progress
                </>,
                tasksOpen,
              )}
              {tasksOpen && <TasksPopover />}
            </span>
            {pill(
              <>
                <AtSign size={12} strokeWidth={1.75} />
                Mentioned in 4
              </>,
            )}
            {pill(
              <>
                <Plus size={12} strokeWidth={1.75} />
                Link
              </>,
            )}
          </div>
          <div className={styles.noteBody}>
            <EditorContent>
              <p>
                Status: accepted. The implicit flow returns tokens in the URL fragment, where they
                leak into browser history, logs and referrer headers.
              </p>
              <h2>Decision</h2>
              <p>Every first-party client moves to the authorization code flow with PKCE:</p>
              <ul>
                <li>Use the S256 challenge method and reject plain challenges.</li>
                <li>Generate a new 96-character code verifier for every sign-in.</li>
                <li>Expire authorization codes after 10 minutes.</li>
              </ul>
              <p>The implicit flow stays behind a feature flag for one release, then is removed.</p>
              <h2>Consequences</h2>
              <p>
                Mobile clients need the system browser for sign-in; the embedded web view goes.
                Partners on the implicit grant get two weeks’ notice before the endpoint returns
                410.
              </p>
            </EditorContent>
          </div>
        </article>
      </div>
    </QuietWindow>
  );
}

/** The notes by when they were edited, today's first. */
export const List: Story = {
  name: 'Notes (dark)',
  render: () => <NotesPage />,
  globals: { theme: 'dark' },
};

/** Two notes selected: every row shows its checkbox, and the selection bar floats over the list. */
export const ListSelected: Story = {
  name: 'Notes, two selected',
  render: () => (
    <NotesPage
      states={{ 'PKCE design notes': 'selected', 'Architecture ADR #4 — PKCE': 'selected' }}
    />
  ),
  globals: { theme: 'dark' },
};

/** The same in the light theme. */
export const ListLight: Story = {
  name: 'Notes (light)',
  render: () => <NotesPage />,
  globals: { theme: 'light' },
};

/** As cards (Display › Cards): three lines of each note. */
export const Cards: Story = {
  name: 'Notes as cards',
  render: () => <NotesPage layout="cards" />,
  globals: { theme: 'dark' },
};

/** The compact window: the preview gives way first, then the title. */
export const Compact: Story = {
  name: 'Notes, a compact window',
  render: () => <NotesPage width={960} height={640} />,
  globals: { theme: 'dark' },
};

/** No notes yet. */
export const Empty: Story = {
  name: 'Notes, none yet',
  render: () => <NotesPage empty />,
  globals: { theme: 'dark' },
};

/** A note's page: the document alone in its column. */
export const Note: Story = {
  name: 'Note (dark)',
  render: () => <NotePage />,
  globals: { theme: 'dark' },
};

/** The same in the light theme. */
export const NoteLight: Story = {
  name: 'Note (light)',
  render: () => <NotePage />,
  globals: { theme: 'light' },
};

/** The tasks pill open: the note's tasks, with Link and New. */
export const NoteTasks: Story = {
  name: 'Note, its tasks open',
  render: () => <NotePage tasksOpen />,
  globals: { theme: 'dark' },
};
