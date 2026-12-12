/**
 * A proposal, not the design system: alternatives to the task page's rail (Proposals/Quiet/Task
 * page), for comparing side by side. The same task, the same content and the same building blocks
 * (the sheet's property rows, the pills); only where the properties sit changes:
 *
 * 1. **Grid** — the properties under the title, as the sheet's rows in two columns; one column.
 * 2. **Side column** — a plain column at the page's edge (no cards), as Linear's issue view.
 * 3. **Pills** — the pill rows under the title at every width (today's narrow layout).
 * 4. **Key facts** — one quiet line (status, priority, due) with "Details" opening the rest.
 *
 * And from the research (Plane, Linear's project page, Things, the macOS inspector, and DevBrain's
 * own "pick your work back up"):
 *
 * 5. **Property line** — the properties as plain words with their glyphs, no chips.
 * 6. **A sentence** — the task said in words, as Home says the day; each value opens its picker.
 * 7. **Where you left off** — the property line, then the next subtask, the note, the time booked.
 * 8. **Inspector** — one column; the title bar's Details docks the full block as a panel.
 * 9. **Details at the foot** — status and due under the title, everything else after the work.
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
  ToggleSidebar,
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
  extra,
}: {
  children: ReactNode;
  width?: number;
  height?: number;
  /** a title-bar action before the star (the inspector's toggle) */
  extra?: ReactNode;
}) {
  return (
    <QuietWindow
      width={width}
      height={height}
      page="Tasks"
      title="Implement OAuth2 PKCE flow"
      actions={
        <>
          {extra}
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

/* ---------- 5. Property line: plain words with their glyphs, no chips ---------- */

/** A property as plain words and its glyph: the hover fill says it opens its picker. */
function Fact({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return (
    <button type="button" className={cx(styles.fact, muted && styles.factMuted)}>
      {children}
    </button>
  );
}

/** The properties as one line of plain words, then what it links to as a second, quieter one. */
function PropertyLine() {
  return (
    <>
      <div className={styles.facts}>
        <Fact>
          <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
          In progress
        </Fact>
        <Fact>
          <PriorityIcon priority={TaskPriority.HIGH} size={14} />
          High
        </Fact>
        <Fact>
          <CalendarDate size={14} />
          Jun 15 → Jun 24
        </Fact>
        <Fact>
          {projectDot}
          Auth Overhaul
        </Fact>
      </div>
      <div className={styles.facts}>
        <Fact muted>
          <Scheduled size={14} />
          Thu, Jun 18, 2:00 PM
        </Fact>
        <Fact muted>
          <CalendarDate size={14} style={{ color: resolveColor('green') }} />
          Mitchell / Jesse 1:1
        </Fact>
        <Fact muted>
          <ProviderLogo provider="linear" size={14} />
          ENG-124 · synced 3m ago
        </Fact>
        <Fact muted>
          <Add size={14} />
          Add
        </Fact>
      </div>
    </>
  );
}

function LinePage() {
  return (
    <Window>
      <div className={page.scroll}>
        <div className={styles.column}>
          <TitleBlock>
            <PropertyLine />
          </TitleBlock>
          <Body />
        </div>
      </div>
    </Window>
  );
}

/* ---------- 6. A sentence: the task said in words, each value its picker ---------- */

/** A value in the sentence: its words, underlined on hover, opening its picker. */
function Word({ children, tone }: { children: ReactNode; tone?: 'overdue' }) {
  return (
    <button type="button" className={cx(styles.word, tone && styles.wordOverdue)}>
      {children}
    </button>
  );
}

function SentencePage() {
  return (
    <Window>
      <div className={page.scroll}>
        <div className={styles.column}>
          <TitleBlock>
            <p className={styles.sentence}>
              <Word>
                <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
                In progress
              </Word>{' '}
              and{' '}
              <Word>
                <PriorityIcon priority={TaskPriority.HIGH} size={14} />
                high priority
              </Word>
              , due <Word>Wed, Jun 24</Word> in <Word>{projectDot}Auth Overhaul</Word>. Time on{' '}
              <Word>Thu, Jun 18 at 2:00 PM</Word>; it came out of{' '}
              <Word>
                <CalendarDate size={14} style={{ color: resolveColor('green') }} />
                Mitchell / Jesse 1:1
              </Word>
              .
            </p>
            <p className={styles.sentenceQuiet}>
              Synced from Linear as ENG-124, 3 minutes ago. Started Jun 15.
            </p>
          </TitleBlock>
          <Body />
        </div>
      </div>
    </Window>
  );
}

/* ---------- 7. Where you left off: picking the task back up comes first ---------- */

function PickUpPage() {
  return (
    <Window>
      <div className={page.scroll}>
        <div className={styles.column}>
          <TitleBlock>
            <PropertyLine />
          </TitleBlock>
          {/* what you need to pick it back up, before the description */}
          <section className={styles.pickUp}>
            <span className={styles.pickUpLabel}>Where you left off</span>
            <div className={styles.pickUpRow}>
              <StatusIcon status={TaskStatus.NOT_STARTED} size={14} />
              <span className={styles.pickUpText}>
                Next: <b>Mobile fallback</b>
              </span>
              <span className={styles.pickUpMeta}>3 of 4 subtasks done</span>
            </div>
            <div className={styles.pickUpRow}>
              <Notes size={14} />
              <span className={styles.pickUpText}>
                Last in <b>Implement OAuth2 PKCE flow</b>, the task note
              </span>
              <span className={styles.pickUpMeta}>Edited 2h ago</span>
            </div>
            <div className={styles.pickUpRow}>
              <Scheduled size={14} />
              <span className={styles.pickUpText}>
                Time on <b>Thu, Jun 18 at 2:00 PM</b>
              </span>
              <span className={styles.pickUpMeta}>in 2 days</span>
            </div>
          </section>
          <Body />
        </div>
      </div>
    </Window>
  );
}

/* ---------- 8. An inspector: one column, the properties in a panel you open ---------- */

function InspectorPage({ open = false }: { open?: boolean }) {
  const toggle = (
    <span className={open ? styles.toggleOn : undefined}>
      <QButton variant="ghost" icon={ToggleSidebar} label="Details" />
    </span>
  );
  return (
    <Window extra={toggle}>
      <div className={styles.split}>
        <div className={cx(page.scroll, styles.splitMain)}>
          <div className={styles.column}>
            <TitleBlock>
              {/* closed, the key facts stay on the page */}
              {!open && (
                <div className={styles.facts}>
                  <Fact>
                    <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
                    In progress
                  </Fact>
                  <Fact>
                    <PriorityIcon priority={TaskPriority.HIGH} size={14} />
                    High
                  </Fact>
                  <Fact>
                    <CalendarDate size={14} />
                    Due Jun 24
                  </Fact>
                </div>
              )}
            </TitleBlock>
            <Body />
          </div>
        </div>
        {/* the sheet's panel, docked as a sheet is: the same block as the task's sheet */}
        {open && (
          <aside className={styles.inspector}>
            <span className={styles.sideLabel}>Details</span>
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
            <div className={styles.sideGap} />
            <SourceLine actions={false} />
            <div className={styles.sideActions}>
              <QButton variant="ghost" size="sm" icon={OpenIn}>
                Open in Linear
              </QButton>
              <QButton variant="ghost" size="sm" icon={Unlink}>
                Detach
              </QButton>
            </div>
          </aside>
        )}
      </div>
    </Window>
  );
}

/* ---------- 9. Details at the foot: the work first, its facts after ---------- */

function FootPage() {
  return (
    <Window>
      <div className={page.scroll}>
        <div className={styles.column}>
          <TitleBlock>
            <div className={styles.facts}>
              <Fact>
                <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
                In progress
              </Fact>
              <Fact>
                <CalendarDate size={14} />
                Due Jun 24
              </Fact>
            </div>
          </TitleBlock>
          <Body />
          <section className={styles.foot}>
            <div className={blocks.sheetSectionHead}>Details</div>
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
          </section>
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

/** 5. One line of plain words with their glyphs (no chips), what it links to on a quieter line. */
export const Line: Story = {
  name: '5. Property line (dark)',
  render: () => <LinePage />,
  globals: { theme: 'dark' },
};
export const LineLight: Story = {
  name: '5. Property line (light)',
  render: () => <LinePage />,
  globals: { theme: 'light' },
};

/** 6. The task said as a sentence, as Home says the day: each value opens its picker. */
export const Sentence: Story = {
  name: '6. A sentence (dark)',
  render: () => <SentencePage />,
  globals: { theme: 'dark' },
};
export const SentenceLight: Story = {
  name: '6. A sentence (light)',
  render: () => <SentencePage />,
  globals: { theme: 'light' },
};

/** 7. The property line, then where you left off: the next subtask, the note, the time booked. */
export const PickUp: Story = {
  name: '7. Where you left off (dark)',
  render: () => <PickUpPage />,
  globals: { theme: 'dark' },
};
export const PickUpLight: Story = {
  name: '7. Where you left off (light)',
  render: () => <PickUpPage />,
  globals: { theme: 'light' },
};

/** 8. One column with the key facts; the title bar's Details docks the full block as a panel. */
export const Inspector: Story = {
  name: '8. Inspector, closed (dark)',
  render: () => <InspectorPage />,
  globals: { theme: 'dark' },
};
export const InspectorOpen: Story = {
  name: '8. Inspector, open (dark)',
  render: () => <InspectorPage open />,
  globals: { theme: 'dark' },
};
export const InspectorOpenLight: Story = {
  name: '8. Inspector, open (light)',
  render: () => <InspectorPage open />,
  globals: { theme: 'light' },
};

/** 9. Status and due under the title; every property in a Details section after the content. */
export const Foot: Story = {
  name: '9. Details at the foot (dark)',
  render: () => <FootPage />,
  globals: { theme: 'dark' },
};
export const FootLight: Story = {
  name: '9. Details at the foot (light)',
  render: () => <FootPage />,
  globals: { theme: 'light' },
};
