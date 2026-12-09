/**
 * A proposal, not the design system: the calendar's week in the "Quiet" direction, built from the
 * Tasks page's frame and the building blocks. Stand-ins for `CalendarView` (week), `EventBlock`
 * and the right panel; the data is the calendar screens' own (the week of Monday 22 June 2026,
 * now 8:46 AM).
 *
 * Compare with Screens/Calendar/Calendar (Week — tasks due), which shows the same week today.
 */
import type { CSSProperties, ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskStatus } from '@common/types';
import {
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  FileText,
  ListFilter,
  Plus,
  Repeat,
  Users,
  Video,
  X,
} from 'lucide-react';
import { StatusIcon } from '../../entities/StatusIcon';
import { resolveColor, type CalendarEvent } from '../../types';
import { NOW, TASKS_DUE, WEEK, WEEK_EVENTS } from '../Calendar/data';
import base from './QuietBase.module.css';
import blocks from './QuietComponents.module.css';
import styles from './QuietCalendar.module.css';
import { cx, EventHoverCard, QButton, QMenu, QMenuItem, QMenuSeparator } from './QuietComponents';
import { DockedSheet, QuietWindow } from './QuietFrame';

const meta = {
  title: 'Proposals/Quiet/Calendar',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const START_HOUR = 8;
const END_HOUR = 24;
const HOUR = 48;
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();
const dayIndex = (d: Date) => WEEK.findIndex((w) => sameDay(w, d));
const minutes = (d: Date) => d.getHours() * 60 + d.getMinutes();

function time(d: Date): string {
  const h = d.getHours() % 12 || 12;
  const m = d.getMinutes();
  return m ? `${h}:${String(m).padStart(2, '0')}` : `${h}`;
}
const ampm = (d: Date) => (d.getHours() < 12 ? 'AM' : 'PM');
const span = (e: CalendarEvent) =>
  `${time(e.start)}${ampm(e.start) === ampm(e.end) ? '' : ` ${ampm(e.start)}`} – ${time(e.end)} ${ampm(e.end)}`;

const eventColor = (e: CalendarEvent) =>
  ({ '--event': resolveColor(e.color ?? null, 'blue') }) as CSSProperties;

/**
 * Lays a day's timed events out. Events that start together share the width in lanes; one that
 * starts 15 minutes or more into another cascades over it (indented, on top), so the first keeps
 * its whole width, as calendars draw a meeting dropped into another.
 */
type Placed = { event: CalendarEvent; left: number; width: number; z: number };
function layout(events: CalendarEvent[]): Placed[] {
  const sorted = [...events].sort((a, b) => +a.start - +b.start || +b.end - +a.end);
  const out: Placed[] = [];
  let group: CalendarEvent[] = [];
  const flush = () => {
    group.forEach((event, i) =>
      out.push({ event, left: i / group.length, width: 1 / group.length, z: 1 }),
    );
    group = [];
  };
  for (const event of sorted) {
    if (group.length && +event.start - +group[0].start < 15 * 60_000) {
      group.push(event);
      continue;
    }
    flush();
    const under = out.find((p) => +p.event.start <= +event.start && +p.event.end > +event.start);
    if (under && +event.start - +under.event.start >= 15 * 60_000) {
      out.push({
        event,
        left: under.left + under.width * 0.4,
        width: under.width * 0.6,
        z: under.z + 1,
      });
    } else {
      group.push(event);
    }
  }
  flush();
  return out;
}

/** An event on the grid: a soft tint of its calendar's colour with the colour's bar; no outline. */
function EventBlock({ placed, hover }: { placed: Placed; hover?: boolean }) {
  const { event, left, width, z } = placed;
  const top = ((minutes(event.start) - START_HOUR * 60) / 60) * HOUR;
  const height = Math.max(((+event.end - +event.start) / 3_600_000) * HOUR - 2, 18);
  const short = height < 36;
  return (
    <div
      className={cx(styles.event, hover && styles.eventHover)}
      style={{
        ...eventColor(event),
        top: top + 1,
        height,
        left: `calc(${left * 100}% + 2px)`,
        width: `calc(${width * 100}% - 4px)`,
        zIndex: z,
      }}
    >
      <span className={styles.bar} />
      <span className={cx(styles.eventText, short && styles.eventShort)}>
        <span className={styles.eventTitle}>{event.title}</span>
        {!short && (
          <span className={styles.eventTime}>
            {span(event)}
            {event.meeting && (
              <Video
                size={11}
                strokeWidth={1.75}
                style={{ display: 'inline', marginLeft: 6, verticalAlign: -1 }}
              />
            )}
          </span>
        )}
      </span>
    </div>
  );
}

/** The week: the day headers, the all-day row (spanning events, then tasks due), the hours. */
function WeekView({ hover }: { hover?: string }) {
  const allDay = WEEK_EVENTS.filter((e) => e.allDay);
  const timed = WEEK_EVENTS.filter((e) => !e.allDay);
  const due = TASKS_DUE.filter((t) => dayIndex(t.start) >= 0);
  const dueByDay = WEEK.map((d) => due.filter((t) => sameDay(t.start, d)));
  const nowTop = ((minutes(NOW) - START_HOUR * 60) / 60) * HOUR;
  const hours = Array.from({ length: END_HOUR - START_HOUR }, (_, i) => START_HOUR + i);
  return (
    <div className={styles.main}>
      <div className={styles.cols}>
        <span />
        {WEEK.map((d, i) => (
          <div key={i} className={cx(styles.dayHead, sameDay(d, NOW) && styles.today)}>
            {DAY_NAMES[i]}
            <span className={styles.dayNum}>{d.getDate()}</span>
          </div>
        ))}
      </div>
      <div className={styles.allDay}>
        <span className={styles.allDayLabel}>All day</span>
        {/* the days' columns run through the all-day row, as through the hours */}
        {WEEK.map((_, i) => (
          <span
            key={`col${i}`}
            className={cx(styles.allDayCol, i > 4 && styles.weekend)}
            style={{ gridColumn: i + 2 }}
          />
        ))}
        {allDay.map((e) => {
          const from = Math.max(dayIndex(e.start), 0);
          const last = new Date(+e.end - 1);
          const to = dayIndex(last) < 0 ? 6 : dayIndex(last);
          return (
            <div
              key={e.id}
              className={styles.allDayCell}
              style={{ gridRow: 1, gridColumn: `${from + 2} / ${to + 3}` }}
            >
              <div className={styles.allDayEvent} style={eventColor(e)}>
                <span className={styles.bar} />
                {e.title}
              </div>
            </div>
          );
        })}
        {dueByDay.flatMap((tasks, i) =>
          tasks.map((t, k) => {
            const done = t.status === TaskStatus.COMPLETED || t.status === TaskStatus.CANCELLED;
            return (
              <div
                key={t.id}
                className={styles.allDayCell}
                style={{ gridRow: k + 2, gridColumn: i + 2 }}
              >
                <span className={cx(base.control, styles.taskPill, done && styles.taskDone)}>
                  <StatusIcon status={t.status ?? TaskStatus.NOT_STARTED} size={12} />
                  <span>{t.title}</span>
                </span>
              </div>
            );
          }),
        )}
      </div>
      <div className={styles.scroll}>
        <div className={styles.grid} style={{ height: hours.length * HOUR }}>
          <div className={styles.gutter}>
            {hours.slice(1).map((h, i) =>
              // an hour's label steps aside for now's when they'd touch
              Math.abs((i + 1) * HOUR - nowTop) < 16 ? null : (
                <span key={h} className={styles.hourLabel} style={{ top: (i + 1) * HOUR }}>
                  {h % 12 || 12} {h < 12 ? 'AM' : 'PM'}
                </span>
              ),
            )}
            <span className={cx(styles.hourLabel, styles.nowLabel)} style={{ top: nowTop }}>
              {time(NOW)}
            </span>
          </div>
          {WEEK.map((d, i) => (
            <div key={i} className={cx(styles.day, i > 4 && styles.weekend)}>
              {layout(timed.filter((e) => sameDay(e.start, d))).map((placed) => (
                <EventBlock
                  key={placed.event.id}
                  placed={placed}
                  hover={placed.event.id === hover}
                />
              ))}
              {sameDay(d, NOW) && <span className={styles.now} style={{ top: nowTop }} />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The month for the right panel, Monday first, the week shown on a band, today in the accent. */
function MiniMonth() {
  const days = Array.from({ length: 35 }, (_, i) => new Date(2026, 5, 1 + i));
  return (
    <div>
      <div className={cx(blocks.rangeDays, styles.miniDays)}>
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
          <span key={d} className={blocks.weekday}>
            {d}
          </span>
        ))}
        {days.map((d, i) => {
          const inWeek = dayIndex(d) >= 0;
          return (
            <span
              key={i}
              className={cx(
                blocks.rangeCell,
                inWeek && blocks.inRange,
                inWeek && i % 7 === 0 && blocks.bandRowStart,
                inWeek && i % 7 === 6 && blocks.bandRowEnd,
              )}
            >
              <button
                type="button"
                className={cx(
                  blocks.day,
                  d.getMonth() !== 5 && blocks.dayOutside,
                  sameDay(d, NOW) && blocks.dayToday,
                )}
              >
                {d.getDate()}
              </button>
            </span>
          );
        })}
      </div>
    </div>
  );
}

function AgendaRow({ glyph, title, when }: { glyph: ReactNode; title: string; when: string }) {
  return (
    <div className={styles.agendaRow}>
      {glyph}
      <span className={styles.agendaTitle}>{title}</span>
      <span className={styles.agendaWhen}>{when}</span>
    </div>
  );
}

const bar = (color: CalendarEvent['color']) => (
  <span className={styles.bar} style={eventColor({ color } as CalendarEvent)} />
);

/**
 * The agenda: the resting content of the shell's sheet column, docked beside the week as a sheet
 * is. The month (Monday first, the week shown on a band, today's red chip), the meeting up next,
 * then today's and tomorrow's agendas. Opening an event or a task puts its sheet in the same
 * column, at the same width; closing it brings the agenda back. The week never reflows.
 */
function AgendaPanel() {
  return (
    <div className={cx(blocks.sheetCard, styles.agendaPanel)}>
      <div className={blocks.sheetHeader}>
        <span className={styles.panelTitle}>June 2026</span>
        <span className={styles.spacer} />
        <QButton variant="ghost" size="sm" icon={ChevronLeft} label="Previous month" />
        <QButton variant="ghost" size="sm" icon={ChevronRight} label="Next month" />
      </div>
      <div className={blocks.sheetBody}>
        <MiniMonth />
        <div className={styles.upNext}>
          <span className={styles.label}>Up next</span>
          <span className={styles.upNextTitle}>
            {bar('green')}
            Sprint Planning
          </span>
          <span className={styles.upNextWhen}>
            <b>In 14m</b> · 9:00 – 10:00 AM
          </span>
          <div>
            <QButton size="sm" icon={Video}>
              Join
            </QButton>
          </div>
        </div>
        <div className={styles.agenda}>
          <span className={styles.label}>Today</span>
          <AgendaRow glyph={bar('green')} title="Daily Standup" when="9:30 AM" />
          <AgendaRow glyph={bar('green')} title="Mitchell / Jesse 1:1" when="10:30 AM" />
          <AgendaRow glyph={bar('blue')} title="Design Review" when="1:00 PM" />
          <AgendaRow
            glyph={<StatusIcon status={TaskStatus.NOT_STARTED} size={14} />}
            title="Write PKCE migration guide"
            when="Due"
          />
          <AgendaRow glyph={bar('amber')} title="Retrospective" when="4:00 PM" />
        </div>
        <div className={styles.agenda}>
          <span className={styles.label}>Tomorrow</span>
          <AgendaRow glyph={bar('amber')} title="AWS Incubator Course" when="All day" />
          <AgendaRow glyph={bar('green')} title="Daily Standup" when="9:30 AM" />
          <AgendaRow glyph={bar('blue')} title="Auth Overhaul Design Review" when="2:00 PM" />
        </div>
      </div>
    </div>
  );
}

/** A property's row in the event's sheet. */
function Prop({ label, children, empty }: { label: string; children: ReactNode; empty?: boolean }) {
  return (
    <>
      <dt className={blocks.propLabel}>{label}</dt>
      <dd className={blocks.propCell}>
        <button type="button" className={cx(blocks.propValue, empty && blocks.propEmpty)}>
          {children}
        </button>
      </dd>
    </>
  );
}

/**
 * An event's sheet (`sheets/EventSheet`), in the agenda's place: its calendar and the sheet's
 * actions; the title and when; the properties as rows; the task it's linked to and its note.
 */
function EventSheet() {
  return (
    <div className={blocks.sheetCard}>
      <div className={blocks.sheetHeader}>
        <span className={cx(base.control, blocks.propPill)}>
          <span className={blocks.dot} style={{ background: resolveColor('green'), margin: 0 }} />
          Work
        </span>
        <span className={styles.spacer} />
        <QButton variant="ghost" icon={ArrowUpRight} label="Open in Google Calendar" />
        <QButton variant="ghost" icon={Ellipsis} label="More" />
        <QButton variant="ghost" icon={X} label="Close" />
      </div>
      <div className={blocks.sheetBody}>
        <div>
          <h2 className={blocks.sheetTitle}>Mitchell / Jesse 1:1</h2>
          <span className={styles.upNextWhen}>Today, 10:30 – 11:00 AM · In 1h 44m</span>
        </div>
        <dl className={blocks.props}>
          <Prop label="Repeats">
            <Repeat size={14} strokeWidth={1.75} />
            Every Monday
          </Prop>
          <Prop label="Calendar">
            <span
              className={blocks.dot}
              style={{ background: resolveColor('green'), margin: '0 3px' }}
            />
            Work
          </Prop>
          <Prop label="People">
            <Users size={14} strokeWidth={1.75} />
            Mitchell, Jesse
          </Prop>
          <Prop label="Meeting">
            <Video size={14} strokeWidth={1.75} />
            Google Meet
          </Prop>
          <Prop label="Task">
            <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
            Implement OAuth2 PKCE flow
          </Prop>
        </dl>
        <div>
          <QButton icon={Video}>Join</QButton>
        </div>
        <section className={blocks.sheetSection}>
          <div className={blocks.sheetSectionHead}>Note</div>
          <div className={blocks.noteRow}>
            <FileText size={14} strokeWidth={1.75} />
            <span className={blocks.subTitle}>Mitchell / Jesse 1:1, Jun 15</span>
            <span className={blocks.subDate}>Last week</span>
          </div>
          <div className={blocks.subRow} style={{ color: 'var(--muted-foreground)', marginTop: 4 }}>
            <Plus size={14} strokeWidth={1.75} />
            New note for today
          </div>
        </section>
      </div>
    </div>
  );
}

/** The view menu: the button's menu, the current view checked, each with its key. */
function ViewMenu() {
  return (
    <QMenu className={styles.viewMenu}>
      <QMenuItem icon={CalendarDays} keys="D">
        Day
      </QMenuItem>
      <QMenuItem icon={CalendarDays} keys="W" checked highlighted>
        Week
      </QMenuItem>
      <QMenuItem icon={CalendarDays} keys="M">
        Month
      </QMenuItem>
      <QMenuSeparator />
      <QMenuItem icon={CalendarDays} keys="T">
        Go to today
      </QMenuItem>
    </QMenu>
  );
}

/**
 * The calendar page: the header (the month and its stepper; Filter and the view's menu), the week,
 * and in the sheet column the agenda, or the sheet of what's open.
 */
function QuietCalendarPage({
  hover,
  overlay,
  sheet = 'agenda',
  viewMenu = false,
}: {
  hover?: string;
  overlay?: ReactNode;
  sheet?: 'agenda' | 'event';
  viewMenu?: boolean;
}) {
  return (
    <QuietWindow page="Calendar" title="Calendar">
      <div className={styles.page}>
        <header className={styles.header}>
          <h1 className={styles.month}>June 2026</h1>
          <QButton variant="ghost" icon={ChevronLeft} label="Previous week" />
          <QButton>Today</QButton>
          <QButton variant="ghost" icon={ChevronRight} label="Next week" />
          <span className={styles.spacer} />
          <QButton icon={ListFilter}>Filter</QButton>
          <QButton state={viewMenu ? 'hover' : undefined}>
            Week
            <ChevronDown size={14} strokeWidth={1.75} style={{ marginRight: -4 }} />
          </QButton>
        </header>
        <div className={styles.body}>
          <WeekView hover={hover} />
        </div>
        {viewMenu && (
          <div className={styles.placed} style={{ right: 16, top: 44 }}>
            <ViewMenu />
          </div>
        )}
        {overlay}
        <DockedSheet>{sheet === 'event' ? <EventSheet /> : <AgendaPanel />}</DockedSheet>
      </div>
    </QuietWindow>
  );
}

/** The week of 22 June with its tasks due, now 8:46 AM on Monday; the agenda in the sheet column. */
export const Week: Story = {
  name: 'Calendar — week (dark)',
  render: () => <QuietCalendarPage />,
  globals: { theme: 'dark' },
};

/** The same week in the light theme. */
export const WeekLight: Story = {
  name: 'Calendar — week (light)',
  render: () => <QuietCalendarPage />,
  globals: { theme: 'light' },
};

/**
 * "Mitchell / Jesse 1:1" open: its sheet takes the agenda's place in the same column, at the same
 * width, so the week doesn't move. Closing it brings the agenda back.
 */
export const EventOpen: Story = {
  name: 'Calendar — an event open',
  render: () => <QuietCalendarPage hover="1on1" sheet="event" />,
  globals: { theme: 'dark' },
};

/** The same, in the light theme. */
export const EventOpenLight: Story = {
  ...EventOpen,
  name: 'Calendar — an event open (light)',
  globals: { theme: 'light' },
};

/** Resting on "Mitchell / Jesse 1:1": the event lifts a step and its hover card opens beside it. */
export const EventHover: Story = {
  name: "Calendar — an event's hover card",
  render: () => (
    <QuietCalendarPage
      hover="1on1"
      overlay={
        <div className={styles.placed} style={{ left: 172, top: 294 }}>
          <EventHoverCard />
        </div>
      }
    />
  ),
  globals: { theme: 'dark' },
};

/** The view's menu open from its button: Day, Week, Month, each with its key. */
export const ViewMenuOpen: Story = {
  name: "Calendar — the view's menu",
  render: () => <QuietCalendarPage viewMenu />,
  globals: { theme: 'dark' },
};
