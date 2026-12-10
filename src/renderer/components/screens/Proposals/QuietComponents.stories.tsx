/**
 * A proposal, not the design system: the "Quiet" direction's building blocks on one sheet, in
 * each theme. They come out of the Tasks page (Proposals/Quiet/Tasks), which uses them:
 * everything a click acts on is the control surface, corners nest, overlays are the one glass, dark
 * mirrors light. See docs/design-system/proposals/quiet/building-blocks.md.
 */
import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  CalendarDays,
  Ellipsis,
  ListFilter,
  PanelLeft,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
} from 'lucide-react';
import base from './QuietBase.module.css';
import styles from './QuietComponents.module.css';
import {
  AllDone,
  DateRangePicker,
  EmptyGroupRow,
  LoadFailed,
  NoMatches,
  NoTasks,
  PaletteNoResults,
  ConfirmDialog,
  CreateTaskDialog,
  EventHoverCard,
  QCheckbox,
  QRadio,
  QSetting,
  QSwitch,
  QToast,
  TaskHoverCard,
  DuePicker,
  NewMenu,
  ProjectPicker,
  QButton,
  QField,
  QSegmented,
  QTooltip,
  StatusSubmenu,
  TaskMenu,
} from './QuietComponents';

const meta = {
  title: 'Proposals/Quiet/Building blocks',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>{title}</h2>
      {note && <p className={styles.sectionNote}>{note}</p>}
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.specRow}>
      <span className={styles.specLabel}>{label}</span>
      {children}
    </div>
  );
}

function Specimen({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <div className={styles.specimen}>
      {children}
      <span className={styles.specCaption}>{caption}</span>
    </div>
  );
}

const STATES = ['', 'hover', 'pressed', 'focus', 'disabled'] as const;

function Sheet() {
  return (
    <div className={base.quiet}>
      <div className={styles.sheet}>
        <Section
          title="Buttons"
          note="Capsules: a capsule acts, a rectangle holds text. Default is the control surface, as pills and filter chips are; primary is the text colour filled, one per view (the accent stays for what is current or chosen); ghost has no surface until pointed at; destructive is red text, tinted red on hover, never solid."
        >
          <Row label="Variants">
            <QButton variant="primary" icon={Plus} keys="C">
              New task
            </QButton>
            <QButton icon={ListFilter}>Filter</QButton>
            <QButton variant="ghost">Clear</QButton>
            <QButton variant="danger" icon={Trash2}>
              Move to trash
            </QButton>
            <QButton icon={Star} label="Favorite" />
            <QButton variant="ghost" icon={Ellipsis} label="More" />
          </Row>
          <Row label="Sizes">
            <QButton size="sm" icon={Plus}>
              Small, 24
            </QButton>
            <QButton icon={Plus}>Default, 28</QButton>
            <QButton size="lg" icon={Plus}>
              Large, 32
            </QButton>
            <QButton size="sm" variant="primary">
              Join
            </QButton>
            <QButton size="lg" variant="primary" keys="⌘↵">
              Create task
            </QButton>
          </Row>
          {(['default', 'primary', 'ghost', 'danger'] as const).map((variant) => (
            <Row key={variant} label={variant === 'default' ? 'States' : ''}>
              {STATES.map((state) => (
                <QButton key={state} variant={variant} state={state || undefined}>
                  {state ? state[0].toUpperCase() + state.slice(1) : 'Rest'}
                </QButton>
              ))}
            </Row>
          ))}
          <Row label="Segmented">
            <QSegmented options={['12 hour', '24 hour']} value="12 hour" />
            <QSegmented options={['List', 'Board']} value="List" />
          </Row>
        </Section>

        <Section
          title="Fields"
          note="Rectangles with 8px corners: the control's fill and hairline, the accent's edge and a soft ring on focus, red for a value that won't do."
        >
          <Row label="States">
            <QField placeholder="Project name" />
            <QField value="Auth Overhaul" />
            <QField value="Auth Overhaul" state="focus" />
            <QField value="Auth Overhaul" state="invalid" />
          </Row>
          <Row label="Search">
            <QField icon={Search} placeholder="Search notes" width={280} />
          </Row>
        </Section>

        <Section
          title="Menus"
          note="The overlay: a step above the panel, the one glass. 12px corners and 4px padding, so items are 8px; 28px items with a 16px icon in the secondary grey, highlighted with a fill. A shortcut, a submenu's chevron or a check at the end; red only for what deletes."
        >
          <div className={styles.specimens}>
            <Specimen caption="New (the title bar's +)">
              <NewMenu />
            </Specimen>
            <Specimen caption="A task's menu, with Status open">
              <div className={styles.withSubmenu}>
                <TaskMenu />
                <StatusSubmenu />
              </div>
            </Specimen>
            <Specimen caption="Move to trash pointed at">
              <TaskMenu highlight="Move to trash" />
            </Specimen>
          </div>
        </Section>

        <Section
          title="Popovers and tooltips"
          note="Popovers are the same overlay. A picker opens with its search as the first row; the current choice is checked; creating comes last. A tooltip is the overlay at its smallest, with the action's keys."
        >
          <div className={styles.specimens}>
            <Specimen caption="Project picker">
              <ProjectPicker />
            </Specimen>
            <Specimen caption="Due date">
              <DuePicker />
            </Specimen>
            <Specimen caption="Tooltips">
              <QTooltip keys="C">New task</QTooltip>
              <QTooltip keys="⌘\">Hide sidebar</QTooltip>
              <QTooltip keys="F">Filter</QTooltip>
              <div className={styles.specRow} style={{ marginTop: 16 }}>
                <QButton icon={PanelLeft} label="Hide sidebar" state="hover" />
                <QButton icon={SlidersHorizontal}>Display</QButton>
                <QButton variant="ghost" icon={CalendarDays} label="Calendar" />
              </div>
            </Specimen>
          </div>
        </Section>
      </div>
    </div>
  );
}

/** Every building block in the dark theme. */
export const Dark: Story = {
  render: () => <Sheet />,
  globals: { theme: 'dark' },
};

/** Every building block in the light theme, which dark mirrors. */
export const Light: Story = {
  render: () => <Sheet />,
  globals: { theme: 'light' },
};

/** The second sheet: selection controls, dialogs, hover cards and toasts. */
function SheetTwo() {
  return (
    <div className={base.quiet}>
      <div className={styles.sheet}>
        <Section
          title="Checkboxes, radios and switches"
          note="They hold a state, so they aren't the control surface. Subdued: a soft edge at rest that comes up to neutral-500 on hover and focus; checked is the primary's ink, as a selected row's tint already says so in colour. A switch that's on takes the accent."
        >
          <Row label="Checkbox">
            <QCheckbox />
            <QCheckbox state="hover" />
            <QCheckbox checked />
            <QCheckbox checked="mixed" />
            <QCheckbox checked state="focus" />
            <QCheckbox state="disabled" />
            <QCheckbox checked label="Show completed tasks" />
          </Row>
          <Row label="Radio">
            <QRadio checked label="12 hour" />
            <QRadio label="24 hour" />
          </Row>
          <Row label="Switch">
            <QSwitch />
            <QSwitch on />
            <QSwitch on state="focus" />
            <QSwitch state="disabled" />
          </Row>
          <Row label="In Settings">
            <div>
              <QSetting
                label="Show tasks on the calendar"
                hint="Tasks with a due date appear on their day."
                on
              />
              <QSetting label="Hide weekends" hint="The week view shows Monday to Friday." />
            </div>
          </Row>
        </Section>

        <Section
          title="Dialogs"
          note="Too large to be glass: opaque, a step above the panel, 16px corners, a ring and a deep shadow over a backdrop. The title and what it means, the body, then the actions at the end of the last row, with no band behind them. Only what can't be undone is confirmed (a reversible action gets Undo in a toast); its action is tinted red, never solid."
        >
          <div className={styles.specimens}>
            <Specimen caption="Confirm (Delete forever, from Trash)">
              <ConfirmDialog />
            </Specimen>
            <Specimen caption="Create (New task)">
              <CreateTaskDialog />
            </Specimen>
          </div>
        </Section>

        <Section
          title="Hover cards"
          note="A popover with no search, shown after a pointer rests on a pill: what the item is, where it sits and what's in it, then one action. Its pills are the same control surface."
        >
          <div className={styles.specimens}>
            <Specimen caption="A task (a parent or linked task's pill)">
              <TaskHoverCard />
            </Specimen>
            <Specimen caption="An event">
              <EventHoverCard />
            </Specimen>
          </div>
        </Section>

        <Section
          title="Toasts"
          note="The overlay as a capsule, like the selection bar, at the window's bottom right; they stack upwards. An icon in its state's colour, what happened, one action with its keys, and a close."
        >
          <div className={styles.toasts} style={{ alignItems: 'flex-start' }}>
            <QToast action="Undo" keys="⌘Z">
              3 tasks moved to Trash
            </QToast>
            <QToast kind="failed" action="Retry">
              Linear sync failed
            </QToast>
            <QToast kind="working">Syncing Linear…</QToast>
          </div>
        </Section>
      </div>
    </div>
  );
}

/** Selection controls, dialogs, hover cards and toasts in the dark theme. */
export const DarkMore: Story = {
  name: 'Dark: selection, dialogs, cards, toasts',
  render: () => <SheetTwo />,
  globals: { theme: 'dark' },
};

/** The same in the light theme. */
export const LightMore: Story = {
  name: 'Light: selection, dialogs, cards, toasts',
  render: () => <SheetTwo />,
  globals: { theme: 'light' },
};

/** The third sheet: the date range picker and empty states. */
function SheetThree() {
  return (
    <div className={base.quiet}>
      <div className={styles.sheet}>
        <Section
          title="Date range picker"
          note="The overlay with quick ranges at its start, then the two dates as fields (type one, or pick), two months and the foot: how long it is, Cancel and Apply. The ends are the primary's ink, the days between on a quiet band; today stays in the accent."
        >
          <DateRangePicker />
        </Section>
        <Section
          title="Empty states"
          note="Centred where the content would be: the design system's illustration when there's nothing to show (one object in outline, the secondary grey, no colour), or the icon's tile for a read that failed; then the title, one line on how it gets here or what to try, one action. An empty group is one quiet line in place of its rows."
        >
          <div className={styles.specimens}>
            <Specimen caption="Nothing yet">
              <NoTasks />
            </Specimen>
            <Specimen caption="Nothing matches">
              <NoMatches />
            </Specimen>
            <Specimen caption="Nothing left">
              <AllDone />
            </Specimen>
            <Specimen caption="A read that failed">
              <LoadFailed />
            </Specimen>
          </div>
          <div className={styles.specimens}>
            <Specimen caption="An empty group">
              <div style={{ width: 560 }}>
                <EmptyGroupRow>No tasks in ML Platform</EmptyGroupRow>
              </div>
            </Specimen>
            <Specimen caption="⌘K, nothing found">
              <PaletteNoResults />
            </Specimen>
          </div>
        </Section>
      </div>
    </div>
  );
}

/** The date range picker and empty states in the dark theme. */
export const DarkRangeEmpty: Story = {
  name: 'Dark: date range, empty states',
  render: () => <SheetThree />,
  globals: { theme: 'dark' },
};

/** The same in the light theme. */
export const LightRangeEmpty: Story = {
  name: 'Light: date range, empty states',
  render: () => <SheetThree />,
  globals: { theme: 'light' },
};
