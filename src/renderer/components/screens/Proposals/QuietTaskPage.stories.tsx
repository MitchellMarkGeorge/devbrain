/**
 * A proposal, not the design system: a task's page in the "Quiet" direction, built from the Tasks
 * page's frame and the building blocks. The content (title, description, subtasks, the task note,
 * what mentions it) in a centred column; the properties in a rail beside it, as the sheet draws
 * them, so the page and the sheet read alike and nothing wraps.
 *
 * Compare with Screens/TaskDetail (Task detail), which shows the same task today.
 */
import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import {
  ArrowRight,
  ArrowUpRight,
  AtSign,
  CalendarDays,
  ChevronDown,
  Ellipsis,
  FileText,
  Plus,
  Star,
  Unlink,
} from 'lucide-react';
import { StatusIcon } from '../../entities/StatusIcon';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProviderLogo } from '../../entities/ProviderLogo';
import { ProgressRing } from '../../ui/ProgressRing';
import { resolveColor } from '../../types';
import { PKCE_DESCRIPTION } from '../TaskDetail/data';
import base from './QuietBase.module.css';
import blocks from './QuietComponents.module.css';
import styles from './QuietTaskPage.module.css';
import { cx, DateRangePicker, QButton, StatusPicker } from './QuietComponents';
import { QuietWindow } from './QuietFrame';

const meta = {
  title: 'Proposals/Quiet/Task page',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * A property's row: its name, then its value, a button that opens the property's picker (the same
 * picker the task's menu, its row and its key open). A chevron at its end says so on hover, on
 * focus and while it's open; an empty one invites.
 */
function Prop({
  label,
  children,
  empty,
  open,
}: {
  label: string;
  children: ReactNode;
  empty?: boolean;
  open?: boolean;
}) {
  return (
    <>
      <dt className={blocks.propLabel}>{label}</dt>
      <dd className={blocks.propCell}>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open || undefined}
          data-state={open ? 'open' : undefined}
          className={cx(blocks.propValue, empty && blocks.propEmpty)}
        >
          {children}
          {!empty && <ChevronDown size={12} strokeWidth={1.75} className={blocks.propChevron} />}
        </button>
      </dd>
    </>
  );
}

/** A property as a pill, for the pill row of a narrow page: it opens the same picker. */
const propPill = (children: ReactNode, empty?: boolean) => (
  <button
    type="button"
    aria-haspopup="dialog"
    className={cx(base.control, blocks.propPill, empty && blocks.propPillEmpty)}
  >
    {children}
  </button>
);

const pill = (children: ReactNode) => (
  <span className={cx(base.control, blocks.propPill)}>{children}</span>
);

const SUBTASKS = [
  [TaskStatus.COMPLETED, 'Generate code verifier', 'ENG-125', 'Jun 16'],
  [TaskStatus.COMPLETED, 'S256 challenge', 'ENG-126', 'Jun 17'],
  [TaskStatus.COMPLETED, 'Token exchange endpoint', 'ENG-127', 'Jun 19'],
  [TaskStatus.NOT_STARTED, 'Mobile fallback', 'ENG-128', 'Jun 24'],
] as const;

const MENTIONS = [
  ['PKCE design notes', 'Auth Overhaul', '2h ago'],
  ['Sprint Planning, Jun 22', 'Meeting notes', 'Yesterday'],
] as const;

/**
 * The task's page: the column, then the rail. Where the page is too narrow for the rail (under
 * about 1,000px: a compact window, or a sheet docked beside the page), the rail's properties become
 * a row of pills under the title, each opening the same picker, and the Linear card's actions move
 * to the source pill's menu.
 */
function TaskPage({
  synced = true,
  open,
  width,
  height,
}: {
  synced?: boolean;
  /** a property's picker drawn open */
  open?: 'status' | 'dates';
  width?: number;
  height?: number;
}) {
  return (
    <QuietWindow
      width={width}
      height={height}
      page="Tasks"
      title="Implement OAuth2 PKCE flow"
      actions={
        <>
          <QButton variant="ghost" icon={Star} label="Favorite" />
          <QButton variant="ghost" icon={Ellipsis} label="More" />
        </>
      }
    >
      <div className={styles.page}>
        <div className={styles.scroll}>
          <div className={styles.layout}>
            <div className={styles.content}>
              <div className={styles.titleBlock}>
                <div className={styles.crumbs}>
                  {pill(
                    <>
                      <span
                        className={blocks.dot}
                        style={{ background: resolveColor('blue'), margin: 0 }}
                      />
                      Auth Overhaul
                    </>,
                  )}
                  {synced &&
                    pill(
                      <>
                        <ProviderLogo provider="linear" size={12} />
                        ENG-124
                      </>,
                    )}
                </div>
                <h1 className={styles.title}>Implement OAuth2 PKCE flow</h1>
                <div className={styles.pillRow}>
                  {propPill(
                    <>
                      <StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />
                      In progress
                    </>,
                  )}
                  {propPill(
                    <>
                      <PriorityIcon priority={TaskPriority.HIGH} size={12} />
                      High
                    </>,
                  )}
                  {propPill(
                    <>
                      <CalendarDays size={12} strokeWidth={1.75} />
                      Jun 15
                      <ArrowRight size={12} strokeWidth={1.75} />
                      Jun 24
                    </>,
                  )}
                  {propPill(
                    <>
                      <CalendarDays
                        size={12}
                        strokeWidth={1.75}
                        style={{ color: resolveColor('green') }}
                      />
                      Mitchell / Jesse 1:1
                    </>,
                  )}
                  {propPill(
                    <>
                      <Plus size={12} strokeWidth={1.75} />
                      Link
                    </>,
                    true,
                  )}
                </div>
              </div>
              <div className={styles.description}>
                {PKCE_DESCRIPTION.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
              <section className={styles.section}>
                <div className={blocks.sheetSectionHead}>
                  Subtasks
                  <span className={blocks.sheetCount}>
                    <ProgressRing value={3} total={4} size={12} />
                    3/4
                  </span>
                </div>
                {SUBTASKS.map(([status, title, key, due]) => (
                  <div
                    key={title}
                    className={cx(blocks.subRow, status === TaskStatus.COMPLETED && blocks.subDone)}
                  >
                    <StatusIcon status={status} size={14} />
                    <span className={blocks.subTitle}>{title}</span>
                    {synced && (
                      <span className={styles.subKey}>
                        {pill(
                          <>
                            <ProviderLogo provider="linear" size={12} />
                            {key}
                          </>,
                        )}
                      </span>
                    )}
                    <span className={blocks.subDate}>{due}</span>
                  </div>
                ))}
                <div className={styles.addRow}>
                  <Plus size={14} strokeWidth={1.75} />
                  Add subtask
                </div>
              </section>
              <section className={styles.section}>
                <div className={blocks.sheetSectionHead}>Task note</div>
                <div className={blocks.noteRow}>
                  <FileText size={14} strokeWidth={1.75} />
                  <span className={blocks.subTitle}>Implement OAuth2 PKCE flow</span>
                  <span className={blocks.subDate}>Edited 2h ago</span>
                </div>
              </section>
              <section className={styles.section}>
                <div className={blocks.sheetSectionHead}>
                  Mentioned in
                  <span className={blocks.sheetCount}>{MENTIONS.length}</span>
                </div>
                {MENTIONS.map(([title, where, when]) => (
                  <div key={title} className={blocks.subRow}>
                    <AtSign
                      size={14}
                      strokeWidth={1.75}
                      style={{ color: 'var(--muted-foreground)' }}
                    />
                    <span className={blocks.subTitle}>{title}</span>
                    <span className={blocks.subDate}>
                      {where} · {when}
                    </span>
                  </div>
                ))}
              </section>
            </div>

            <aside className={styles.rail}>
              <div className={styles.card}>
                <span className={styles.cardLabel}>Properties</span>
                <dl className={blocks.props}>
                  <Prop label="Status" open={open === 'status'}>
                    <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
                    In progress
                  </Prop>
                  <Prop label="Priority">
                    <PriorityIcon priority={TaskPriority.HIGH} size={14} />
                    High
                  </Prop>
                  <Prop label="Start">
                    <CalendarDays size={14} strokeWidth={1.75} />
                    Mon, Jun 15
                  </Prop>
                  <Prop label="Due" open={open === 'dates'}>
                    <CalendarDays size={14} strokeWidth={1.75} />
                    Wed, Jun 24
                  </Prop>
                  <Prop label="Project">
                    <span
                      className={blocks.dot}
                      style={{ background: resolveColor('blue'), margin: '0 3px' }}
                    />
                    Auth Overhaul
                  </Prop>
                  <Prop label="Event">
                    <CalendarDays
                      size={14}
                      strokeWidth={1.75}
                      style={{ color: resolveColor('green') }}
                    />
                    Mitchell / Jesse 1:1
                  </Prop>
                  <Prop label="Link" empty>
                    <Plus size={14} strokeWidth={1.75} />
                    Add link
                  </Prop>
                </dl>
              </div>
              {synced && (
                <div className={styles.card}>
                  <span className={styles.cardLabel}>Synced from Linear</span>
                  <div className={styles.source}>
                    <ProviderLogo provider="linear" size={14} />
                    ENG-124
                    <span className={styles.sourceMeta}>In Progress · 3m ago</span>
                  </div>
                  <div className={styles.cardActions}>
                    <QButton variant="ghost" size="sm" icon={ArrowUpRight}>
                      Open in Linear
                    </QButton>
                    <QButton variant="ghost" size="sm" icon={Unlink}>
                      Detach
                    </QButton>
                  </div>
                </div>
              )}
            </aside>
          </div>
        </div>
        {open === 'status' && (
          <div className={styles.placed} style={{ left: 918, top: 100 }}>
            <StatusPicker />
          </div>
        )}
        {open === 'dates' && (
          <div className={styles.placed} style={{ right: 96, top: 188 }}>
            <DateRangePicker start={new Date(2026, 5, 15)} end={new Date(2026, 5, 24)} />
          </div>
        )}
      </div>
    </QuietWindow>
  );
}

/** A task synced from Linear, with subtasks, its note and what mentions it. */
export const Synced: Story = {
  name: 'Task page (dark)',
  render: () => <TaskPage />,
  globals: { theme: 'dark' },
};

/** The same task in the light theme. */
export const SyncedLight: Story = {
  name: 'Task page (light)',
  render: () => <TaskPage />,
  globals: { theme: 'light' },
};

/** A local task: no source pills, no Linear card. */
export const Local: Story = {
  name: 'Task page, a local task',
  render: () => <TaskPage synced={false} />,
  globals: { theme: 'dark' },
};

/**
 * A narrow page (the compact window, 960 × 640): the rail's properties as a row of pills under the
 * title, each opening the same picker.
 */
export const Narrow: Story = {
  name: 'Task page, a narrow window',
  render: () => <TaskPage width={960} height={640} />,
  globals: { theme: 'dark' },
};

/** The same, in the light theme. */
export const NarrowLight: Story = {
  ...Narrow,
  name: 'Task page, a narrow window (light)',
  globals: { theme: 'light' },
};

/**
 * Editing a property: its value is a button; clicking it (or S, as anywhere a task is focused)
 * opens the status picker under it, the current status checked.
 */
export const EditStatus: Story = {
  name: 'Task page, changing the status',
  render: () => <TaskPage open="status" />,
  globals: { theme: 'dark' },
};

/** Clicking the start or due date opens the range picker for both, in the light theme. */
export const EditDates: Story = {
  name: 'Task page, changing the dates (light)',
  render: () => <TaskPage open="dates" />,
  globals: { theme: 'light' },
};
