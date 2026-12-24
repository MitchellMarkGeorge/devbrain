import type { ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Filter, TodoList } from '../../ui/icons';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/Popover';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { PageToolbar } from '../../shell/Page';
import { ScreenFrame } from '../Shell/AppFrame';
import { useWorkspaceShell } from '../../shell/WorkspaceShell';
import { Sheet, SheetContent } from '../../ui/Sheet';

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
 * The calendar page around a grid: the header (the month, ‹ Today ›, To schedule, Filter, the
 * view's menu), and the week with the whole page.
 */
export function CalendarScreen({
  view,
  toSchedule,
  sheet,
  children,
}: {
  view: 'month' | 'week' | 'day';
  /**
   * "To schedule n" before Filter (the week and day views): how many, and the popover's content
   * when it is drawn open
   */
  toSchedule?: { count: number; open?: ReactNode };
  /**
   * a sheet open beside the page (its `SheetHeader` and `SheetBody`), docked in the shell's column
   * as the app docks one: the page narrows, and its toolbar steps down to icons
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
            {toSchedule && (
              <Popover defaultOpen={toSchedule.open != null} modal={false}>
                <PopoverTrigger
                  render={
                    <Button icon={TodoList}>
                      To schedule
                      <span style={{ marginLeft: 2, color: 'var(--muted-foreground)' }}>
                        {toSchedule.count}
                      </span>
                    </Button>
                  }
                />
                {toSchedule.open != null && (
                  <PopoverContent size="auto" align="end" initialFocus={false}>
                    {toSchedule.open}
                  </PopoverContent>
                )}
              </Popover>
            )}
            {sheet ? (
              <Button size="icon" icon={Filter} aria-label="Filter" />
            ) : (
              <Button icon={Filter} aria-label="Filter: All calendars">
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
      </div>
    </ScreenFrame>
  );
}
