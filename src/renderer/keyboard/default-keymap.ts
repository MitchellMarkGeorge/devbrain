import type { Command, CommandContext } from './commands';
import type { Keymap } from './keymap';

/** The pages `G` goes to. */
export type GoToPage =
  | 'home'
  | 'focus'
  | 'tasks'
  | 'projects'
  | 'notes'
  | 'calendar'
  | 'integrations'
  | 'settings'
  | 'trash';

/**
 * What the app-wide commands do, injected by whoever mounts them (the `/app` layout): the router
 * and the dialogs live outside the keyboard layer. An action left out registers no command, so its
 * keys go through to the page and the shortcuts dialog leaves them out (search and new task, until
 * their milestones).
 */
export interface AppCommandActions {
  openSearch?: () => void;
  newTask?: () => void;
  newNote?: () => void;
  newProject?: () => void;
  goTo?: (page: GoToPage) => void;
  /** the window's history, a step back or forward: a sheet shown or closed is a step too */
  goBack?: () => void;
  goForward?: () => void;
  /** gets the scopes active where it was run, for the dialog to put that page's keys first */
  openShortcuts?: (ctx: CommandContext) => void;
  toggleSidebar?: () => void;
}

const PAGES: { page: GoToPage; title: string }[] = [
  { page: 'home', title: 'Home' },
  { page: 'focus', title: 'Focus' },
  { page: 'tasks', title: 'Tasks' },
  { page: 'projects', title: 'Projects' },
  { page: 'notes', title: 'Notes' },
  { page: 'calendar', title: 'Calendar' },
  { page: 'integrations', title: 'Integrations' },
  { page: 'settings', title: 'Settings' },
  { page: 'trash', title: 'Trash' },
];

function command(
  id: string,
  title: string,
  run: ((ctx: CommandContext) => void) | undefined,
): Command[] {
  return run ? [{ id, title, scope: 'global', run: (ctx) => run(ctx) }] : [];
}

/**
 * Going to a page leaves whatever had focus: a sidebar link clicked earlier would otherwise keep
 * it on the new page, and as a key was just pressed, the browser would draw its focus ring there.
 */
function leaveFocus() {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && focused !== document.body) focused.blur();
}

/**
 * The app-wide commands, registered once by the `/app` layout with
 * `useCommands(createAppCommands(actions))`.
 */
export function createAppCommands(actions: AppCommandActions): Command[] {
  const { goTo } = actions;
  return [
    ...command('search.open', 'Search', actions.openSearch),
    ...command('task.new', 'New task', actions.newTask),
    ...command('note.new', 'New note', actions.newNote),
    ...command('project.new', 'New project', actions.newProject),
    ...PAGES.flatMap(({ page, title }) =>
      command(
        `nav.${page}`,
        `Go to ${title}`,
        goTo &&
          (() => {
            leaveFocus();
            goTo(page);
          }),
      ),
    ),
    ...command('history.back', 'Back', actions.goBack),
    ...command('history.forward', 'Forward', actions.goForward),
    ...command('help.shortcuts', 'Keyboard shortcuts', actions.openShortcuts),
    ...command('sidebar.toggle', 'Toggle sidebar', actions.toggleSidebar),
  ];
}

const EVERYWHERE = 'Everywhere';
const LISTS = 'Lists';
const CALENDAR = 'Calendar';
const BOARD = 'Board';
const DIALOGS = 'Dialogs and search';

// the list keys (list-commands.ts), in the `list` scope; labelled, so the shortcuts dialog lists
// them all from any page, not only while a list is mounted
const listEntries: Keymap['entries'] = [
  // ↓ ↑ and j k (Linear's and Gmail's) move, and keep moving while held
  ...(
    [
      ['arrowdown', 'list.down'],
      ['arrowup', 'list.up'],
      ['j', 'list.down'],
      ['k', 'list.up'],
    ] as const
  ).map(([keys, command]) => ({
    scope: 'list' as const,
    keys,
    command,
    group: LISTS,
    label: 'Down / up',
    repeat: true,
  })),
  { scope: 'list', keys: 'home', command: 'list.first', group: LISTS, label: 'First / last' },
  { scope: 'list', keys: 'end', command: 'list.last', group: LISTS, label: 'First / last' },
  // ↵, and o as in Gmail
  { scope: 'list', keys: 'enter', command: 'row.open', group: LISTS, label: 'Open' },
  { scope: 'list', keys: 'o', command: 'row.open', group: LISTS, label: 'Open' },
  {
    scope: 'list',
    keys: 'arrowright',
    command: 'row.expand',
    group: LISTS,
    label: 'Show / hide subtasks',
  },
  {
    scope: 'list',
    keys: 'arrowleft',
    command: 'row.collapse',
    group: LISTS,
    label: 'Show / hide subtasks',
  },
  { scope: 'list', keys: 'x', command: 'list.toggleSelect', group: LISTS, label: 'Select' },
  // Shift+↓ ↑ and Shift+j k select as they move, as in Linear; held, they keep going
  ...(
    [
      ['shift+arrowdown', 'list.extendDown'],
      ['shift+arrowup', 'list.extendUp'],
      ['shift+j', 'list.extendDown'],
      ['shift+k', 'list.extendUp'],
    ] as const
  ).map(([keys, command]) => ({
    scope: 'list' as const,
    keys,
    command,
    group: LISTS,
    label: 'Select down / up',
    repeat: true,
  })),
  { scope: 'list', keys: 'mod+a', command: 'list.selectAll', group: LISTS, label: 'Select all' },
  {
    scope: 'list',
    keys: 'escape',
    command: 'list.clearSelection',
    group: LISTS,
    label: 'Clear selection',
  },
  { scope: 'list', keys: 's', command: 'row.openStatusMenu', group: LISTS, label: 'Change status' },
  {
    scope: 'list',
    keys: 'p',
    command: 'row.openPriorityMenu',
    group: LISTS,
    label: 'Change priority',
  },
  { scope: 'list', keys: 'd', command: 'row.openDueMenu', group: LISTS, label: 'Change due date' },
  {
    scope: 'list',
    keys: 'm',
    command: 'row.openProjectMenu',
    group: LISTS,
    label: 'Change project',
  },
  ...[1, 2, 3].map((status) => ({
    scope: 'list' as const,
    keys: String(status),
    command: 'row.setStatus',
    args: { status },
    group: LISTS,
    label: 'Not started / in progress / completed',
  })),
  { scope: 'list', keys: 'f', command: 'row.favorite', group: LISTS, label: 'Favorite' },
  {
    scope: 'list',
    keys: 'mod+backspace',
    command: 'row.trash',
    group: LISTS,
    label: 'Move to trash',
  },
];

// the board's keys (board-commands.ts), in its ambient `board` scope: its own moves, and the keys
// on a card that a list's rows have. Labelled, so the shortcuts dialog lists them from any page
const boardEntries: Keymap['entries'] = [
  {
    scope: 'board',
    keys: 'arrowdown',
    command: 'board.down',
    group: BOARD,
    label: 'Next / previous card',
    repeat: true,
  },
  {
    scope: 'board',
    keys: 'arrowup',
    command: 'board.up',
    group: BOARD,
    label: 'Next / previous card',
    repeat: true,
  },
  {
    scope: 'board',
    keys: 'arrowright',
    command: 'board.right',
    group: BOARD,
    label: 'Next / previous column',
    repeat: true,
  },
  {
    scope: 'board',
    keys: 'arrowleft',
    command: 'board.left',
    group: BOARD,
    label: 'Next / previous column',
    repeat: true,
  },
  {
    scope: 'board',
    keys: 'home',
    command: 'board.first',
    group: BOARD,
    label: 'First / last card in the column',
  },
  {
    scope: 'board',
    keys: 'end',
    command: 'board.last',
    group: BOARD,
    label: 'First / last card in the column',
  },
  {
    scope: 'board',
    keys: 'j',
    command: 'board.down',
    group: BOARD,
    label: 'Next / previous card',
    repeat: true,
  },
  {
    scope: 'board',
    keys: 'k',
    command: 'board.up',
    group: BOARD,
    label: 'Next / previous card',
    repeat: true,
  },
  { scope: 'board', keys: 'enter', command: 'row.open', group: BOARD, label: 'Open' },
  { scope: 'board', keys: 'o', command: 'row.open', group: BOARD, label: 'Open' },
  ...[1, 2, 3].map((status) => ({
    scope: 'board' as const,
    keys: String(status),
    command: 'row.setStatus',
    args: { status },
    group: BOARD,
    label: 'Not started / in progress / completed',
  })),
  { scope: 'board', keys: 'x', command: 'board.toggleSelect', group: BOARD, label: 'Select' },
  // as the list's: Shift+↓ ↑ and Shift+j k select as they move down the column; held, they go on
  ...(
    [
      ['shift+arrowdown', 'board.extendDown'],
      ['shift+arrowup', 'board.extendUp'],
      ['shift+j', 'board.extendDown'],
      ['shift+k', 'board.extendUp'],
    ] as const
  ).map(([keys, command]) => ({
    scope: 'board' as const,
    keys,
    command,
    group: BOARD,
    label: 'Select down / up',
    repeat: true,
  })),
  { scope: 'board', keys: 'mod+a', command: 'board.selectAll', group: BOARD, label: 'Select all' },
  {
    scope: 'board',
    keys: 'escape',
    command: 'board.clearSelection',
    group: BOARD,
    label: 'Clear selection',
  },
  {
    scope: 'board',
    keys: 's',
    command: 'row.openStatusMenu',
    group: BOARD,
    label: 'Change status',
  },
  {
    scope: 'board',
    keys: 'p',
    command: 'row.openPriorityMenu',
    group: BOARD,
    label: 'Change priority',
  },
  { scope: 'board', keys: 'd', command: 'row.openDueMenu', group: BOARD, label: 'Change due date' },
  {
    scope: 'board',
    keys: 'm',
    command: 'row.openProjectMenu',
    group: BOARD,
    label: 'Change project',
  },
  { scope: 'board', keys: 'f', command: 'row.favorite', group: BOARD, label: 'Favorite' },
  {
    scope: 'board',
    keys: 'mod+backspace',
    command: 'row.trash',
    group: BOARD,
    label: 'Move to trash',
  },
];

// the calendar's keys (calendar-commands.ts), in its ambient `calendar` scope; labelled, so the
// shortcuts dialog lists them from any page. J and K as in other calendars; N would be New note's
// and C New task's, so New event is E
const calendarEntries: Keymap['entries'] = [
  { scope: 'calendar', keys: 't', command: 'calendar.today', group: CALENDAR, label: 'Today' },
  {
    scope: 'calendar',
    keys: 'arrowleft',
    command: 'calendar.previous',
    group: CALENDAR,
    label: 'Previous / next',
  },
  {
    scope: 'calendar',
    keys: 'arrowright',
    command: 'calendar.next',
    group: CALENDAR,
    label: 'Previous / next',
  },
  {
    scope: 'calendar',
    keys: 'k',
    command: 'calendar.previous',
    group: CALENDAR,
    label: 'Previous / next',
  },
  {
    scope: 'calendar',
    keys: 'j',
    command: 'calendar.next',
    group: CALENDAR,
    label: 'Previous / next',
  },
  {
    scope: 'calendar',
    keys: 'd',
    command: 'calendar.view.day',
    group: CALENDAR,
    label: 'Day / week / month',
  },
  {
    scope: 'calendar',
    keys: 'w',
    command: 'calendar.view.week',
    group: CALENDAR,
    label: 'Day / week / month',
  },
  {
    scope: 'calendar',
    keys: 'm',
    command: 'calendar.view.month',
    group: CALENDAR,
    label: 'Day / week / month',
  },
  {
    scope: 'calendar',
    keys: 'e',
    command: 'calendar.newEvent',
    group: CALENDAR,
    label: 'New event',
  },
];

/**
 * Keys components handle themselves, for the shortcuts dialog: FullCalendar opens a focused
 * event's card on ↵ (and the card its sheet), dnd-kit moves a picked-up card on the board
 * (`useBoardSensors`), and the New dialogs, search and the title fields of pages and sheets read
 * their own keydowns.
 */
const listedKeys: Keymap['listed'] = [
  { group: CALENDAR, label: 'Open the focused event’s card, then its sheet', keys: ['enter'] },
  { group: BOARD, label: 'Pick up a card, or drop it', keys: ['space'] },
  {
    group: BOARD,
    label: 'Move a picked-up card to another column',
    keys: ['arrowleft', 'arrowright'],
  },
  { group: BOARD, label: 'Put the card back', keys: ['escape'] },
  { group: DIALOGS, label: 'Create', keys: ['mod+enter'] },
  { group: DIALOGS, label: 'Save / undo a title you’re editing', keys: ['enter', 'escape'] },
  { group: DIALOGS, label: 'Next / previous type in search', keys: ['tab', 'shift+tab'] },
];

/** The keymap DevBrain ships with: one implicit mode, no counts. */
export const defaultKeymap: Keymap = {
  id: 'default',
  title: 'Default',
  groups: [EVERYWHERE, LISTS, CALENDAR, BOARD, DIALOGS, 'Editor'],
  entries: [
    {
      scope: 'global',
      keys: 'mod+k',
      command: 'search.open',
      allowInTyping: true,
      group: EVERYWHERE,
    },
    // and / as in Gmail and most web apps, outside text fields
    { scope: 'global', keys: '/', command: 'search.open', group: EVERYWHERE },
    { scope: 'global', keys: 'c', command: 'task.new', group: EVERYWHERE },
    { scope: 'global', keys: 'n', command: 'note.new', group: EVERYWHERE },
    // P is a row's project; with Shift it is a new one
    { scope: 'global', keys: 'shift+p', command: 'project.new', group: EVERYWHERE },
    // as a browser's, and wherever focus is: a sheet shown or closed is a step of the history
    {
      scope: 'global',
      keys: 'mod+[',
      command: 'history.back',
      allowInTyping: true,
      allowInEditor: true,
      group: EVERYWHERE,
    },
    {
      scope: 'global',
      keys: 'mod+]',
      command: 'history.forward',
      allowInTyping: true,
      allowInEditor: true,
      group: EVERYWHERE,
    },
    { scope: 'global', keys: 'g h', command: 'nav.home', group: EVERYWHERE },
    { scope: 'global', keys: 'g f', command: 'nav.focus', group: EVERYWHERE },
    { scope: 'global', keys: 'g t', command: 'nav.tasks', group: EVERYWHERE },
    { scope: 'global', keys: 'g p', command: 'nav.projects', group: EVERYWHERE },
    { scope: 'global', keys: 'g n', command: 'nav.notes', group: EVERYWHERE },
    { scope: 'global', keys: 'g c', command: 'nav.calendar', group: EVERYWHERE },
    { scope: 'global', keys: 'g i', command: 'nav.integrations', group: EVERYWHERE },
    { scope: 'global', keys: 'g s', command: 'nav.settings', group: EVERYWHERE },
    // T is Tasks'; X is the mark for deleting
    { scope: 'global', keys: 'g x', command: 'nav.trash', group: EVERYWHERE },
    { scope: 'global', keys: '?', command: 'help.shortcuts', group: EVERYWHERE },
    {
      scope: 'global',
      keys: 'mod+\\',
      command: 'sidebar.toggle',
      allowInTyping: true,
      allowInEditor: true,
      group: EVERYWHERE,
    },
    { scope: 'global', keys: 'mod+z', command: 'app.undo', group: EVERYWHERE },
    // registered by a detail page whose menu has Duplicate (the task page; the note page's too)
    { scope: 'global', keys: 'mod+d', command: 'page.duplicate', group: EVERYWHERE },
    // the same pages' Move to trash; a list's or board's ⌘⌫ (their scopes) trashes their rows
    { scope: 'global', keys: 'mod+backspace', command: 'page.trash', group: EVERYWHERE },
    ...listEntries,
    ...boardEntries,
    ...calendarEntries,
  ],
  listed: listedKeys,
};
