/**
 * A proposal, not the design system: the "Quiet" direction's motion, one live specimen per kind of
 * movement, each with Play (docs/design-system/proposals/quiet/motion.md). The rules: motion says
 * where something came from or went, never decorates; arrivals ease out, moves between two places
 * ease in and out, exits are quicker than entries; nothing bounces; every change can turn back
 * midway; reduced motion keeps the fades and drops the travel.
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskStatus } from '@common/types';
import { Check, ChevronDown, Ellipsis, Play, Plus } from 'lucide-react';
import { StatusIcon } from '../../entities/StatusIcon';
import { resolveColor } from '../../types';
import base from './QuietBase.module.css';
import styles from './QuietMotion.module.css';
import { cx, QButton, QCheckbox, QMenu, QMenuItem } from './QuietComponents';

const meta = {
  title: 'Proposals/Quiet/Motion',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** Runs `steps` (a delay in ms, then what to do) one after another; a new run cancels the last. */
function useSequence() {
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  return (steps: [number, () => void][]) => {
    timers.current.forEach(clearTimeout);
    let at = 0;
    timers.current = steps.map(([delay, run]) => {
      at += delay;
      return window.setTimeout(run, at);
    });
  };
}

function Specimen({
  name,
  timing,
  rule,
  onPlay,
  children,
}: {
  name: string;
  timing: string;
  rule: string;
  onPlay: () => void;
  children: ReactNode;
}) {
  return (
    <section className={styles.specimen} aria-label={name} data-specimen={name}>
      <div className={styles.head}>
        <span className={styles.name}>{name}</span>
        <span className={styles.timing}>{timing}</span>
      </div>
      <div className={styles.stage}>{children}</div>
      <p className={styles.rule}>{rule}</p>
      <button type="button" className={cx(base.control, styles.play)} onClick={onPlay} data-play>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px' }}>
          <Play size={12} strokeWidth={1.75} />
          Play
        </span>
      </button>
    </section>
  );
}

function Press() {
  const [pressed, setPressed] = useState(false);
  const run = useSequence();
  return (
    <Specimen
      name="Press"
      timing="80ms out"
      rule="A capsule gives a little (to 97%) the moment it's pressed, and springs back as it lets go. Rows and plain text don't move; only what acts."
      onPlay={() =>
        run([
          [0, () => setPressed(true)],
          [160, () => setPressed(false)],
        ])
      }
    >
      <div
        className={styles.press}
        data-pressed={pressed || undefined}
        style={{ display: 'flex', gap: 8 }}
      >
        <QButton variant="primary">Create task</QButton>
        <QButton icon={Plus}>New</QButton>
      </div>
    </Specimen>
  );
}

const VIEWS = ['Open', 'Upcoming', 'Completed', 'All'];

function Views() {
  const [view, setView] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const [thumb, setThumb] = useState({ left: 0, width: 0 });
  useLayoutEffect(() => {
    const el = refs.current[view];
    if (el) setThumb({ left: el.offsetLeft, width: el.offsetWidth });
  }, [view]);
  const run = useSequence();
  return (
    <Specimen
      name="Views"
      timing="200ms in-out"
      rule="The current view's surface slides to the one chosen, so you see the change rather than two buttons swapping looks. The list under it changes at once."
      onPlay={() =>
        run([
          [0, () => setView(2)],
          [500, () => setView(1)],
          [500, () => setView(0)],
        ])
      }
    >
      <div className={styles.tabs}>
        <span className={cx(base.control, styles.thumb)} style={thumb} />
        {VIEWS.map((v, i) => (
          <button
            key={v}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            className={styles.tab}
            aria-pressed={i === view}
            onClick={() => setView(i)}
          >
            {v}
          </button>
        ))}
      </div>
    </Specimen>
  );
}

function Menu() {
  const [open, setOpen] = useState(false);
  const run = useSequence();
  return (
    <Specimen
      name="Menus, popovers, cards"
      timing="150ms out · 100ms out"
      rule="An overlay grows from what opened it (96% to full, 4px toward its anchor) and fades in; it leaves a third faster. Pickers, hover cards and the calendar's cards do the same."
      onPlay={() =>
        run([
          [0, () => setOpen(true)],
          [1200, () => setOpen(false)],
        ])
      }
    >
      <div className={styles.anchor}>
        <QButton variant="ghost" icon={Ellipsis} label="More" state={open ? 'hover' : undefined} />
      </div>
      <div className={styles.overlay} data-open={open || undefined}>
        <QMenu>
          <QMenuItem keys="S" highlighted>
            Status
          </QMenuItem>
          <QMenuItem keys="P">Priority</QMenuItem>
          <QMenuItem keys="D">Due date</QMenuItem>
        </QMenu>
      </div>
    </Specimen>
  );
}

const Lines = ({ n = 3 }: { n?: number }) => (
  <div className={styles.lines}>
    {Array.from({ length: n }, (_, i) => (
      <span key={i} style={{ width: `${90 - i * 18}%` }} />
    ))}
  </div>
);

function Dialog() {
  const [open, setOpen] = useState(false);
  const run = useSequence();
  return (
    <Specimen
      name="Dialogs"
      timing="200ms out · 150ms"
      rule="The backdrop fades as the dialog rises 8px and grows from 97%. Opaque and large, it moves less than a menu does, and the palette the same way."
      onPlay={() =>
        run([
          [0, () => setOpen(true)],
          [1300, () => setOpen(false)],
        ])
      }
    >
      <div className={styles.backdrop} data-open={open || undefined} />
      <div className={styles.dialog} data-open={open || undefined}>
        Delete 3 tasks forever?
        <Lines n={2} />
      </div>
    </Specimen>
  );
}

function SheetDock() {
  const [open, setOpen] = useState(false);
  const run = useSequence();
  return (
    <Specimen
      name="A docked sheet"
      timing="250ms surface"
      rule="The sheet's column opens and the page narrows with it, in one movement; the sheet slides the last 16px in. Closing runs the same way back. The page never jumps."
      onPlay={() =>
        run([
          [0, () => setOpen(true)],
          [1300, () => setOpen(false)],
        ])
      }
    >
      <div className={styles.frame} data-open={open || undefined}>
        <div className={styles.framePage}>
          <div className={styles.frameCols}>
            {Array.from({ length: 5 }, (_, i) => (
              <span key={i} />
            ))}
          </div>
        </div>
        <div className={styles.column}>
          <div className={styles.frameSheet}>
            <Lines n={4} />
          </div>
        </div>
      </div>
    </Specimen>
  );
}

const ROWS = ['Audit token storage', 'Write PKCE migration guide', 'Integrate database connection'];

function Selection() {
  const [picked, setPicked] = useState<number[]>([]);
  const run = useSequence();
  return (
    <Specimen
      name="The selection bar"
      timing="200ms out · 100ms"
      rule="Ticking the first row raises the bar 12px from the list's foot; more rows only change its count. Clearing drops it, quicker."
      onPlay={() =>
        run([
          [0, () => setPicked([0])],
          [450, () => setPicked([0, 1])],
          [1300, () => setPicked([])],
        ])
      }
    >
      <div className={styles.list}>
        {ROWS.map((r, i) => (
          <div key={r} className={styles.row} data-selected={picked.includes(i) || undefined}>
            <QCheckbox checked={picked.includes(i)} />
            <StatusIcon status={TaskStatus.NOT_STARTED} size={12} />
            {r}
          </div>
        ))}
      </div>
      <div className={styles.bar} data-open={picked.length > 0 || undefined}>
        {Math.max(picked.length, 1)} selected{' '}
        <span style={{ opacity: 0.6 }}>· Status S · Due D</span>
      </div>
    </Specimen>
  );
}

function Fold() {
  const [folded, setFolded] = useState(false);
  const run = useSequence();
  return (
    <Specimen
      name="Groups and subtasks"
      timing="200ms in-out"
      rule="A group folds by closing up its height as its rows fade, the chevron turning with it; the rows below follow. Subtasks open and close under their parent the same way."
      onPlay={() =>
        run([
          [0, () => setFolded(true)],
          [900, () => setFolded(false)],
        ])
      }
    >
      <div className={styles.group} data-folded={folded || undefined}>
        <div className={styles.band}>
          <ChevronDown size={12} strokeWidth={1.75} className={styles.chevron} />
          <StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />
          In progress <span style={{ color: 'var(--muted-foreground)' }}>3</span>
        </div>
        <div className={styles.fold}>
          <div className={styles.foldInner}>
            {ROWS.map((r) => (
              <div key={r} className={styles.row}>
                <StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />
                {r}
              </div>
            ))}
          </div>
        </div>
        <div className={styles.band} style={{ marginTop: 4 }}>
          <ChevronDown size={12} strokeWidth={1.75} className={styles.chevron} />
          <StatusIcon status={TaskStatus.NOT_STARTED} size={12} />
          Not started <span style={{ color: 'var(--muted-foreground)' }}>4</span>
        </div>
      </div>
    </Specimen>
  );
}

function Complete() {
  const [done, setDone] = useState(false);
  const [gone, setGone] = useState(false);
  const run = useSequence();
  return (
    <Specimen
      name="Completing a task"
      timing="150ms · 600ms beat · 200ms"
      rule="The glyph fills (scaling up from 60%), the title greys, and the row stays a beat so you see it happen; then it closes up and leaves a view that hides done tasks. Undo is in the toast."
      onPlay={() =>
        run([
          [0, () => setDone(true)],
          [750, () => setGone(true)],
          [
            1300,
            () => {
              setGone(false);
              setDone(false);
            },
          ],
        ])
      }
    >
      <div className={styles.list}>
        <div className={styles.row}>
          <StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />
          Implement OAuth2 PKCE flow
        </div>
        <div className={styles.leaving} data-gone={gone || undefined}>
          <div>
            <div className={styles.row} data-done={done || undefined}>
              <span className={styles.glyph} data-done={done || undefined}>
                <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
                <StatusIcon status={TaskStatus.COMPLETED} size={14} />
              </span>
              <span className={styles.doneTitle}>Refactor token refresh logic</span>
            </div>
          </div>
        </div>
        <div className={styles.row}>
          <StatusIcon status={TaskStatus.NOT_STARTED} size={12} />
          Audit token storage
        </div>
      </div>
    </Specimen>
  );
}

function BoardDrag() {
  const [lifted, setLifted] = useState(false);
  const [moved, setMoved] = useState(false);
  const run = useSequence();
  return (
    <Specimen
      name="Board: lift, carry, set down"
      timing="100ms · 300ms · 200ms"
      rule="Picked up, the card grows 2%, tilts 1.5° and takes the floating shadow; the column under it tints. Let go, it eases into its place and lies flat; the cards around it move over in the same 200ms."
      onPlay={() =>
        run([
          [0, () => setLifted(true)],
          [160, () => setMoved(true)],
          [460, () => setLifted(false)],
          [1100, () => setMoved(false)],
        ])
      }
    >
      <div className={styles.lanes}>
        <div className={styles.lane} />
        <div className={styles.lane} data-target={(lifted && moved) || undefined} />
      </div>
      <div
        className={styles.card}
        data-lifted={lifted || undefined}
        data-moved={moved || undefined}
      >
        Audit token storage
        <Lines n={1} />
      </div>
    </Specimen>
  );
}

function Toast() {
  const [open, setOpen] = useState(false);
  const run = useSequence();
  return (
    <Specimen
      name="Toasts"
      timing="250ms surface · 150ms"
      rule="Up from the window's foot and away the same way (or sideways, with a swipe). A second one stacks above the first, which steps back."
      onPlay={() =>
        run([
          [0, () => setOpen(true)],
          [1600, () => setOpen(false)],
        ])
      }
    >
      <div className={styles.toast} data-open={open || undefined}>
        <Check size={14} strokeWidth={2} style={{ color: 'var(--status-completed)' }} />
        Completed “Refactor token refresh logic”
        <span style={{ color: 'var(--muted-foreground)' }}>Undo</span>
      </div>
    </Specimen>
  );
}

const WEEKS = [
  { days: [22, 23, 24, 25, 26, 27, 28], events: [0, 1, 3, 4] },
  { days: [29, 30, 1, 2, 3, 4, 5], events: [1, 2, 4] },
];

function WeekStep() {
  const [week, setWeek] = useState(0);
  const [phase, setPhase] = useState<'rest' | 'leaving' | 'entering'>('rest');
  const run = useSequence();
  const step = () =>
    run([
      [0, () => setPhase('leaving')],
      [
        110,
        () => {
          setWeek((w) => 1 - w);
          setPhase('entering');
        },
      ],
      [20, () => setPhase('rest')],
    ]);
  const w = WEEKS[week];
  return (
    <Specimen
      name="The calendar steps a week"
      timing="100ms out · 150ms in"
      rule="The days slide 12px the way time went (left for the next week) as they fade, and the new days come in from the other side. A change of view (week to day) only crossfades."
      onPlay={step}
    >
      <div
        className={styles.week}
        data-leaving={phase === 'leaving' || undefined}
        data-entering={phase === 'entering' || undefined}
      >
        {w.days.map((d, i) => (
          <div key={d} className={styles.day}>
            {d}
            {w.events.includes(i) && (
              <span
                className={styles.event}
                style={{ '--event': resolveColor(i % 2 ? 'blue' : 'green') } as CSSProperties}
              />
            )}
          </div>
        ))}
      </div>
    </Specimen>
  );
}

function SheetSwap() {
  const [first, setFirst] = useState(true);
  const run = useSequence();
  return (
    <Specimen
      name="A sheet shows another item"
      timing="100ms crossfade"
      rule="Opening a linked item in the same sheet only crossfades its content in place: the sheet doesn't slide out and back, as it never left."
      onPlay={() =>
        run([
          [0, () => setFirst(false)],
          [900, () => setFirst(true)],
        ])
      }
    >
      <div className={styles.swap}>
        <div data-hidden={!first || undefined}>
          Implement OAuth2 PKCE flow
          <Lines n={3} />
        </div>
        <div data-hidden={first || undefined}>
          PKCE design notes
          <Lines n={4} />
        </div>
      </div>
    </Specimen>
  );
}

function MotionPage() {
  return (
    <div className={base.quiet}>
      <main className={styles.page} style={{ borderRadius: 0, boxShadow: 'none' }}>
        <div className={styles.intro}>
          <h1>Motion</h1>
          <p>
            Motion says where something came from or went; it never decorates. Arrivals ease out,
            moves between two places ease in and out, exits are a third quicker, nothing bounces,
            and every change can turn back midway. With reduced motion, the fades stay and the
            travel goes.
          </p>
        </div>
        <div className={styles.grid}>
          <Press />
          <Views />
          <Menu />
          <Dialog />
          <SheetDock />
          <SheetSwap />
          <Selection />
          <Fold />
          <Complete />
          <BoardDrag />
          <Toast />
          <WeekStep />
        </div>
      </main>
    </div>
  );
}

/** Every kind of movement, live: press Play on one to see it. */
export const Motion: Story = {
  name: 'Motion (dark)',
  render: () => <MotionPage />,
  globals: { theme: 'dark' },
};

/** The same in the light theme. */
export const MotionLight: Story = {
  name: 'Motion (light)',
  render: () => <MotionPage />,
  globals: { theme: 'light' },
};
