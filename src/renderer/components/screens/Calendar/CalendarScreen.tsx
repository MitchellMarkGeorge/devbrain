import type { ReactNode } from 'react';
import { TaskStatus } from '@common/types';
import { ChevronDown, ChevronLeft, ChevronRight, Filter } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { Calendar } from '../../ui/Calendar';
import {
  CalendarAgenda,
  CalendarAgendaItem,
  type AgendaEventData,
} from '../../calendar/CalendarAgenda';
import { CalendarUpNext } from '../../calendar/CalendarUpNext';
import { storyDate, storyDay } from '../../lib/story-dates';
import { IconButton } from '../../ui/IconButton';
import { PageToolbar } from '../../shell/Page';
import { ScreenFrame } from '../Shell/AppFrame';
import { useWorkspaceShell } from '../../shell/WorkspaceShell';
import { Sheet, SheetContent } from '../../ui/Sheet';
import { NOW } from './data';

// an hour-long event on the story's day, or `day` days after it
function agendaEvent(
  title: string,
  day: number,
  hour: number,
  minute: number,
  color: string,
): AgendaEventData {
  return {
    title,
    startAt: storyDate(day, hour, minute),
    endAt: storyDate(day, hour + 1, minute),
    allDay: false,
    color,
  };
}

const VIEW_LABELS = { month: 'Month', week: 'Week', day: 'Day' } as const;

// the sheet in the shell's column, which is there from the shell's first commit
function DockedSheet({ children }: { children: ReactNode }) {
  const { sheetContainer } = useWorkspaceShell();
  if (!sheetContainer) return null;
  return (
    <Sheet open>
      <SheetContent container={sheetContainer}>{children}</SheetContent>
    </Sheet>
  );
}

/**
 * The calendar page around a grid: the header (the month, ‹ Today ›, Filter, the view's menu) and
 * the right panel (month picker, the meeting up next, today's and tomorrow's
 * agenda).
 */
export function CalendarScreen({
  view,
  panel,
  sheet,
  children,
}: {
  view: 'month' | 'week' | 'day';
  /** what the right panel holds under the month picker, in place of the agenda */
  panel?: ReactNode;
  /**
   * a sheet open beside the page (its `SheetHeader` and `SheetBody`), docked in the shell's column
   * as the app docks one: the page narrows, its toolbar steps down to icons, and the right panel
   * gives way
   */
  sheet?: ReactNode;
  children: ReactNode;
}) {
  return (
    <ScreenFrame page="Calendar" title="Calendar">
      {/* as the page draws it: the month (its popover is the month) and ‹ Today ›; Filter and the view's menu */}
      <PageToolbar
        start={
          <>
            <Button
              variant="ghost"
              trailingIcon={ChevronDown}
              style={{
                marginLeft: -8,
                marginRight: 4,
                color: 'var(--foreground-strong)',
                fontSize: 'var(--text-md)',
                fontWeight: 'var(--font-weight-semibold)',
                letterSpacing: '-0.01em',
              }}
            >
              {sheet ? 'Jun 2026' : 'June 2026'}
            </Button>
            <div style={{ display: 'flex', gap: 4 }}>
              <IconButton icon={ChevronLeft} label={`Previous ${view}`} />
              <Button>Today</Button>
              <IconButton icon={ChevronRight} label={`Next ${view}`} />
            </div>
          </>
        }
        end={
          <>
            {sheet ? (
              <Button size="icon" icon={Filter} aria-label="Filter" />
            ) : (
              <Button icon={Filter} value="All calendars" hideValue>
                Filter
              </Button>
            )}
            <Button trailingIcon={ChevronDown}>{VIEW_LABELS[view]}</Button>
          </>
        }
      />
      {sheet && <DockedSheet>{sheet}</DockedSheet>}
      <div
        style={{
          flex: '1 1 auto',
          minHeight: 0,
          display: 'flex',
          borderTop: '1px solid var(--border)',
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
        {!sheet && (
          <aside
            style={{
              width: 256,
              flex: 'none',
              display: 'flex',
              flexDirection: 'column',
              gap: 24,
              padding: '16px 16px 16px 17px',
              borderLeft: '1px solid var(--border)',
            }}
          >
            <Calendar today={NOW} defaultMonth={NOW} />
            {panel ?? (
              <>
                <CalendarUpNext
                  event={{
                    ...agendaEvent('Sprint Planning', 0, 9, 0, 'green'),
                    meetingUrl: 'https://meet.example.com/sprint',
                  }}
                  onOpen={() => {}}
                  onJoin={() => {}}
                />
                <CalendarAgenda title="Today">
                  <CalendarAgendaItem event={agendaEvent('Daily Standup', 0, 9, 30, 'green')} />
                  <CalendarAgendaItem
                    event={agendaEvent('Mitchell / Jesse 1:1', 0, 10, 30, 'green')}
                  />
                  <CalendarAgendaItem event={agendaEvent('Design Review', 0, 13, 0, 'blue')} />
                  <CalendarAgendaItem
                    task={{
                      title: 'Write PKCE migration guide',
                      status: TaskStatus.NOT_STARTED,
                      dueDate: storyDay(0),
                    }}
                  />
                  <CalendarAgendaItem event={agendaEvent('Retrospective', 0, 16, 0, 'amber')} />
                </CalendarAgenda>
                <CalendarAgenda title="Tomorrow">
                  <CalendarAgendaItem
                    event={{
                      title: 'AWS Incubator Course',
                      startAt: storyDate(1),
                      endAt: storyDate(2),
                      allDay: true,
                      color: 'amber',
                    }}
                  />
                  <CalendarAgendaItem event={agendaEvent('Daily Standup', 1, 9, 30, 'green')} />
                  <CalendarAgendaItem
                    event={agendaEvent('Auth Overhaul Design Review', 1, 14, 0, 'blue')}
                  />
                </CalendarAgenda>
              </>
            )}
          </aside>
        )}
      </div>
    </ScreenFrame>
  );
}
