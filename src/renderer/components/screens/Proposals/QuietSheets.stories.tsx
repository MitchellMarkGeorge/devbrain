/**
 * A proposal, not the design system: the sheets (a task, a note or an event docked beside a page)
 * in the "Quiet" direction, built from the real components. Since the calendar's card became the
 * quick look, a sheet is the fuller view: **the item's page, in one column.**
 *
 * - **The header:** the kind ("Task", "Note", "Event"), then the item's actions before ×: open in
 *   full (⤢; a synced event's "Open in Google Calendar" instead, as events have no page) and the
 *   page's own "…" menu, which now holds what the sheet's footer did (Delete event). A trashed
 *   item has Restore and Delete forever there, as its page's title bar does.
 * - **The head:** the title (20px, edited in place), then one quiet line: a subtask's parent, a
 *   note's "Edited 2h ago", a meeting's countdown (amber within the hour) with Join, or a trashed
 *   item's "Trashed 3m ago".
 * - **The properties are the task page's rail's rows,** as one plain list with no group labels:
 *   the same pills, only what is set, "+ Add" at the foot, and a synced task's key as a row of its
 *   own. An event's are drawn the same way. The star is "Add to favorites" in "…". A
 *   note's are its page's pills.
 * - **The sections are the page's quiet ones,** adding from their foot: Subtasks, Task note,
 *   Mentioned in; an event's Note and Tasks.
 *
 * Compare with Screens/Sheets, which shows the sheets today. See pages.md, "Sheets".
 */
import { useRef, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { TaskId } from '@common/ids';
import { TaskPriority, TaskStatus } from '@common/types';
import {
  ArrowRight,
  Calendar,
  ChevronLeft,
  Expand,
  Meeting,
  More,
  OpenIn,
  Delete,
  Place,
  Repeat,
  Response,
  Restore,
  Scheduled,
  Time,
  Trash,
  Tasks as TaskGlyph,
  Notes as NoteGlyph,
  CalendarDate,
  Add as AddIcon,
  Copy,
  CopyAsMarkdown,
  Favorite,
  Close as CloseIcon,
} from '../../ui/icons';
import { Button } from '../../ui/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../ui/DropdownMenu';
import { ColourBar } from '../../ui/ColourBar';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import { ProgressRing } from '../../ui/ProgressRing';
import { SwatchDot } from '../../ui/SwatchDot';
import {
  Sheet,
  SheetBody,
  SheetCard,
  SheetClose,
  SheetContent,
  SheetDivider,
  SheetItemHead,
  SheetItemTitle,
  SheetTitle,
} from '../../ui/Sheet';
import { TooltipProvider } from '../../ui/Tooltip';
import { Inert } from '../../layout/Inert';
import { AddSlot } from '../../detail/AddSlot';
import { CarriedTasksLine } from '../../detail/CarriedTasksLine';
import { DetailSection } from '../../detail/DetailSection';
import { MentionsPill, MentionsSection } from '../../detail/MentionsSection';
import {
  PropertyAddMenu,
  PropertyField,
  PropertyList,
  PropertyValue,
  TASK_ADD_ITEMS,
  type PropertyRowAddItem,
} from '../../detail/PropertyRow';
import { TaskComposerTrigger } from '../../detail/TaskComposer';
import { TaskNoteRow } from '../../detail/TaskNoteRow';
import { EntityPill } from '../../entities/EntityPill';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { SourcePill } from '../../entities/SourcePill';
import { StatusIcon } from '../../entities/StatusIcon';
import { Board, BoardColumn } from '../../board/BoardColumn';
import { CalendarView, calendarEventInput } from '../../calendar/CalendarView';
import { DemoHeader } from '../../lists/ListToolbar/fixtures';
import { TaskList } from '../../lists/TaskList';
import { SAMPLE_MENTIONS } from '../../lists/MentionRow/fixtures';
import { sampleTask } from '../../lists/TaskRow/fixtures';
import { storyDay } from '../../lib/story-dates';
import { PageContent } from '../../shell/Page';
import { useWorkspaceShell } from '../../shell/WorkspaceShell';
import { ScreenFrame } from '../Shell/AppFrame';
import { CalendarScreen } from '../Calendar/CalendarScreen';
import { WEEK_EVENTS } from '../Calendar/data';
import { BOARD } from '../Tasks/data';
import { PKCE_SUBTASKS } from '../TaskDetail/data';
import styles from './QuietSheets.module.css';

const meta = {
  title: 'Proposals/Quiet/Sheets',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/* ---------- the frame every kind shares ---------- */

/**
 * `SheetHeader` with the item's actions (Part B adds `actions` to it): the kind's glyph and name,
 * then the actions, then ×.
 */
function Header({
  glyph,
  name,
  actions,
}: {
  glyph?: typeof TaskGlyph;
  name: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className={styles.header}>
      <div className={styles.headerName}>
        {glyph && <Icon icon={glyph} size={14} />}
        <SheetTitle>{name}</SheetTitle>
      </div>
      {actions}
      <SheetClose render={<IconButton tone="muted" icon={CloseIcon} label="Close" />} />
    </div>
  );
}

/**
 * "…": the item's page menu, with Add to favorites first (decided: the star is here, not in the
 * header). `open` draws it open, for a picture.
 */
function MoreMenu({ open, children }: { open?: boolean; children: ReactNode }) {
  return (
    <DropdownMenu defaultOpen={open} modal={false}>
      <DropdownMenuTrigger render={<IconButton tone="muted" icon={More} label="More actions" />} />
      <DropdownMenuContent align="end">
        <DropdownMenuItem icon={Favorite}>Add to favorites</DropdownMenuItem>
        <DropdownMenuSeparator />
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A task's "…": the task page's menu (`TaskDetailMenu`), with Add to favorites first. */
function TaskMenuItems() {
  return (
    <>
      <DropdownMenuItem icon={Scheduled}>Schedule time…</DropdownMenuItem>
      <DropdownMenuItem icon={Copy} shortcut="⌘D">
        Duplicate
      </DropdownMenuItem>
      <DropdownMenuItem icon={CopyAsMarkdown}>Copy as Markdown</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem icon={Delete} shortcut="⌘⌫" variant="destructive">
        Move to trash
      </DropdownMenuItem>
    </>
  );
}

/** ⤢ and "…": a sheet's header, for an item that has a page */
function PageActions({ menuOpen }: { menuOpen?: boolean }) {
  return (
    <>
      <IconButton tone="muted" icon={Expand} label="Open in full" />
      <MoreMenu open={menuOpen}>
        <TaskMenuItems />
      </MoreMenu>
    </>
  );
}

/** A trashed item's actions, as its page's title bar has them: Delete forever, then Restore. */
function TrashedActions() {
  return (
    <>
      <Button size="sm" variant="destructive-ghost" icon={Delete} className={styles.deleteForever}>
        Delete forever
      </Button>
      <Button size="sm" icon={Restore}>
        Restore
      </Button>
      <IconButton tone="muted" icon={Expand} label="Open in full" />
    </>
  );
}

/** The sheet alone, docked at the right of a window-tall strip of the page's canvas. */
function SheetAlone({ children }: { children: ReactNode }) {
  const column = useRef<HTMLDivElement>(null);
  return (
    <TooltipProvider>
      <div className={styles.frame}>
        {/* the column it docks in, as the shell's holds a sheet in the app */}
        <div ref={column} className={styles.column} />
        <Sheet open>
          <SheetContent container={column}>{children}</SheetContent>
        </Sheet>
      </div>
    </TooltipProvider>
  );
}

/** In a page (`ScreenFrame`): docked in the shell's column, or floating in a compact window. */
function PageSheet({ children }: { children: ReactNode }) {
  const { size, sheetContainer } = useWorkspaceShell();
  const floating = size === 'compact';
  if (!floating && !sheetContainer) return null;
  return (
    <Sheet open variant={floating ? 'overlay' : 'docked'} modal={false}>
      <SheetContent container={floating ? undefined : sheetContainer}>{children}</SheetContent>
    </Sheet>
  );
}

/** The description, as the editor draws it in the sheet (`text-sm`). */
function Text({ children }: { children: ReactNode }) {
  return <div className={styles.text}>{children}</div>;
}

/* ---------- the task ---------- */

const LOCAL_SUBTASKS = PKCE_SUBTASKS.map((task) => ({ ...task, external: null }));

/** What the rail's "+ Add" offers a local task with these set. */
const TASK_ADD: PropertyRowAddItem[] = TASK_ADD_ITEMS.filter((item) =>
  ['start', 'schedule', 'parent', 'pull-request'].includes(item.key),
);

/**
 * The task's properties as one plain list (decided: no group labels in a sheet): the rail's rows
 * and pills, only what is set, then "+ Add". A synced task's key is a row of its own, with when it
 * last synced.
 */
function TaskProperties({ synced = false }: { synced?: boolean }) {
  return (
    <>
      <PropertyList>
        {synced && (
          <PropertyField label="Linear">
            <SourcePill>ENG-124</SourcePill>
          </PropertyField>
        )}
        <PropertyField label="Status">
          {synced ? (
            <PropertyValue glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
              In Review
            </PropertyValue>
          ) : (
            <EntityPill
              interactive
              glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}
            >
              In progress
            </EntityPill>
          )}
        </PropertyField>
        <PropertyField label="Priority">
          {synced ? (
            <PropertyValue glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
              Urgent
            </PropertyValue>
          ) : (
            <EntityPill interactive glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
              High
            </EntityPill>
          )}
        </PropertyField>
        <PropertyField label="Due">
          {synced ? (
            <PropertyValue glyph={Calendar} tone="today">
              Today
            </PropertyValue>
          ) : (
            <EntityPill interactive glyph={Calendar}>
              Jun 24
            </EntityPill>
          )}
        </PropertyField>
        <PropertyField label="Project">
          <EntityPill
            interactive
            entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }}
          />
        </PropertyField>
        {synced && (
          <PropertyField label="Scheduled">
            <EntityPill interactive glyph={Scheduled}>
              Tue, Jun 23, 2:00 PM
            </EntityPill>
          </PropertyField>
        )}
        <PropertyField label="Event">
          <EntityPill
            interactive
            entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }}
          />
        </PropertyField>
        {synced && (
          <PropertyField label="Synced">
            <PropertyValue>3 min ago</PropertyValue>
          </PropertyField>
        )}
      </PropertyList>
      <div>
        <PropertyAddMenu
          items={
            synced
              ? TASK_ADD_ITEMS.filter((item) => item.key === 'task-note')
              : TASK_ADD.concat(TASK_ADD_ITEMS.filter((item) => item.key === 'task-note'))
          }
        />
      </div>
    </>
  );
}

/** The page's quiet sections: Subtasks (adding from their foot), Task note, Mentioned in. */
function TaskSections({
  synced = false,
  trashed = false,
}: {
  synced?: boolean;
  trashed?: boolean;
}) {
  // a sheet's subtask rows leave out their keys (decided): the task's own is in its properties
  const subtasks = LOCAL_SUBTASKS;
  return (
    <>
      <DetailSection
        spacing="page"
        tone="quiet"
        title="Subtasks"
        glyph={<ProgressRing value={3} total={subtasks.length} size={12} />}
        count={`3/${subtasks.length}`}
      >
        <TaskList
          compact
          tasks={subtasks}
          showParent={false}
          showProject={false}
          showLink={false}
          selectionBar={false}
        />
        {!synced && !trashed && <TaskComposerTrigger>Add subtask</TaskComposerTrigger>}
      </DetailSection>
      {!trashed && (
        <DetailSection spacing="page" tone="quiet" title="Task note">
          <TaskNoteRow title="Implement OAuth2 PKCE flow" updated="2h ago" />
        </DetailSection>
      )}
      <MentionsSection mentions={SAMPLE_MENTIONS} tone="quiet" spacing="page" />
    </>
  );
}

const PKCE_TEXT = (
  <Text>
    <p>
      Replace the implicit-flow handoff with PKCE for every first-party client, on web and mobile.
      S256 challenge, 96-character code verifier, 10-minute auth code lifetime.
    </p>
    <p>Both flows stay behind a flag until the mobile fallback ships.</p>
  </Text>
);

/** A task's sheet: its page in one column. */
function TaskSheetContent({
  synced = false,
  menuOpen = false,
}: {
  synced?: boolean;
  menuOpen?: boolean;
}) {
  return (
    <>
      <Header glyph={TaskGlyph} name="Task" actions={<PageActions menuOpen={menuOpen} />} />
      <SheetBody>
        <SheetItemTitle>Implement OAuth2 PKCE flow</SheetItemTitle>
        <TaskProperties synced={synced} />
        <SheetDivider />
        {PKCE_TEXT}
        <TaskSections synced={synced} />
      </SheetBody>
    </>
  );
}

/** A task in the trash, opened from a link: shown as its page shows it, read-only until restored. */
function TrashedTaskSheetContent() {
  return (
    <>
      <Header glyph={TaskGlyph} name="Task" actions={<TrashedActions />} />
      <SheetBody>
        <SheetItemHead>
          <SheetItemTitle>Rate limit by key, not by IP</SheetItemTitle>
          <div role="status" className={styles.trashed}>
            <Icon icon={Trash} size={14} className={styles.trashedIcon} />
            Trashed 3m ago
          </div>
        </SheetItemHead>
        <Inert when render={<div style={{ display: 'contents' }} />}>
          <PropertyList>
            <PropertyField label="Status">
              <EntityPill
                interactive
                glyph={<StatusIcon status={TaskStatus.NOT_STARTED} size={12} />}
              >
                Not started
              </EntityPill>
            </PropertyField>
            <PropertyField label="Priority">
              <EntityPill
                interactive
                glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}
              >
                High
              </EntityPill>
            </PropertyField>
            <PropertyField label="Due">
              <EntityPill interactive glyph={Calendar} tone="overdue">
                Jun 19
              </EntityPill>
            </PropertyField>
            <PropertyField label="Project">
              <EntityPill
                interactive
                entity={{ type: 'project', title: 'API Gateway v2', color: 'amber' }}
              />
            </PropertyField>
          </PropertyList>
          <SheetDivider />
          <Text>
            <p>
              Per-IP limits punish everyone behind one office NAT. Count requests per API key
              instead, with a burst of 20 and 5 a second after.
            </p>
          </Text>
        </Inert>
      </SheetBody>
    </>
  );
}

/* ---------- the note ---------- */

/** A note's pills, as its page draws them: its project first, its tasks, what mentions it, + Link. */
function NotePills() {
  return (
    <div className={styles.pills}>
      <EntityPill interactive entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }} />
      <EntityPill interactive glyph={<ProgressRing value={1} total={3} size={12} />}>
        1/3
      </EntityPill>
      <MentionsPill mentions={SAMPLE_MENTIONS.slice(0, 4)} />
      <EntityPill interactive glyph={AddIcon}>
        Link
      </EntityPill>
    </div>
  );
}

const NOTE_TEXT = (
  <Text>
    <p>Where the PKCE work stands, and what’s left before the implicit flow goes.</p>
    <h3>Decisions</h3>
    <ul>
      <li>S256 only: no plain challenge, even for the CLI.</li>
      <li>Codes live 10 minutes; refresh tokens rotate on use.</li>
      <li>The mobile fallback opens the system browser.</li>
    </ul>
    <h3>Open questions</h3>
    <ul>
      <li>Do we keep the implicit flow for one release, or two?</li>
    </ul>
  </Text>
);

/** A note's sheet: its page in one column, the pills under the head. */
function NoteSheetContent() {
  return (
    <>
      <Header glyph={NoteGlyph} name="Note" actions={<PageActions />} />
      <SheetBody>
        <SheetItemHead>
          <SheetItemTitle>PKCE rollout</SheetItemTitle>
          <div className={styles.line}>Edited 2h ago</div>
        </SheetItemHead>
        <NotePills />
        <SheetDivider />
        {NOTE_TEXT}
      </SheetBody>
    </>
  );
}

/**
 * An event's note, opened from the event's sheet: "‹ Event" in the header, the meeting in a card
 * under the head (its countdown amber within the hour, Join a default button), then the note.
 */
function EventNoteSheetContent() {
  return (
    <>
      <Header
        name={
          <Button size="sm" variant="ghost" icon={ChevronLeft} style={{ marginLeft: -8 }}>
            Event
          </Button>
        }
        actions={<PageActions />}
      />
      <SheetBody>
        <SheetItemHead>
          <SheetItemTitle>Mitchell / Jesse 1:1 notes</SheetItemTitle>
          <div className={styles.line}>Edited 5m ago</div>
        </SheetItemHead>
        <SheetCard>
          <ColourBar color="green" height={32} />
          <div style={{ display: 'flex', flex: 1, flexDirection: 'column', minWidth: 0 }}>
            <span className={styles.line} style={{ color: 'var(--foreground)', minHeight: 0 }}>
              Mitchell / Jesse 1:1
            </span>
            <span className={styles.line} style={{ minHeight: 0 }}>
              <span className={styles.soon}>In 18m</span>
              10:30 – 11:00 AM
            </span>
          </div>
          <Button size="sm" icon={Meeting}>
            Join
          </Button>
        </SheetCard>
        <div className={styles.pills}>
          <EntityPill interactive glyph={<ProgressRing value={0} total={2} size={12} />}>
            0/2
          </EntityPill>
          <EntityPill interactive glyph={AddIcon}>
            Link
          </EntityPill>
        </div>
        <SheetDivider />
        <Text>
          <h3>Agenda</h3>
          <ul>
            <li>PKCE rollout: the mobile fallback</li>
            <li>Hiring loop for the platform role</li>
          </ul>
        </Text>
      </SheetBody>
    </>
  );
}

/* ---------- the event ---------- */

/** The event's countdown and Join, under its title: amber within the hour. */
function EventLine({ when, soon, join }: { when: string; soon?: boolean; join?: boolean }) {
  return (
    <div className={styles.line}>
      <span className={soon ? styles.soon : undefined}>{when}</span>
      <span className={styles.spacer} />
      {join && (
        <Button size="sm" icon={Meeting}>
          Join
        </Button>
      )}
    </div>
  );
}

/**
 * An event's sheet: a local weekly 1:1 with a Meet link, edited in place. Its properties as the
 * rail draws a task's; its sections the page's quiet ones (its Note and Tasks, the tasks the
 * meeting before left open, Mentioned in). Delete event is in "…".
 */
function EventSheetContent({ menuOpen = false }: { menuOpen?: boolean }) {
  return (
    <>
      <Header
        glyph={CalendarDate}
        name="Event"
        actions={
          <MoreMenu open={menuOpen}>
            <DropdownMenuItem icon={Delete} variant="destructive">
              Delete event
            </DropdownMenuItem>
          </MoreMenu>
        }
      />
      <SheetBody>
        <SheetItemHead>
          <SheetItemTitle barColor="green">Mitchell / Jesse 1:1</SheetItemTitle>
          <EventLine when="In 18m" soon join />
        </SheetItemHead>
        <PropertyList>
          <PropertyField label="Date">
            <EntityPill interactive glyph={CalendarDate}>
              Mon, Jun 22
            </EntityPill>
          </PropertyField>
          <PropertyField label="Time">
            <EntityPill interactive glyph={Time}>
              10:30 AM
            </EntityPill>
            <Icon icon={ArrowRight} size={12} style={{ color: 'var(--muted-foreground)' }} />
            <EntityPill interactive>11:00 AM</EntityPill>
          </PropertyField>
          <PropertyField label="Repeats">
            <EntityPill interactive glyph={Repeat}>
              Every Monday
            </EntityPill>
          </PropertyField>
          <PropertyField label="Calendar">
            <EntityPill interactive glyph={<SwatchDot color="green" />}>
              Work
            </EntityPill>
          </PropertyField>
          <PropertyField label="Meeting">
            <EntityPill interactive glyph={Meeting}>
              meet.google.com/qvx-ptdm-kca
            </EntityPill>
          </PropertyField>
        </PropertyList>
        <div>
          <PropertyAddMenu items={[{ key: 'location', label: 'Location', icon: Place }]} />
        </div>
        <SheetDivider />
        <Text>
          <p>Weekly check-in: what’s blocked, what’s next, and anything on your mind.</p>
        </Text>
        <DetailSection spacing="page" tone="quiet" title="Note">
          <TaskNoteRow title="Mitchell / Jesse 1:1 notes" updated="5m ago" />
        </DetailSection>
        <DetailSection spacing="page" tone="quiet" title="Tasks" count={2}>
          <TaskList
            compact
            tasks={[
              sampleTask({
                id: 'tsk_fallback' as TaskId,
                title: 'Mobile fallback',
                status: TaskStatus.IN_PROGRESS,
                priority: TaskPriority.HIGH,
                dueDate: storyDay(2),
              }),
              sampleTask({
                id: 'tsk_loop' as TaskId,
                title: 'Draft the platform hiring loop',
                dueDate: storyDay(4),
              }),
            ]}
            showParent={false}
            showProject={false}
            showLink={false}
            selectionBar={false}
          />
          <TaskComposerTrigger>Add task</TaskComposerTrigger>
          <CarriedTasksLine
            count={2}
            from={new Date(2026, 5, 15, 10, 30)}
            onOpen={() => undefined}
            onMove={() => undefined}
          />
        </DetailSection>
        <MentionsSection mentions={SAMPLE_MENTIONS.slice(0, 2)} tone="quiet" spacing="page" />
      </SheetBody>
    </>
  );
}

/**
 * A synced (Google) event: read-only, so its values are words, not pills; "Open in Google Calendar"
 * where ⤢ would be. Its Note and Tasks are DevBrain's, so they still invite.
 */
function GoogleEventSheetContent() {
  return (
    <>
      <Header
        glyph={CalendarDate}
        name="Event"
        actions={
          <>
            <IconButton tone="muted" icon={OpenIn} label="Open in Google Calendar" />
            <IconButton tone="muted" icon={More} label="More actions" />
          </>
        }
      />
      <SheetBody>
        <SheetItemHead>
          <SheetItemTitle barColor="indigo">Engineering All-hands</SheetItemTitle>
          <EventLine when="Fri, Jun 26, in 4 days" join />
        </SheetItemHead>
        <PropertyList>
          <PropertyField label="Time">
            <PropertyValue glyph={Time}>11:00 AM – 12:00 PM</PropertyValue>
          </PropertyField>
          <PropertyField label="Repeats">
            <PropertyValue glyph={Repeat}>Every 2 weeks</PropertyValue>
          </PropertyField>
          <PropertyField label="Calendar">
            <PropertyValue glyph={<SwatchDot color="indigo" />}>Engineering</PropertyValue>
          </PropertyField>
          <PropertyField label="Location">
            <PropertyValue glyph={Place}>Atrium, 4th floor</PropertyValue>
          </PropertyField>
          <PropertyField label="Meeting">
            <PropertyValue glyph={Meeting}>meet.google.com/abc-defg-hij</PropertyValue>
          </PropertyField>
          <PropertyField label="Response">
            <PropertyValue glyph={Response}>Going</PropertyValue>
          </PropertyField>
        </PropertyList>
        <SheetDivider />
        <Text>
          <p>Roadmap update, team news and open Q&amp;A.</p>
        </Text>
        <DetailSection spacing="page" tone="quiet" title="Note">
          <AddSlot>Add a note</AddSlot>
        </DetailSection>
        <DetailSection spacing="page" tone="quiet" title="Tasks">
          <TaskComposerTrigger>Add task</TaskComposerTrigger>
        </DetailSection>
      </SheetBody>
    </>
  );
}

/* ---------- the pages they dock beside ---------- */

// the stories' "now": 10:12 on Monday 22 Jun, so the 10:30 1:1 is 18 minutes off
const MEETING_SOON = { now: new Date(2026, 5, 22, 10, 12) };

function BoardPage({ width, height = 900 }: { width?: number; height?: number }) {
  return (
    <ScreenFrame page="Tasks" title="Tasks" width={width} height={height}>
      <DemoHeader view="open" layout="board" />
      <PageContent layout="list" style={{ position: 'relative' }}>
        <div className={styles.board}>
          <Board>
            <BoardColumn status={TaskStatus.NOT_STARTED} tasks={BOARD.notStarted} />
            <BoardColumn
              status={TaskStatus.IN_PROGRESS}
              tasks={BOARD.inProgress}
              // the card whose sheet is open is lifted, as the calendar lifts its item
              cardProps={(_, i) => (i === 0 ? { className: styles.lifted } : {})}
            />
            <BoardColumn status={TaskStatus.COMPLETED} tasks={BOARD.completed} add={false} />
          </Board>
        </div>
      </PageContent>
      <PageSheet>
        <TaskSheetContent />
      </PageSheet>
    </ScreenFrame>
  );
}

function CalendarPage() {
  return (
    <CalendarScreen view="week" sheet={<EventSheetContent />}>
      <CalendarView
        view="week"
        date={MEETING_SOON.now}
        now={MEETING_SOON.now}
        events={WEEK_EVENTS.map(calendarEventInput)}
        startHour={8}
        endHour={24}
        selectedEventId="1on1"
      />
    </CalendarScreen>
  );
}

/* ---------- stories ---------- */

/**
 * A local task: its page in one column. The rail's rows as one list, only what's set and "+ Add";
 * the description; the page's quiet sections, Subtasks adding from their foot.
 */
export const TaskSheet: Story = {
  name: 'Task',
  render: () => (
    <SheetAlone>
      <TaskSheetContent />
    </SheetAlone>
  ),
  globals: { theme: 'dark' },
};

export const TaskSheetLight: Story = {
  ...TaskSheet,
  name: 'Task (light)',
  globals: { theme: 'light' },
};

/** The task's "…" open: the task page's menu, Add to favorites first (the star lives here). */
export const TaskMenu: Story = {
  name: 'Task, its “…” menu',
  render: () => (
    <SheetAlone>
      <TaskSheetContent menuOpen />
    </SheetAlone>
  ),
  globals: { theme: 'dark' },
};

export const TaskMenuLight: Story = {
  ...TaskMenu,
  name: 'Task, its “…” menu (light)',
  globals: { theme: 'light' },
};

/**
 * A synced task: its key first among the properties ("Linear ENG-124", opening the issue) and when
 * it synced last; Linear's values as words, the project and link still pills. Its subtask rows
 * leave out their keys, so their titles keep the room.
 */
export const SyncedTask: Story = {
  name: 'Task, synced from Linear',
  render: () => (
    <SheetAlone>
      <TaskSheetContent synced />
    </SheetAlone>
  ),
  globals: { theme: 'dark' },
};

export const SyncedTaskLight: Story = {
  ...SyncedTask,
  name: 'Task, synced from Linear (light)',
  globals: { theme: 'light' },
};

/**
 * A trashed task (from a link, a mention): as its page shows it, "Trashed 3m ago" under the title,
 * the rest read-only, Delete forever and Restore in the header. A note in the trash is the same.
 */
export const TrashedTask: Story = {
  name: 'Trashed item',
  render: () => (
    <SheetAlone>
      <TrashedTaskSheetContent />
    </SheetAlone>
  ),
  globals: { theme: 'dark' },
};

export const TrashedTaskLight: Story = {
  ...TrashedTask,
  name: 'Trashed item (light)',
  globals: { theme: 'light' },
};

/** A note: its page's head and pills (project first, its tasks, "4 mentions", + Link), then the text. */
export const NoteSheet: Story = {
  name: 'Note',
  render: () => (
    <SheetAlone>
      <NoteSheetContent />
    </SheetAlone>
  ),
  globals: { theme: 'dark' },
};

export const NoteSheetLight: Story = {
  ...NoteSheet,
  name: 'Note (light)',
  globals: { theme: 'light' },
};

/** An event's note, opened from the event: "‹ Event", the meeting in a card, the note's pills. */
export const EventNote: Story = {
  name: 'Note of an event',
  render: () => (
    <SheetAlone>
      <EventNoteSheetContent />
    </SheetAlone>
  ),
  parameters: MEETING_SOON,
  globals: { theme: 'dark' },
};

export const EventNoteLight: Story = {
  ...EventNote,
  name: 'Note of an event (light)',
  globals: { theme: 'light' },
};

/**
 * A recurring local event with a Meet link, 18 minutes off: the countdown in amber and Join (a
 * default button) under the title; its properties as the rail's rows; its Note, its Tasks with what
 * last week's left open, and Mentioned in.
 */
export const EventSheet: Story = {
  name: 'Event, recurring with a meeting link',
  render: () => (
    <SheetAlone>
      <EventSheetContent />
    </SheetAlone>
  ),
  parameters: MEETING_SOON,
  globals: { theme: 'dark' },
};

export const EventSheetLight: Story = {
  ...EventSheet,
  name: 'Event, recurring with a meeting link (light)',
  globals: { theme: 'light' },
};

/** The event's "…" open: Add to favorites, then Delete event, which leaves the footer. */
export const EventMenu: Story = {
  name: 'Event, its “…” menu',
  render: () => (
    <SheetAlone>
      <EventSheetContent menuOpen />
    </SheetAlone>
  ),
  parameters: { now: new Date(2026, 5, 22, 10, 12) },
  globals: { theme: 'light' },
};

/** A Google Calendar event: read-only words, and Open in Google Calendar where ⤢ would be. */
export const GoogleEvent: Story = {
  name: 'Event, from Google Calendar',
  render: () => (
    <SheetAlone>
      <GoogleEventSheetContent />
    </SheetAlone>
  ),
  globals: { theme: 'dark' },
};

export const GoogleEventLight: Story = {
  ...GoogleEvent,
  name: 'Event, from Google Calendar (light)',
  globals: { theme: 'light' },
};

/**
 * Docked beside the Tasks board: the columns keep their width and the board scrolls; the card
 * whose sheet is open is lifted, as the calendar lifts its item.
 */
export const BesideBoard: Story = {
  name: 'Beside the Tasks board',
  render: () => <BoardPage />,
  globals: { theme: 'dark' },
};

export const BesideBoardLight: Story = {
  ...BesideBoard,
  name: 'Beside the Tasks board (light)',
  globals: { theme: 'light' },
};

/** A medium window (1,180px): the sidebar rests hidden, the sheet still docks. */
export const BesideBoardMedium: Story = {
  name: 'Beside the Tasks board, a medium window',
  render: () => <BoardPage width={1180} height={800} />,
  globals: { theme: 'dark' },
};

/** A compact window (960px): the sheet floats over the page, as today. */
export const BesideBoardCompact: Story = {
  name: 'Beside the Tasks board, a compact window',
  render: () => <BoardPage width={960} height={680} />,
  globals: { theme: 'light' },
};

/**
 * Docked beside the week, from an event's card (Open, ↵ or a double-click): the week narrows, its
 * seven days kept; the event stays lifted.
 */
export const BesideCalendar: Story = {
  name: 'Beside the calendar',
  render: () => <CalendarPage />,
  parameters: MEETING_SOON,
  globals: { theme: 'dark' },
};

export const BesideCalendarLight: Story = {
  ...BesideCalendar,
  name: 'Beside the calendar (light)',
  globals: { theme: 'light' },
};
