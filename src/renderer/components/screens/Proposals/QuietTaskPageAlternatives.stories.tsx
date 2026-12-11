/**
 * A proposal, not the design system: alternatives to the task page's rail (Proposals/Quiet/Task
 * page), for comparing side by side. The same task, the same content and the same building blocks
 * (the sheet's property rows, the pills); only where the properties sit changes:
 *
 * 1. **Grid** — the properties under the title, as the sheet's rows in two columns; one column.
 * 2. **Side column** — a plain column at the page's edge (no cards), as Linear's issue view.
 * 3. **Pills** — the pill rows under the title at every width (today's narrow layout).
 * 4. **Key facts** — one quiet line (status, priority, due) with "Details" opening the rest.
 */
import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import {
  Add,
  ArrowRight,
  CalendarDate,
  ChevronDown,
  Favorite,
  Mention,
  More,
  Notes,
  OpenIn,
  PullRequest,
  Scheduled,
  Unlink,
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
import styles from './QuietTaskPageAlternatives.module.css';
import { cx, QButton } from './QuietComponents';
import { QuietWindow } from './QuietFrame';
import { Prop } from './QuietEntities';

const meta = {
  title: 'Proposals/Quiet/Task page, alternatives',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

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

const pill = (children: ReactNode, empty?: boolean) => (
  <span className={cx(base.control, blocks.propPill, empty && blocks.propPillEmpty)}>
    {children}
  </span>
);

const projectDot = (
  <span className={blocks.dot} style={{ background: resolveColor('blue'), margin: 0 }} />
);

/** The project and the source over the title, and the title. */
function TitleBlock({ children }: { children?: ReactNode }) {
  return (
    <div className={page.titleBlock}>
      <div className={page.crumbs}>
        {pill(<>{projectDot}Auth Overhaul</>)}
        {pill(
          <>
            <ProviderLogo provider="linear" size={12} />
            ENG-124
          </>,
        )}
      </div>
      <h1 className={page.title}>Implement OAuth2 PKCE flow</h1>
      {children}
    </div>
  );
}

/** The description, subtasks, task note and mentions: the same in every alternative. */
function Body() {
  return (
    <>
      <div className={page.description}>
        {PKCE_DESCRIPTION.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </div>
      <section className={page.section}>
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
            <span className={page.subKey}>
              {pill(
                <>
                  <ProviderLogo provider="linear" size={12} />
                  {key}
                </>,
              )}
            </span>
            <span className={blocks.subDate}>{due}</span>
          </div>
        ))}
        <div className={page.addRow}>
          <Add size={14} />
          Add subtask
        </div>
      </section>
      <section className={page.section}>
        <div className={blocks.sheetSectionHead}>Task note</div>
        <div className={blocks.noteRow}>
          <Notes size={14} />
          <span className={blocks.subTitle}>Implement OAuth2 PKCE flow</span>
          <span className={blocks.subDate}>Edited 2h ago</span>
        </div>
      </section>
      <section className={page.section}>
        <div className={blocks.sheetSectionHead}>
          Mentioned in
          <span className={blocks.sheetCount}>{MENTIONS.length}</span>
        </div>
        {MENTIONS.map(([title, where, when]) => (
          <div key={title} className={blocks.subRow}>
            <Mention size={14} style={{ color: 'var(--muted-foreground)' }} />
            <span className={blocks.subTitle}>{title}</span>
            <span className={blocks.subDate}>
              {where} · {when}
            </span>
          </div>
        ))}
      </section>
    </>
  );
}

// each property as the sheet's row: a name, then a value that opens its picker
const STATUS = (
  <Prop label="Status">
    <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
    In progress
  </Prop>
);
const PRIORITY = (
  <Prop label="Priority">
    <PriorityIcon priority={TaskPriority.HIGH} size={14} />
    High
  </Prop>
);
const START = (
  <Prop label="Start">
    <CalendarDate size={14} />
    Mon, Jun 15
  </Prop>
);
const DUE = (
  <Prop label="Due">
    <CalendarDate size={14} />
    Wed, Jun 24
  </Prop>
);
const PROJECT = (
  <Prop label="Project">
    <span className={blocks.dot} style={{ background: resolveColor('blue'), margin: '0 3px' }} />
    Auth Overhaul
  </Prop>
);
const EVENT = (
  <Prop label="Event">
    <CalendarDate size={14} style={{ color: resolveColor('green') }} />
    Mitchell / Jesse 1:1
  </Prop>
);
const SCHEDULED = (
  <Prop label="Scheduled">
    <Scheduled size={14} />
    Thu, Jun 18, 2:00 PM
  </Prop>
);
const PULL_REQUEST = (
  <Prop label="Pull request" empty>
    <Add size={14} />
    Add pull request
  </Prop>
);

/** Where the task comes from, as one quiet line: Linear's mark, the key, its status, when. */
function SourceLine({ actions = true }: { actions?: boolean }) {
  return (
    <div className={styles.sourceLine}>
      <ProviderLogo provider="linear" size={14} />
      <span className={styles.sourceKey}>Synced from Linear</span>
      <span className={styles.sourceMeta}>ENG-124 · In Progress · 3m ago</span>
      {actions && (
        <>
          <span className={styles.spacer} />
          <QButton variant="ghost" size="sm" icon={OpenIn}>
            Open in Linear
          </QButton>
          <QButton variant="ghost" size="sm" icon={Unlink}>
            Detach
          </QButton>
        </>
      )}
    </div>
  );
}

function Window({
  children,
  width,
  height,
}: {
  children: ReactNode;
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
          <QButton variant="ghost" icon={Favorite} label="Favorite" />
          <QButton variant="ghost" icon={More} label="More" />
        </>
      }
    >
      <div className={page.page}>{children}</div>
    </QuietWindow>
  );
}

/* ---------- 1. Grid: the properties under the title, two columns ---------- */

function GridPage({ width, height }: { width?: number; height?: number }) {
  return (
    <Window width={width} height={height}>
      <div className={cx(page.scroll, styles.gridScroll)}>
        <div className={styles.column}>
          <TitleBlock>
            {/* the sheet's rows, in two columns that share the page's width */}
            <div className={styles.propGrid}>
              <dl className={blocks.props}>
                {STATUS}
                {PRIORITY}
                {PROJECT}
                {EVENT}
              </dl>
              <dl className={blocks.props}>
                {START}
                {DUE}
                {SCHEDULED}
                {PULL_REQUEST}
              </dl>
            </div>
            <SourceLine />
          </TitleBlock>
          <Body />
        </div>
      </div>
    </Window>
  );
}

/* ---------- 2. Side column: a plain column at the page's edge, no cards ---------- */

function SideColumnPage() {
  return (
    <Window>
      <div className={styles.split}>
        <div className={cx(page.scroll, styles.splitMain)}>
          <div className={styles.column}>
            <TitleBlock />
            <Body />
          </div>
        </div>
        <aside className={styles.side}>
          <span className={styles.sideLabel}>Properties</span>
          <dl className={blocks.props}>
            {STATUS}
            {PRIORITY}
            {START}
            {DUE}
            {PROJECT}
            {EVENT}
            {SCHEDULED}
            {PULL_REQUEST}
          </dl>
          <div className={styles.sideDivider} />
          <span className={styles.sideLabel}>Linear</span>
          <div className={styles.sideSource}>
            <ProviderLogo provider="linear" size={14} />
            ENG-124
            <span className={styles.sourceMeta}>In Progress · 3m ago</span>
          </div>
          <div className={styles.sideActions}>
            <QButton variant="ghost" size="sm" icon={OpenIn}>
              Open in Linear
            </QButton>
            <QButton variant="ghost" size="sm" icon={Unlink}>
              Detach
            </QButton>
          </div>
        </aside>
      </div>
    </Window>
  );
}

/* ---------- 3. Pills: the pill rows under the title, at every width ---------- */

function PillsPage() {
  return (
    <Window>
      <div className={page.scroll}>
        <div className={styles.column}>
          <TitleBlock>
            <div className={styles.pills}>
              {pill(
                <>
                  <StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />
                  In progress
                </>,
              )}
              {pill(
                <>
                  <PriorityIcon priority={TaskPriority.HIGH} size={12} />
                  High
                </>,
              )}
              {pill(
                <>
                  <CalendarDate size={12} />
                  Jun 15
                  <ArrowRight size={12} />
                  Jun 24
                </>,
              )}
              {pill(<>{projectDot}Auth Overhaul</>)}
              {pill(
                <>
                  <Scheduled size={12} />
                  Thu, Jun 18, 2:00 PM
                </>,
              )}
              {pill(
                <>
                  <Add size={12} />
                  Add
                </>,
                true,
              )}
            </div>
            <div className={styles.pills}>
              {pill(
                <>
                  <ProviderLogo provider="linear" size={12} />
                  Linear ENG-124
                </>,
              )}
              {pill(
                <>
                  <CalendarDate size={12} style={{ color: resolveColor('green') }} />
                  Mitchell / Jesse 1:1
                </>,
              )}
              {pill(
                <>
                  <Mention size={12} />2 mentions
                </>,
              )}
              <span className={styles.sourceMeta}>Synced 3 min ago</span>
            </div>
          </TitleBlock>
          <Body />
        </div>
      </div>
    </Window>
  );
}

/* ---------- 4. Key facts: one quiet line, and Details for the rest ---------- */

function FactsPage({ open = false }: { open?: boolean }) {
  return (
    <Window>
      <div className={page.scroll}>
        <div className={styles.column}>
          <TitleBlock>
            <div className={styles.facts}>
              <button type="button" className={styles.fact}>
                <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
                In progress
              </button>
              <button type="button" className={styles.fact}>
                <PriorityIcon priority={TaskPriority.HIGH} size={14} />
                High
              </button>
              <button type="button" className={styles.fact}>
                <CalendarDate size={14} />
                Due Wed, Jun 24
              </button>
              <button type="button" className={styles.fact}>
                {projectDot}
                Auth Overhaul
              </button>
              <span className={styles.spacer} />
              <button type="button" className={styles.details} aria-expanded={open}>
                Details
                <ChevronDown size={12} className={open ? styles.chevronOpen : undefined} />
              </button>
            </div>
            {open && (
              <div className={styles.detailsBody}>
                <div className={styles.propGrid}>
                  <dl className={blocks.props}>
                    {START}
                    {EVENT}
                  </dl>
                  <dl className={blocks.props}>
                    {SCHEDULED}
                    <Prop label="Pull request">
                      <PullRequest size={14} />
                      auth#212
                    </Prop>
                  </dl>
                </div>
                <SourceLine />
              </div>
            )}
          </TitleBlock>
          <Body />
        </div>
      </div>
    </Window>
  );
}

/** 1. The properties under the title as the sheet's rows, in two columns; one centred column. */
export const Grid: Story = {
  name: '1. Grid under the title (dark)',
  render: () => <GridPage />,
  globals: { theme: 'dark' },
};
export const GridLight: Story = {
  name: '1. Grid under the title (light)',
  render: () => <GridPage />,
  globals: { theme: 'light' },
};
/** The same in a narrow window: the two columns stack, nothing else changes. */
export const GridNarrow: Story = {
  name: '1. Grid under the title, a narrow window',
  render: () => <GridPage width={960} height={640} />,
  globals: { theme: 'dark' },
};

/** 2. A plain column at the page's edge, as Linear's issue view: no cards, a hairline. */
export const SideColumn: Story = {
  name: '2. Side column (dark)',
  render: () => <SideColumnPage />,
  globals: { theme: 'dark' },
};
export const SideColumnLight: Story = {
  name: '2. Side column (light)',
  render: () => <SideColumnPage />,
  globals: { theme: 'light' },
};

/** 3. The pill rows under the title at every width: today's narrow layout, made the only one. */
export const Pills: Story = {
  name: '3. Pills (dark)',
  render: () => <PillsPage />,
  globals: { theme: 'dark' },
};
export const PillsLight: Story = {
  name: '3. Pills (light)',
  render: () => <PillsPage />,
  globals: { theme: 'light' },
};

/** 4. One quiet line of the key facts, the rest behind Details. */
export const Facts: Story = {
  name: '4. Key facts (dark)',
  render: () => <FactsPage />,
  globals: { theme: 'dark' },
};
export const FactsLight: Story = {
  name: '4. Key facts (light)',
  render: () => <FactsPage />,
  globals: { theme: 'light' },
};
/** Details open: the other properties as rows, and where it comes from. */
export const FactsOpen: Story = {
  name: '4. Key facts, Details open',
  render: () => <FactsPage open />,
  globals: { theme: 'dark' },
};
