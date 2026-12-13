/**
 * A proposal, not the design system: the task page's head redesigned around pills, from scratch,
 * in place of the rail. One head for the page and the sheet, in every kind of task:
 *
 * - **The status is the title's checkbox.** A round button before the title, as a row has it: the
 *   one property every task has, and the one changed most.
 * - **Pills for what is set, "+" for the rest.** Project, priority, dates and the time booked, as
 *   pills under the title, each saying what it is ("Due Wed, Jun 24", not a bare date). Nothing
 *   empty is drawn; "+" lists what can be added, with its key.
 * - **What links to it, apart.** The event or note it's linked to and its pull request are things
 *   to open, not facts about it: a second, labelled line.
 * - **A subtask says its parent** over the title, where a path would be.
 * - **A synced task's fields are Linear's**, so they are drawn as text in one band (with where it
 *   comes from, and Open in Linear), not as pills: a pill is always something you can change. The
 *   time booked and the link stay DevBrain's, as pills.
 * - **The sheet draws the same head**, smaller, so the page and the sheet read alike.
 */
import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import {
  Add,
  CalendarDate,
  Close,
  Expand,
  Favorite,
  LinkTo,
  Mention,
  More,
  Notes,
  OpenIn,
  ParentTask,
  Priority,
  Projects,
  PullRequest,
  Scheduled,
} from '../../ui/icons';
import { StatusIcon } from '../../entities/StatusIcon';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProviderLogo } from '../../entities/ProviderLogo';
import { ProgressRing } from '../../ui/ProgressRing';
import { resolveColor } from '../../types';
import { PKCE_DESCRIPTION } from '../TaskDetail/data';
import base from './QuietBase.module.css';
import blocks from './QuietComponents.module.css';
import page from './QuietTaskPage.module.css';
import styles from './QuietTaskPagePills.module.css';
import { cx, QButton, QMenu, QMenuItem, QMenuLabel } from './QuietComponents';
import { DockedSheet, QuietWindow } from './QuietFrame';

const meta = {
  title: 'Proposals/Quiet/Task page, pills',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const pill = (children: ReactNode, className?: string) => (
  <span className={cx(base.control, blocks.propPill, className)}>{children}</span>
);

const dot = (color: string) => (
  <span className={blocks.dot} style={{ background: resolveColor(color), margin: '0 2px' }} />
);

/* ---------- the head ---------- */

type Kind = 'local' | 'subtask' | 'synced' | 'new';

const TITLES: Record<Kind, string> = {
  local: 'Implement OAuth2 PKCE flow',
  subtask: 'Mobile fallback',
  synced: 'Implement OAuth2 PKCE flow',
  new: 'Rotate the staging signing keys',
};

const STATUSES: Record<Kind, TaskStatus> = {
  local: TaskStatus.IN_PROGRESS,
  subtask: TaskStatus.NOT_STARTED,
  synced: TaskStatus.IN_PROGRESS,
  new: TaskStatus.NOT_STARTED,
};

/** "+": what can be added, with its key; open in the story of a new task. */
function AddButton({ open, label }: { open?: boolean; label?: boolean }) {
  return (
    <span className={styles.menuAnchor}>
      {label ? (
        pill(
          <>
            <Add size={12} />
            Add property
          </>,
          styles.addLabel,
        )
      ) : (
        <span className={cx(base.control, blocks.propPill, styles.add)} aria-label="Add a property">
          <Add size={14} />
        </span>
      )}
      {open && (
        <QMenu className={styles.menu}>
          <QMenuLabel>Add</QMenuLabel>
          <QMenuItem icon={Projects} keys="M" highlighted>
            Project
          </QMenuItem>
          <QMenuItem icon={Priority} keys="P">
            Priority
          </QMenuItem>
          <QMenuItem icon={CalendarDate} keys="D">
            Due date
          </QMenuItem>
          <QMenuItem icon={CalendarDate}>Start date</QMenuItem>
          <QMenuItem icon={Scheduled}>Schedule time</QMenuItem>
          <QMenuItem icon={LinkTo}>Link to event or note</QMenuItem>
          <QMenuItem icon={PullRequest}>Pull request</QMenuItem>
          <QMenuItem icon={ParentTask}>Make subtask of…</QMenuItem>
        </QMenu>
      )}
    </span>
  );
}

const PROJECT = pill(<>{dot('blue')}Auth Overhaul</>);
const SCHEDULED = pill(
  <>
    <Scheduled size={12} />
    Thu, Jun 18, 2:00 PM
  </>,
);
const EVENT = pill(
  <>
    <CalendarDate size={12} style={{ color: resolveColor('green') }} />
    Mitchell / Jesse 1:1
  </>,
);
const NOTE = pill(
  <>
    <Notes size={12} />
    PKCE design notes
  </>,
);
const PR = pill(
  <>
    <PullRequest size={12} />
    api#412
  </>,
);

function Linked({ children }: { children: ReactNode }) {
  return (
    <div className={styles.pills}>
      <span className={styles.linkedLabel}>
        <LinkTo size={12} />
        Linked
      </span>
      {children}
    </div>
  );
}

function Head({
  kind,
  compact,
  menuOpen,
  link = 'event',
}: {
  kind: Kind;
  /** in a sheet: the smaller title */
  compact?: boolean;
  /** the "+" menu, open */
  menuOpen?: boolean;
  link?: 'event' | 'note';
}) {
  const synced = kind === 'synced';
  return (
    <div className={cx(styles.head, compact && styles.compact)}>
      {kind === 'subtask' && (
        <div className={styles.path}>
          <ParentTask size={12} />
          Subtask of
          {pill(
            <>
              <StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />
              Implement OAuth2 PKCE flow
            </>,
          )}
        </div>
      )}
      <div className={cx(styles.titleRow, !compact && styles.hang)}>
        <span
          className={cx(styles.status, synced && styles.statusStatic)}
          role={synced ? undefined : 'button'}
          aria-label={synced ? undefined : 'Status: In progress'}
        >
          <StatusIcon status={STATUSES[kind]} size={compact ? 16 : 18} />
        </span>
        <h1 className={styles.title}>{TITLES[kind]}</h1>
      </div>
      <div className={styles.head} style={{ gap: 'var(--space-2)' }}>
        {synced && (
          <div className={styles.band}>
            <span className={styles.bandItem}>
              <ProviderLogo provider="linear" size={14} />
              <span className={styles.bandKey}>ENG-124</span>
            </span>
            <span className={styles.bandItem}>
              <StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />
              In Progress
            </span>
            <span className={styles.bandItem}>
              <PriorityIcon priority={TaskPriority.HIGH} size={12} />
              High
            </span>
            <span className={styles.bandItem}>
              <CalendarDate size={12} />
              Due Wed, Jun 24
            </span>
            <span className={styles.bandItem}>
              {dot('blue')}
              Auth Overhaul
            </span>
            {!compact && <span className={styles.bandMeta}>Synced 3m ago</span>}
            <span className={styles.bandActions}>
              <QButton variant="ghost" size="sm" icon={OpenIn} label="Open in Linear" />
            </span>
          </div>
        )}
        {kind === 'local' && (
          <div className={styles.pills}>
            {PROJECT}
            {pill(
              <>
                <PriorityIcon priority={TaskPriority.HIGH} size={12} />
                High
              </>,
            )}
            {pill(
              <>
                <CalendarDate size={12} />
                Jun 15 → Due Wed, Jun 24
              </>,
            )}
            {SCHEDULED}
            <AddButton />
          </div>
        )}
        {kind === 'subtask' && (
          <div className={styles.pills}>
            {PROJECT}
            {pill(
              <>
                <PriorityIcon priority={TaskPriority.MEDIUM} size={12} />
                Medium
              </>,
            )}
            {pill(
              <>
                <CalendarDate size={12} />
                Due yesterday
              </>,
              styles.overdue,
            )}
            <AddButton />
          </div>
        )}
        {kind === 'synced' && (
          <div className={styles.pills}>
            {SCHEDULED}
            <AddButton />
          </div>
        )}
        {kind === 'new' && (
          <div className={styles.pills}>
            <AddButton open={menuOpen} label />
          </div>
        )}
        {(kind === 'local' || kind === 'synced') && (
          <Linked>
            {link === 'note' ? NOTE : EVENT}
            {PR}
          </Linked>
        )}
      </div>
    </div>
  );
}

/* ---------- the body ---------- */

const SUBTASKS = [
  [TaskStatus.COMPLETED, 'Generate code verifier', 'Jun 16'],
  [TaskStatus.COMPLETED, 'S256 challenge', 'Jun 17'],
  [TaskStatus.COMPLETED, 'Token exchange endpoint', 'Jun 19'],
  [TaskStatus.NOT_STARTED, 'Mobile fallback', 'Jun 24'],
] as const;

function Body({ kind, selected }: { kind: Kind; selected?: string }) {
  if (kind === 'new')
    return (
      <div className={cx(styles.description, styles.placeholder)}>
        <p>Add a description…</p>
      </div>
    );
  return (
    <>
      <div className={styles.description}>
        {(kind === 'subtask'
          ? [
              'Where the system browser is not available (older Android web views), fall back to the device code flow, and say so on the sign-in screen.',
            ]
          : PKCE_DESCRIPTION
        ).map((p) => (
          <p key={p}>{p}</p>
        ))}
      </div>
      {kind !== 'subtask' && (
        <section className={styles.section}>
          <div className={blocks.sheetSectionHead}>
            Subtasks
            <span className={blocks.sheetCount}>
              <ProgressRing value={3} total={4} size={12} />
              3/4
            </span>
          </div>
          {SUBTASKS.map(([status, title, due]) => (
            <div
              key={title}
              className={cx(blocks.subRow, status === TaskStatus.COMPLETED && blocks.subDone)}
              style={
                selected === title
                  ? { background: 'var(--selected, var(--hover))', borderRadius: 8 }
                  : undefined
              }
            >
              <StatusIcon status={status} size={14} />
              <span className={blocks.subTitle}>{title}</span>
              <span className={blocks.subDate}>{due}</span>
            </div>
          ))}
          <div className={styles.addRow}>
            <Add size={14} />
            Add subtask
          </div>
        </section>
      )}
      <section className={styles.section}>
        <div className={blocks.sheetSectionHead}>Task note</div>
        <div className={blocks.noteRow}>
          <Notes size={14} />
          <span className={blocks.subTitle}>{TITLES[kind]}</span>
          <span className={blocks.subDate}>Edited 2h ago</span>
        </div>
      </section>
      <section className={styles.section}>
        <div className={blocks.sheetSectionHead}>
          Mentioned in
          <span className={blocks.sheetCount}>2</span>
        </div>
        {[
          ['PKCE design notes', 'Auth Overhaul · 2h ago'],
          ['Sprint Planning, Jun 22', 'Meeting notes · Yesterday'],
        ].map(([title, meta]) => (
          <div key={title} className={blocks.subRow}>
            <Mention size={14} style={{ color: 'var(--muted-foreground)' }} />
            <span className={blocks.subTitle}>{title}</span>
            <span className={blocks.subDate}>{meta}</span>
          </div>
        ))}
      </section>
    </>
  );
}

/* ---------- the pages ---------- */

function TaskPage({
  kind,
  menuOpen,
  link,
  sheet,
  selected,
}: {
  kind: Kind;
  menuOpen?: boolean;
  link?: 'event' | 'note';
  sheet?: ReactNode;
  selected?: string;
}) {
  return (
    <QuietWindow
      page="Tasks"
      title={TITLES[kind]}
      actions={
        <>
          <QButton variant="ghost" icon={Favorite} label="Favorite" />
          <QButton variant="ghost" icon={More} label="More" />
        </>
      }
    >
      <div className={page.page}>
        <div className={page.scroll}>
          <div className={styles.column}>
            <Head kind={kind} menuOpen={menuOpen} link={link} />
            <Body kind={kind} selected={selected} />
          </div>
        </div>
        {sheet && <DockedSheet>{sheet}</DockedSheet>}
      </div>
    </QuietWindow>
  );
}

function SheetFrame({ chip, children }: { chip?: ReactNode; children: ReactNode }) {
  return (
    <div className={blocks.sheetCard}>
      <div className={blocks.sheetHeader}>
        {chip}
        <span className={styles.spacer} />
        <QButton variant="ghost" icon={Expand} label="Open as page" />
        <QButton variant="ghost" icon={More} label="More" />
        <QButton variant="ghost" icon={Close} label="Close" />
      </div>
      <div className={blocks.sheetBody}>{children}</div>
    </div>
  );
}

/** The note the task links to, open beside it. */
function NoteSheet() {
  return (
    <SheetFrame
      chip={pill(
        <>
          {dot('blue')}
          Auth Overhaul
        </>,
      )}
    >
      <h2 className={blocks.sheetTitle}>PKCE design notes</h2>
      <div className={styles.description}>
        <p>
          Every first-party client moves to PKCE. The verifier is 96 characters from the URL-safe
          alphabet; the challenge is its SHA-256, base64url-encoded.
        </p>
        <p>
          Codes live 10 minutes. The token endpoint rejects a code used twice and revokes the tokens
          issued from it.
        </p>
        <p>Open question: the device code fallback for older Android web views.</p>
      </div>
    </SheetFrame>
  );
}

/** A subtask, opened from its parent's page: the same head, smaller. */
function SubtaskSheet() {
  return (
    <SheetFrame>
      <Head kind="subtask" compact />
      <Body kind="subtask" />
    </SheetFrame>
  );
}

/* ---------- stories ---------- */

/** A task of your own, with everything set: the pills, then what links to it. */
export const Local: Story = {
  render: () => <TaskPage kind="local" />,
  globals: { theme: 'dark' },
};

export const LocalLight: Story = {
  render: () => <TaskPage kind="local" />,
  globals: { theme: 'light' },
};

/** A subtask: its parent over the title; overdue, in the due date's tone. */
export const Subtask: Story = {
  render: () => <TaskPage kind="subtask" />,
  globals: { theme: 'dark' },
};

/** Synced from Linear: its fields as text in one band, DevBrain's own as pills. */
export const Synced: Story = {
  render: () => <TaskPage kind="synced" />,
  globals: { theme: 'dark' },
};

export const SyncedLight: Story = {
  render: () => <TaskPage kind="synced" />,
  globals: { theme: 'light' },
};

/** A new task: nothing set, so no pills; "Add property" lists them, with their keys. */
export const New: Story = {
  render: () => <TaskPage kind="new" menuOpen />,
  globals: { theme: 'dark' },
};

/** The note it links to, open in the sheet: the page narrows and the pills wrap. */
export const NoteSheetOpen: Story = {
  render: () => <TaskPage kind="local" link="note" sheet={<NoteSheet />} />,
  globals: { theme: 'dark' },
};

/** A subtask opened from its parent: the sheet draws the same head. */
export const SubtaskInSheet: Story = {
  render: () => <TaskPage kind="local" sheet={<SubtaskSheet />} selected="Mobile fallback" />,
  globals: { theme: 'dark' },
};
