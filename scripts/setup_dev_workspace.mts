/**
 * Seeds a local dev workspace with a moderately/realistically sized dataset —
 * projects, tasks (with subtasks, some with time scheduled on the calendar), notes, and events — all linked together
 * the same way the app itself would link them (and mentioning each other in
 * their text, as `devbrain://` links), so real use cases (project
 * views, calendars, search, archiving, filtering/sorting) can be explored
 * against non-trivial data, and query performance can be meaningfully
 * measured.
 *
 * It goes through the same core code the app uses (the areas' commands, over the
 * workspace's scope) rather than inserting rows directly, so every business rule (completedAt consistency, the
 * note/task "one link" checks, subtask inheritance, etc.) is enforced the
 * same way it would be for real user data.
 *
 * NOTE: createdAt/updatedAt are stamped by the DB at insert time, and the
 * service layer has no way to backdate them — so every row's createdAt will
 * land at "now" (whenever this script ran). The realistic timeline instead
 * comes from the semantic date fields that *are* settable (task/project
 * startDate & dueDate, event startAt/endAt), which are spread across the
 * past and future.
 *
 * Usage:
 *   npm run seed:dev                              # create workspace at DEV_PATH (from .env)
 *   npm run seed:dev -- --reset                    # wipe and recreate it
 *   npm run seed:dev -- --path .dev2 --name Perf    # override .env for this run
 *   npm run seed:dev -- --path=.dev2 --name=Perf    # the same
 *   npm run seed:dev -- --seed 7                    # different dataset shape
 *   npm run seed:large                              # --size=large: ~10,000 tasks (docs/performance.md)
 *   npm run seed:dev -- --linear                   # also connect DEV_LINEAR_API_KEY's Linear account
 *
 * DEV_PATH and DEV_WORKSPACE_NAME are read from the repo's .env file (same
 * variables the app itself uses), falling back to `.dev` / `Dev` if either is
 * unset. --path/--name flags take precedence over both.
 *
 * With --linear, the workspace is also connected to DEV_LINEAR_API_KEY's
 * Linear account through connectWithApiKey (core/integrations). Without it,
 * Linear is never connected, even when the key is set. The script syncs
 * nothing: the app's first sync happens when it opens the workspace. The key is
 * stored with a dev-only cipher (src/main/runtime/dev-cipher.ts), not
 * safeStorage, which only exists inside Electron. The app, run with
 * `npm run dev`, reads it and stores it again under safeStorage the first time
 * it syncs.
 */

import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { config as loadEnvFile } from '@dotenvx/dotenvx';
import { entityUrl, escapeLinkLabel, type EntityLinkType } from '@common/entity-links';
import { toDateString } from '@common/dates';
import { occurrenceBefore } from '@common/occurrences';
import { originalStartsBetween, seriesRule } from '@common/recurrence';
import { originalStartToDate } from '@common/original-starts';
import { closeApp, openApp, type OpenWorkspace, type WorkspaceOptions } from '@main/core';
import { archiveNote, archiveProject, archiveTask } from '@main/core/archive';
import {
  setEventFavorite,
  setNoteFavorite,
  setProjectFavorite,
  setTaskFavorite,
} from '@main/core/favorites';
import { createEvent } from '@main/core/events';
import { connectWithApiKey } from '@main/core/integrations';
import { recordView } from '@main/core/recents';
import { openElectronSettingsStore } from '@main/runtime/settings-store';
import { devCipher } from '@main/runtime/dev-cipher';
import {
  type Event,
  type OriginalStart,
  type Note,
  type Project,
  ProjectStatus,
  Provider,
  type SettablePriority,
  type Task,
  TaskPriority,
  TaskStatus,
} from '@common/types';
import { createTimeBlock } from '@main/core/time-blocks';
import { createWorkspace, openWorkspace } from '@main/core/workspace';
import { createNote, getNote, updateNoteContent } from '@main/core/notes';
import { createSubtask, createTask, getTask, updateTask } from '@main/core/tasks';
import { createProject, getProject } from '@main/core/projects';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const MIGRATIONS_PATH = path.join(REPO_ROOT, 'src/main/db/migrations');
const WORKSPACE_OPTIONS: WorkspaceOptions = {
  migrationsPath: MIGRATIONS_PATH,
  cipher: devCipher,
  fetch,
};

// load the repo's .env (DEV_PATH, DEV_WORKSPACE_NAME, ...) — doesn't override
// anything already set in the environment, same as dotenvx in src/main/index.ts
loadEnvFile({ path: path.join(REPO_ROOT, '.env') });

// ---------------------------------------------------------------------------
// CLI args
// ---------------------------------------------------------------------------

const argv = process.argv.slice(2);
const hasFlag = (name: string) => argv.includes(`--${name}`);
// `--name value` or `--name=value`
const getOpt = (name: string, fallback: string): string => {
  const inline = argv.find((arg) => arg.startsWith(`--${name}=`));
  if (inline !== undefined) return inline.slice(`--${name}=`.length);
  const idx = argv.indexOf(`--${name}`);
  if (idx === -1 || idx === argv.length - 1) return fallback;
  return argv[idx + 1];
};

const RESET = hasFlag('reset') || hasFlag('force');
const ROOT_PATH = path.resolve(REPO_ROOT, getOpt('path', process.env.DEV_PATH ?? '.dev'));
const WORKSPACE_NAME = getOpt('name', process.env.DEV_WORKSPACE_NAME ?? 'Dev');
const SEED = Number(getOpt('seed', '42'));
const CONNECT_LINEAR = hasFlag('linear');
// read here and in tests only; the app always takes a key through the connect flow
const LINEAR_API_KEY = process.env.DEV_LINEAR_API_KEY?.trim() || null;

// ---------------------------------------------------------------------------
// Dataset size — a few hundred rows per table: enough to exercise
// pagination/sorting/filtering and give perf numbers real teeth, without
// making a single seed run take forever.
// ---------------------------------------------------------------------------

// `--size=large` (npm run seed:large) is the workspace docs/performance.md measures: about 10,000
// tasks, 200 projects, 3,000 notes (a few of them long, one very long), 5,000 events with 30
// recurring series, and favorites, recents and a filled Trash.
const SIZE = getOpt('size', 'default');
if (SIZE !== 'default' && SIZE !== 'large' && SIZE !== 'realistic' && SIZE !== 'heavy') {
  console.error(`Unknown --size ${SIZE}: use default, realistic, heavy or large`);
  process.exit(1);
}
const LARGE = SIZE === 'large';

// `--size=realistic` and `--size=heavy` are the two workspaces docs/performance.md judges a change
// by, where `large` is its stress case:
// - realistic: one developer after about a year. About 700 tasks, most of them done, 15 projects,
//   about 250 notes of ordinary length, and a year of calendar: six repeating meetings and a
//   one-off or so a day.
// - heavy: the most a person plausibly has, after three or four years or with a busy synced
//   tracker and calendar. About 2,500 tasks, 45 projects, about 900 notes with a few of tens of
//   kilobytes, twelve repeating meetings and three one-offs a day over two years.
const BY_SIZE = {
  default: {
    tasks: 150,
    events: 110,
    projects: null,
    series: 1,
    eventDays: [-60, 90],
    dueDays: [-45, 60],
    undated: 0,
    notes: 30,
    seriesBack: 0,
  },
  realistic: {
    tasks: 500,
    events: 450,
    projects: null,
    series: 1,
    eventDays: [-300, 60],
    dueDays: [-330, 45],
    undated: 0.15,
    notes: 120,
    seriesBack: 300,
  },
  heavy: {
    tasks: 1800,
    events: 2200,
    projects: 45,
    series: 2,
    eventDays: [-700, 90],
    dueDays: [-900, 60],
    undated: 0.15,
    notes: 500,
    seriesBack: 700,
  },
  large: {
    tasks: 5100,
    events: 4970,
    projects: 200,
    series: 5,
    eventDays: [-180, 180],
    dueDays: [-180, 180],
    undated: 0.15,
    notes: 1200,
    seriesBack: 180,
  },
} as const;
const SCALE = BY_SIZE[SIZE];
// more rows than the default's: sparser links between them, as in the large workspace
const BIG = SIZE !== 'default';

const REGULAR_TASK_COUNT = SCALE.tasks;
const ONE_OFF_EVENT_COUNT = SCALE.events;
const PROJECT_COUNT: number | null = SCALE.projects; // null: one per PROJECT_DEFS entry
const SERIES_VARIANTS = SCALE.series; // copies of each RECURRING_SERIES, for other teams
const SERIES_START_DAYS_BACK = SCALE.seriesBack; // how long ago the repeating meetings began
const EVENT_DAYS = SCALE.eventDays as unknown as [number, number];
const TASK_DUE_DAYS = SCALE.dueDays as unknown as [number, number];
const UNDATED_TASK_RATE = SCALE.undated; // regular tasks with no due date
const PROJECT_NOTES_PER_PROJECT: [number, number] = LARGE ? [1, 3] : [2, 4];
const FREESTANDING_NOTE_COUNT = SCALE.notes;
const MEETING_NOTE_RATE = BIG ? 0.1 : 0.25; // fraction of event instances (one-offs, and the last three weeks' meetings) with a note
const FOLLOWUP_TASK_EVENT_RATE = BIG ? 0.05 : 0.2; // fraction of event instances that spawn tasks
const NOTE_DERIVED_TASK_RATE = 0.25; // fraction of project/freestanding notes that spawn tasks
const TASK_NOTE_RATE = BIG ? 0.15 : 0.2; // fraction of top-level tasks that get a "task note"
const SUBTASK_RATE = BIG ? 0.3 : 0.35; // fraction of top-level tasks that get subtasks
const SCHEDULED_TASK_COUNT = LARGE ? 40 : 14; // open tasks given time on the calendar, this week and next
const PAST_SCHEDULED_TASK_COUNT = LARGE ? 12 : 4; // completed tasks whose time was last week

// ---------------------------------------------------------------------------
// Deterministic RNG — re-running with the same --seed reproduces the same
// dataset shape, which is handy when comparing perf numbers run-over-run.
// ---------------------------------------------------------------------------

function mulberry32(seed: number) {
  let a = seed;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = mulberry32(SEED);

function randomInt(min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function chance(probability: number): boolean {
  return rng() < probability;
}

function pick<T>(items: readonly T[]): T {
  return items[randomInt(0, items.length - 1)];
}

function pickMany<T>(items: readonly T[], count: number): T[] {
  const pool = [...items];
  const result: T[] = [];
  const n = Math.min(count, pool.length);
  for (let i = 0; i < n; i++) {
    const idx = randomInt(0, pool.length - 1);
    result.push(pool.splice(idx, 1)[0]);
  }
  return result;
}

function shuffle<T>(items: readonly T[]): T[] {
  return pickMany(items, items.length);
}

function weightedPick<T>(pairs: Array<[T, number]>): T {
  const total = pairs.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = rng() * total;
  for (const [value, weight] of pairs) {
    roll -= weight;
    if (roll <= 0) return value;
  }
  return pairs[pairs.length - 1][0];
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

// ---------------------------------------------------------------------------
// Content pools
// ---------------------------------------------------------------------------

const PALETTE = [
  '#6366f1',
  '#22c55e',
  '#f97316',
  '#ef4444',
  '#06b6d4',
  '#a855f7',
  '#eab308',
  '#ec4899',
  '#14b8a6',
  '#64748b',
];

const PROJECT_DEFS: Array<{ title: string; description: string }> = [
  {
    title: 'API Gateway Revamp',
    description:
      'Replace the legacy reverse proxy with a purpose-built gateway that handles auth, rate limiting, and request logging in one place.',
  },
  {
    title: 'Mobile App Redesign',
    description:
      "Modernize the iOS/Android client's navigation and visual language to match the new design system.",
  },
  {
    title: 'Customer Onboarding Flow',
    description:
      'Reduce time-to-first-value for new signups by streamlining setup and cutting required steps.',
  },
  {
    title: 'Payment Integration',
    description: 'Add Stripe-based billing, invoicing, and subscription management.',
  },
  {
    title: 'Internal Analytics Dashboard',
    description:
      'Give the team visibility into usage, retention, and performance metrics without querying prod directly.',
  },
  {
    title: 'Search Infrastructure Migration',
    description: 'Move full-text search from ad-hoc LIKE queries to a dedicated FTS5-backed index.',
  },
  {
    title: 'On-call Tooling',
    description:
      'Build runbooks, alert routing, and an incident timeline tool for the on-call rotation.',
  },
  {
    title: 'Design System v2',
    description: 'Consolidate components, tokens, and docs into a single versioned package.',
  },
  {
    title: 'Data Pipeline Reliability',
    description: 'Add retries, dead-letter queues, and monitoring to the nightly ETL jobs.',
  },
  {
    title: 'Notes Editor Overhaul',
    description: 'Rebuild the markdown editor with better performance and offline support.',
  },
  {
    title: 'Calendar Sync',
    description: 'Two-way sync with Google Calendar and Outlook.',
  },
  {
    title: 'Multi-workspace Support',
    description: 'Let a single install manage multiple isolated workspaces.',
  },
  {
    title: 'Security Audit Remediation',
    description: 'Address findings from the Q2 third-party security audit.',
  },
  {
    title: 'Growth Experiments',
    description: 'Run and track a backlog of activation and retention experiments.',
  },
];

const TASK_VERBS = [
  'Implement',
  'Fix',
  'Refactor',
  'Investigate',
  'Add',
  'Remove',
  'Update',
  'Document',
  'Optimize',
  'Migrate',
  'Review',
  'Write tests for',
  'Design',
  'Configure',
  'Debug',
  'Clean up',
  'Prototype',
  'Benchmark',
];

const TASK_OBJECTS = [
  'the user authentication flow',
  'the rate limiting middleware',
  'the onboarding checklist UI',
  'the CSV export feature',
  'the flaky integration test suite',
  'database connection pooling',
  'dark mode theming',
  'the webhook retry logic',
  'pagination on the notes list',
  'drag-and-drop task reordering',
  'calendar recurring event expansion',
  'the search index rebuild job',
  'the error boundary for the editor',
  'keyboard shortcuts',
  'offline sync conflict handling',
  'PDF export for reports',
  'the Slack notification integration',
  'the audit log viewer',
  'the multi-workspace switcher',
  'the settings migration script',
  'the task archive/restore flow',
  'subtask reordering',
  'project health calculation',
  'sidebar navigation collapse state',
  'the note frontmatter parser',
  'markdown link autocompletion',
  'event RRULE expansion',
  'timezone handling for events',
  'empty states for lists',
  'loading skeletons',
  'virtualized task list rendering',
  'bulk task editing',
  'keyboard-driven quick capture',
  'note backlinks',
  'project templates',
  'the task dependency graph',
  'due date reminders',
  'the email digest job',
  'CSV import validation',
  'API rate limit headers',
  'database backup rotation',
  'migration rollback safety',
  'foreign key cascade behavior',
  'the search query tokenizer',
  'fuzzy title matching',
  'drag handle accessibility',
  'focus trap behavior in modals',
  'the undo/redo stack',
  'context menu actions',
  'inline editing for task titles',
  'the color picker component',
  'the project archive confirmation dialog',
  'the workspace switch animation',
  'the app auto-update flow',
  'crash reporting integration',
  'the telemetry opt-out setting',
  'the changelog viewer',
  'the onboarding tour',
  'the empty workspace state',
  'the nightly database vacuum job',
];

const SUBTASK_FRAGMENTS = [
  'Write unit tests',
  'Update docs',
  'Add error handling',
  'Get design sign-off',
  'Deploy to staging',
  'Add a feature flag',
  'Write the migration',
  'Add telemetry',
  'Peer review',
  'Update the changelog',
  'Write the RFC',
  'Add loading/error states',
  'Cross-browser check',
  'Accessibility pass',
  'Load test',
  'Update the API docs',
  'Add a rollback plan',
  'Get product sign-off',
  'Write the runbook entry',
  'Smoke test on staging',
];

const TASK_DESCRIPTIONS = [
  'See linked note for full context.',
  'Came up during triage — low risk, worth batching with related work.',
  'Blocking a downstream task; prioritize accordingly.',
  'Nice-to-have, but would meaningfully improve the experience.',
  'Follow-up from a bug report.',
  'Needs a design pass before implementation starts.',
  'Scoped down from the original ask to fit this cycle.',
  'Revisit once the underlying dependency is upgraded.',
];

const RECURRING_SERIES: Array<{
  title: string;
  description: string;
  recurrenceRule: string;
  hour: number;
  minute: number;
  durationMinutes: number;
  location?: string;
  meetingUrl?: string;
}> = [
  {
    title: 'Daily Standup',
    description: 'Quick round-robin: yesterday, today, blockers.',
    recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
    hour: 9,
    minute: 30,
    durationMinutes: 15,
    meetingUrl: 'https://meet.internal.devteam.dev/standup',
  },
  {
    title: 'Sprint Retro',
    description: "What went well, what didn't, what we'll change.",
    recurrenceRule: 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=FR',
    hour: 15,
    minute: 0,
    durationMinutes: 60,
    location: 'Conference Room A',
  },
  {
    title: 'Weekly Design Review',
    description: 'Walk through in-flight design work for feedback.',
    recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=TH',
    hour: 13,
    minute: 0,
    durationMinutes: 60,
    meetingUrl: 'https://meet.internal.devteam.dev/design-review',
  },
  {
    title: '1:1 with Manager',
    description: 'Status, feedback, career chat.',
    recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=WE',
    hour: 11,
    minute: 0,
    durationMinutes: 30,
    meetingUrl: 'https://meet.internal.devteam.dev/1-1',
  },
  {
    title: 'On-call Sync',
    description: 'Handoff notes and open incidents for the week.',
    recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=MO',
    hour: 10,
    minute: 0,
    durationMinutes: 30,
  },
  {
    title: 'Company All-Hands',
    description: 'Company-wide update from leadership.',
    recurrenceRule: 'RRULE:FREQ=MONTHLY;BYDAY=1MO',
    hour: 16,
    minute: 0,
    durationMinutes: 60,
    location: 'Main Hall',
  },
];

const ONE_OFF_EVENT_TITLES = [
  'Sprint Planning',
  'Architecture Review',
  'Interview: Senior Engineer',
  'Interview: Product Designer',
  'Customer Call: Acme Corp',
  'Customer Call: Initech',
  'On-call Handoff',
  'Incident Review',
  'Roadmap Planning',
  'Board Update Prep',
  'Team Lunch',
  'Focus Block',
  'Demo Day',
  'Security Audit Kickoff',
  'Vendor Call: Stripe',
  'Vendor Call: AWS',
  'Performance Review',
  'Hiring Debrief',
  'Offsite Planning',
  'Coffee Chat',
  'Pair Programming Session',
  'Code Freeze Review',
  'Release Planning',
  'Design Review: Notes Editor',
  'Design Review: Calendar View',
  '1:1 with Alex',
  '1:1 with Priya',
  'Backlog Grooming',
  'Postmortem: Staging Migration',
  'Q3 Planning',
];

const ALL_DAY_EVENT_TITLES = [
  'Company Offsite',
  'Public Holiday',
  'Team Offsite Planning Day',
  'Conference: Local-First Summit',
];

const LOCATIONS = [
  'Conference Room A',
  'Conference Room B',
  'HQ - 4th Floor',
  'Remote',
  null,
  null,
];

const DISCUSSION_POINTS = [
  'walked through current progress and blockers',
  'discussed tradeoffs between the two proposed approaches',
  'reviewed the latest metrics and what they imply',
  'aligned on scope for the next cycle',
  'surfaced a risk that needs a follow-up',
  'went over feedback from the last round',
  'debated timeline given current capacity',
  'looked at a few open questions from the doc',
];

const ACTION_ITEM_PHRASES = [
  'follow up with a written summary',
  'file a task to track the fix',
  'circle back once the dependency lands',
  'get sign-off before merging',
  'schedule a follow-up with the wider team',
  'update the doc with the decision',
  'ping the owner for an ETA',
];

const FREEFORM_NOTE_TOPICS = [
  'Architecture decision: SQLite over Postgres for local-first storage',
  'Sprint retro takeaways',
  'Onboarding runbook for new engineers',
  'Incident postmortem: search index corruption',
  'Reading notes: Designing Data-Intensive Applications, ch. 7',
  'Brainstorm: Q4 roadmap candidates',
  'Competitive analysis: Notion vs Linear vs us',
  'Draft: RFC for workspace sharing',
  'Meeting prep: board update',
  'Ideas for the quick-capture shortcut',
  'Notes from a customer interview',
  'Postmortem: failed migration on staging',
  'Style guide notes',
  'Release checklist draft',
  'Offsite planning doc',
  'Backlog grooming notes',
  'API design notes: pagination cursors',
  'Notes on FTS5 tokenizers',
  'Draft blog post: why we went local-first',
  'Support ticket patterns worth fixing',
  'Notes on choosing a color palette',
  'Data retention policy draft',
  'Notes on the Electron auto-update strategy',
  'Ideas for the empty states',
  'Notes on subtask inheritance rules',
];

const FILLER_SENTENCES = [
  "The current approach works but doesn't scale past a few hundred items without a rewrite.",
  'Worth revisiting once we have real usage data instead of guessing.',
  'This mirrors a pattern we already use elsewhere, so it should be a small lift.',
  'The main risk is migration — existing data needs a backfill step.',
  "No strong opinion here; either option is fine as long as it's documented.",
  "This came up twice in the last two weeks, so it's probably worth prioritizing.",
  'Keeping this simple for now and revisiting if it becomes a bottleneck.',
  'The tradeoff is complexity now versus flexibility later.',
  "Flagging this so it doesn't get lost — not urgent, but not free either.",
  'Once this lands, a few other things become much easier.',
  'The team seemed aligned on this by the end of the discussion.',
  'Still an open question — need more input before committing to a direction.',
];

// ---------------------------------------------------------------------------
// Mentions
// ---------------------------------------------------------------------------

// What notes mention, as the editor writes a mention (src/common/entity-links.ts): filled as
// projects, events, tasks and notes are made, so each mention names a real row, and the items
// mentioned show it in their Mentioned in
const linkTargets: string[] = [];

function mention(type: EntityLinkType, row: { id: string; title: string }): string {
  return `[${escapeLinkLabel(row.title || 'Untitled')}](${entityUrl(type, row.id)})`;
}

function addLinkTargets(rows: Array<{ id: string; title: string }>, type: EntityLinkType) {
  for (const row of rows) linkTargets.push(mention(type, row));
}

// a mention of one occurrence of a series, as "@" writes one: the series' title, and the
// occurrence's original start as the link's third segment (docs/calendar/occurrence-links.md)
function occurrenceMention(
  series: { id: string; title: string },
  originalStart: OriginalStart,
): string {
  return `[${escapeLinkLabel(series.title || 'Untitled')}](${entityUrl('event', series.id, originalStart)})`;
}

// a few meetings of each repeating event, from the last three weeks and the next one: what notes
// mention of a repeating event
function addOccurrenceTargets(events: Event[], now: Date) {
  for (const series of events.filter((event) => event.recurrenceRule !== null)) {
    const starts = originalStartsBetween(
      seriesRule(series, series.recurrenceRule!),
      addDays(now, -21),
      addDays(now, 7),
    );
    for (const start of pickMany(starts, Math.min(starts.length, 2))) {
      linkTargets.push(occurrenceMention(series, start));
    }
  }
}

// "Related: [A](devbrain://…), [B](devbrain://…)", with `probability`, as lines to add to a note
function relatedLines(probability: number): string[] {
  if (linkTargets.length === 0 || !chance(probability)) return [];
  return ['', `Related: ${pickMany(linkTargets, randomInt(1, 3)).join(', ')}`];
}

// ---------------------------------------------------------------------------
// Note content builders
// ---------------------------------------------------------------------------

function bulletList(items: string[]): string {
  return items.map((item) => `- ${capitalize(item)}`).join('\n');
}

// action items, some of them mentioning the task they turned into
function actionItems(items: string[]): string {
  return items
    .map((item) =>
      linkTargets.length > 0 && chance(0.3)
        ? `- ${capitalize(item)}: ${pick(linkTargets)}`
        : `- ${capitalize(item)}`,
    )
    .join('\n');
}

// `previous`: for a meeting of a repeating event, a mention of the occurrence before it
function meetingNoteContent(event: Event, previous?: string): string {
  const lines = [
    `**When:** ${event.startAt.toLocaleString()}`,
    event.location ? `**Where:** ${event.location}` : null,
    previous ? `**Previous:** ${previous}` : null,
    '',
    '### Discussion',
    bulletList(pickMany(DISCUSSION_POINTS, randomInt(2, 4))),
    '',
    '### Action items',
    actionItems(pickMany(ACTION_ITEM_PHRASES, randomInt(1, 3))),
    ...relatedLines(0.5),
  ];
  return lines.filter((line) => line !== null).join('\n');
}

function projectNoteContent(project: Project): string {
  return [
    `# ${project.title}`,
    '',
    '### Context',
    capitalize(pick(FILLER_SENTENCES)),
    capitalize(pick(FILLER_SENTENCES)),
    '',
    '### Approach',
    capitalize(pick(FILLER_SENTENCES)),
    '',
    '### Open questions',
    bulletList(pickMany(FILLER_SENTENCES, randomInt(1, 2))),
    ...relatedLines(0.7),
  ].join('\n');
}

function taskNoteContent(task: Task): string {
  const steps = pickMany(SUBTASK_FRAGMENTS, randomInt(2, 4));
  return [
    `### Implementation notes: ${task.title}`,
    capitalize(pick(FILLER_SENTENCES)),
    '',
    steps.map((step, i) => `- [${i === 0 ? 'x' : ' '}] ${step}`).join('\n'),
    ...relatedLines(0.4),
  ].join('\n');
}

function freeformNoteContent(topic: string): string {
  const paragraph = pickMany(FILLER_SENTENCES, randomInt(3, 5)).join(' ');
  return [`# ${topic}`, '', paragraph, ...relatedLines(0.3)].join('\n');
}

// ---------------------------------------------------------------------------
// Long notes (large workspace only)
// ---------------------------------------------------------------------------

const CODE_SNIPPETS = [
  [
    'ts',
    'export async function retry<T>(run: () => Promise<T>, attempts = 3): Promise<T> {\n  for (let i = 1; ; i++) {\n    try {\n      return await run();\n    } catch (error) {\n      if (i >= attempts) throw error;\n    }\n  }\n}',
  ],
  [
    'sql',
    'SELECT id, title FROM tasks\nWHERE archived_at IS NULL AND status = 2\nORDER BY due_date, id\nLIMIT 100;',
  ],
  ['bash', 'npm ci\nnpm run build\nnpm test -- --reporter=dot'],
] as const;

// One section of a long note: a heading, prose, a list with pills, sometimes a to-do list, a code
// block or a table
function longSection(index: number): string {
  const parts = [
    `## ${capitalize(pick(DISCUSSION_POINTS))} (${index + 1})`,
    '',
    pickMany(FILLER_SENTENCES, randomInt(3, 6)).join(' '),
    '',
    bulletList(pickMany(ACTION_ITEM_PHRASES, randomInt(2, 4))),
  ];
  if (linkTargets.length > 0) {
    parts.push('', `Related: ${pickMany(linkTargets, randomInt(1, 4)).join(', ')}`);
  }
  if (chance(0.4)) {
    const steps = pickMany(SUBTASK_FRAGMENTS, randomInt(2, 5));
    parts.push('', steps.map((step) => `- [${chance(0.4) ? 'x' : ' '}] ${step}`).join('\n'));
  }
  if (chance(0.25)) {
    const [language, code] = pick(CODE_SNIPPETS);
    parts.push('', '```' + language, code, '```');
  }
  if (chance(0.15)) {
    parts.push(
      '',
      '| Item | Owner | State |',
      '| ---- | ----- | ----- |',
      ...pickMany(TASK_OBJECTS, 3).map(
        (item) => `| ${item} | ${pick(TEAMS)} | ${pick(['open', 'done', 'blocked'])} |`,
      ),
    );
  }
  return parts.join('\n');
}

// Grows a note's markdown to about `bytes`, a section at a time
function lengthen(content: string, bytes: number): string {
  const sections = [content];
  let size = content.length;
  for (let i = 0; size < bytes; i++) {
    const section = longSection(i);
    sections.push(section);
    size += section.length + 2;
  }
  return sections.join('\n\n');
}

// In the large workspace, most notes stay short, about one in four runs to a few kilobytes and one
// in twenty-five to tens of kilobytes. The default workspace keeps its notes as written.
function sized(content: string): string {
  if (SIZE === 'default') return content;
  // the realistic workspace's notes are shorter: one in six a few kilobytes, a few up to 15 KB
  const bytes =
    SIZE === 'realistic'
      ? weightedPick<number>([
          [0, 0.8],
          [randomInt(1_000, 4_000), 0.16],
          [randomInt(4_000, 15_000), 0.04],
        ])
      : weightedPick<number>([
          [0, 0.6],
          [randomInt(1_000, 4_000), 0.25],
          [randomInt(4_000, 20_000), 0.11],
          [randomInt(20_000, 60_000), 0.04],
        ]);
  return bytes === 0 ? content : lengthen(content, bytes);
}

// ---------------------------------------------------------------------------
// Seeding phases
// ---------------------------------------------------------------------------

// The i-th project: PROJECT_DEFS in order, then (in the large workspace) the same again for each
// team, as "Payments: API Gateway Revamp"
const TEAMS = [
  'Payments',
  'Growth',
  'Platform',
  'Mobile',
  'Data',
  'Security',
  'Infra',
  'Search',
  'Billing',
  'Identity',
  'Docs',
  'Support',
  'Ads',
  'Maps',
  'Media',
];
function projectDef(i: number): { title: string; description: string } {
  const def = PROJECT_DEFS[i % PROJECT_DEFS.length];
  if (i < PROJECT_DEFS.length) return def;
  const team = TEAMS[Math.floor(i / PROJECT_DEFS.length - 1) % TEAMS.length];
  const round = Math.floor(i / (PROJECT_DEFS.length * (TEAMS.length + 1)));
  return { ...def, title: `${team}: ${def.title}${round > 0 ? ` ${round + 1}` : ''}` };
}

async function seedProjects(workspace: OpenWorkspace): Promise<Project[]> {
  const now = new Date();
  const statusPlan: ProjectStatus[] = [
    ...Array(3).fill(ProjectStatus.NOT_STARTED),
    ...Array(3).fill(ProjectStatus.ON_HOLD),
    ...Array(6).fill(ProjectStatus.ACTIVE),
    ...Array(2).fill(ProjectStatus.COMPLETED),
  ];

  const projects: Project[] = [];
  const count = PROJECT_COUNT ?? PROJECT_DEFS.length;
  for (let i = 0; i < count; i++) {
    const { title, description } = projectDef(i);
    const status = statusPlan[i % statusPlan.length];

    let startDate: Date | undefined;
    let dueDate: Date;
    switch (status) {
      case ProjectStatus.COMPLETED:
        startDate = addDays(now, -randomInt(90, 150));
        dueDate = addDays(now, -randomInt(5, 30));
        break;
      case ProjectStatus.ACTIVE:
        startDate = addDays(now, -randomInt(10, 60));
        dueDate = addDays(now, randomInt(10, 90));
        break;
      case ProjectStatus.ON_HOLD:
        startDate = addDays(now, -randomInt(20, 80));
        dueDate = addDays(now, randomInt(30, 120));
        break;
      default: // NOT_STARTED
        startDate = chance(0.5) ? addDays(now, randomInt(5, 30)) : undefined;
        dueDate = addDays(now, randomInt(60, 150));
    }

    const project = await createProject(workspace.scope, {
      title,
      description,
      startDate: startDate && toDateString(startDate),
      dueDate: toDateString(dueDate),
      color: pick(PALETTE),
      status,
    });
    projects.push(project);
  }
  return projects;
}

async function seedEvents(workspace: OpenWorkspace): Promise<Event[]> {
  const now = new Date();
  const events: Event[] = [];

  // recurring series: one anchor row per series, RRULE describes the rest. The large workspace has
  // each series for several teams, an hour apart, and starts them months back
  for (let variant = 0; variant < SERIES_VARIANTS; variant++)
    for (const series of RECURRING_SERIES) {
      const anchor = addDays(startOfDay(now), -randomInt(0, 14) - SERIES_START_DAYS_BACK);
      const startAt = new Date(anchor);
      startAt.setHours(series.hour + (variant % 3), series.minute, 0, 0);
      const endAt = addMinutes(startAt, series.durationMinutes);

      const event = createEvent(workspace.scope, {
        title: variant === 0 ? series.title : `${series.title} (${TEAMS[variant - 1]})`,
        description: series.description,
        startAt,
        endAt,
        recurrenceRule: series.recurrenceRule,
        location: series.location,
        meetingUrl: series.meetingUrl,
        color: pick(PALETTE),
      });
      events.push(event);
    }

  // one-off meetings/events spread across roughly -60..+90 days
  for (let i = 0; i < ONE_OFF_EVENT_COUNT; i++) {
    const isAllDay = chance(0.08);
    const dayOffset = randomInt(EVENT_DAYS[0], EVENT_DAYS[1]);
    const day = addDays(startOfDay(now), dayOffset);

    let startAt: Date;
    let endAt: Date;
    let allDay: boolean | undefined;
    let title: string;

    if (isAllDay) {
      title = pick(ALL_DAY_EVENT_TITLES);
      startAt = day;
      endAt = addMinutes(addDays(day, 1), -1);
      allDay = true;
    } else {
      title = pick(ONE_OFF_EVENT_TITLES);
      const hour = randomInt(8, 17);
      const minute = pick([0, 15, 30, 45]);
      startAt = new Date(day);
      startAt.setHours(hour, minute, 0, 0);
      endAt = addMinutes(startAt, pick([15, 30, 30, 45, 60, 60, 90]));
    }

    const event = createEvent(workspace.scope, {
      title,
      description: chance(0.5) ? capitalize(pick(FILLER_SENTENCES)) : undefined,
      startAt,
      endAt,
      allDay,
      location: isAllDay ? undefined : (pick(LOCATIONS) ?? undefined),
      meetingUrl:
        !isAllDay && chance(0.4)
          ? `https://meet.internal.devteam.dev/${event_slug(title, i)}`
          : undefined,
      color: pick(PALETTE),
    });
    events.push(event);
  }

  return events;
}

function event_slug(title: string, seedIndex: number): string {
  return `${title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')}-${seedIndex}`;
}

function taskTitle(): string {
  return `${pick(TASK_VERBS)} ${pick(TASK_OBJECTS)}`;
}

function pickTaskDueDate(): Date {
  return addDays(new Date(), randomInt(TASK_DUE_DAYS[0], TASK_DUE_DAYS[1]));
}

function pickTaskStatus(dueDate: Date): TaskStatus {
  const isPast = dueDate.getTime() < Date.now();
  return isPast
    ? weightedPick([
        [TaskStatus.COMPLETED, 0.7],
        [TaskStatus.IN_PROGRESS, 0.2],
        [TaskStatus.NOT_STARTED, 0.1],
      ])
    : weightedPick([
        [TaskStatus.NOT_STARTED, 0.5],
        [TaskStatus.IN_PROGRESS, 0.35],
        [TaskStatus.COMPLETED, 0.15],
      ]);
}

function pickTaskPriority(): SettablePriority {
  return weightedPick<SettablePriority>([
    [TaskPriority.LOW, 0.4],
    [TaskPriority.MEDIUM, 0.35],
    [TaskPriority.HIGH, 0.25],
  ]);
}

async function seedRegularTasks(workspace: OpenWorkspace, projects: Project[]): Promise<Task[]> {
  // weight active projects highest, completed/on-hold lowest, and leave a
  // slice of tasks unassigned (personal/quick-capture tasks)
  const projectWeights: Array<[Project | null, number]> = [
    ...projects.map((project): [Project | null, number] => [
      project,
      project.status === ProjectStatus.ACTIVE
        ? 5
        : project.status === ProjectStatus.NOT_STARTED
          ? 2
          : project.status === ProjectStatus.ON_HOLD
            ? 1.5
            : 1,
    ]),
    [null, 10], // unassigned
  ];

  const tasks: Task[] = [];
  for (let i = 0; i < REGULAR_TASK_COUNT; i++) {
    const project = weightedPick(projectWeights);
    const undated = UNDATED_TASK_RATE > 0 && chance(UNDATED_TASK_RATE);
    const dueDate = pickTaskDueDate();
    const status = pickTaskStatus(dueDate);
    const startDate = !undated && chance(0.6) ? addDays(dueDate, -randomInt(3, 21)) : undefined;

    const task = await createTask(workspace.scope, {
      title: taskTitle(),
      description: chance(0.6) ? pick(TASK_DESCRIPTIONS) : undefined,
      priority: pickTaskPriority(),
      status,
      dueDate: undated ? null : toDateString(dueDate),
      startDate: startDate && toDateString(startDate),
      projectId: project?.id,
    });

    if (status !== TaskStatus.NOT_STARTED && chance(0.2)) {
      const repoSlug = project
        ? project.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
        : 'devbrain';
      await updateTask(workspace.scope, task.id, {
        pullRequestUrl: `https://github.com/devteam/${repoSlug}/pull/${randomInt(101, 987)}`,
      });
    }

    tasks.push(task);
  }
  return tasks;
}

// one instance of an event: a one-off at its start, or a meeting of a series (the series drawn at
// the meeting's start, for the note's text)
interface Instance {
  event: Event;
  start: OriginalStart;
}

async function seedEventFollowups(
  workspace: OpenWorkspace,
  events: Event[],
  projects: Project[],
): Promise<{ notes: Note[]; tasks: Task[] }> {
  // A note or task is for one instance of an event: a one-off, or one meeting of a repeating event
  // (its series and the meeting's original start). The meetings are those of the last three weeks,
  // so their notes sit beside the one-offs' around now.
  const now = new Date();
  const oneOffs: Instance[] = events
    .filter((event) => event.recurrenceRule === null)
    .map((event) => ({ event, start: event.originalStartAt! }));
  const meetings: Instance[] = events
    .filter((event) => event.recurrenceRule !== null)
    .flatMap((series) =>
      originalStartsBetween(seriesRule(series, series.recurrenceRule!), addDays(now, -21), now).map(
        (start) => ({ event: { ...series, startAt: originalStartToDate(start) }, start }),
      ),
    );

  // each kind sampled on its own, so a workspace always has some meetings with notes and tasks
  const eventsForNotes: Instance[] = [];
  const eventsForTasks: Instance[] = [];
  for (const group of [oneOffs, meetings]) {
    const shuffled = shuffle(group);
    const noteCount = Math.round(group.length * MEETING_NOTE_RATE);
    const taskCount = Math.round(group.length * FOLLOWUP_TASK_EVENT_RATE);
    eventsForNotes.push(...shuffled.slice(0, noteCount));
    eventsForTasks.push(...shuffled.slice(noteCount, noteCount + taskCount));
  }

  const notes: Note[] = [];
  const seriesById = new Map(events.map((event) => [event.id, event]));
  for (const { event, start } of eventsForNotes) {
    const note = await createNote(workspace.scope, {
      title: `Notes: ${event.title}`,
      linkedEventId: event.id,
      linkedEventOriginalStart: start,
      projectId: chance(0.3) ? pick(projects).id : undefined,
    });
    // a meeting's note mentions the meeting before it, as one occurrence of its series
    const series = event.recurrenceRule !== null ? seriesById.get(event.id) : undefined;
    const before = series && occurrenceBefore(series, start);
    const previous = series && before ? occurrenceMention(series, before) : undefined;
    await updateNoteContent(workspace.scope, note.id, sized(meetingNoteContent(event, previous)));
    notes.push(note);
    addLinkTargets([note], 'note');
  }

  const tasks: Task[] = [];
  for (const { event, start } of eventsForTasks) {
    const followupCount = randomInt(1, 3);
    for (let i = 0; i < followupCount; i++) {
      const dueDate = addDays(event.startAt, randomInt(1, 10));
      const task = await createTask(workspace.scope, {
        title: `${pick(TASK_VERBS)} ${pick(TASK_OBJECTS)}`,
        description: `Follow-up from "${event.title}".`,
        priority: pickTaskPriority(),
        dueDate: toDateString(dueDate),
        linkedEventId: event.id,
        linkedEventOriginalStart: start,
        projectId: chance(0.4) ? pick(projects).id : undefined,
      });
      tasks.push(task);
    }
  }

  return { notes, tasks };
}

async function seedFreeformNotes(workspace: OpenWorkspace, projects: Project[]): Promise<Note[]> {
  const notes: Note[] = [];

  // project-scoped notes: a couple per project (design docs, context, etc.)
  for (const project of projects) {
    const count = randomInt(PROJECT_NOTES_PER_PROJECT[0], PROJECT_NOTES_PER_PROJECT[1]);
    for (let i = 0; i < count; i++) {
      const note = await createNote(workspace.scope, {
        title: `${project.title}: ${pick(['Notes', 'Design doc', 'Context', 'Open questions', 'Plan'])}`,
        projectId: project.id,
      });
      await updateNoteContent(workspace.scope, note.id, sized(projectNoteContent(project)));
      notes.push(note);
      addLinkTargets([note], 'note');
    }
  }

  // freestanding notes: no project, no links — quick captures/reference
  for (let i = 0; i < FREESTANDING_NOTE_COUNT; i++) {
    const topic = pick(FREEFORM_NOTE_TOPICS);
    const note = await createNote(workspace.scope, { title: topic });
    // leave a few genuinely empty, like a title jotted down and never filled in
    if (chance(0.85)) {
      await updateNoteContent(workspace.scope, note.id, sized(freeformNoteContent(topic)));
    }
    notes.push(note);
    addLinkTargets([note], 'note');
  }

  return notes;
}

async function seedNoteDerivedTasks(workspace: OpenWorkspace, notes: Note[]): Promise<Task[]> {
  const candidates = shuffle(notes).slice(0, Math.round(notes.length * NOTE_DERIVED_TASK_RATE));
  const tasks: Task[] = [];

  for (const note of candidates) {
    const count = randomInt(1, 2);
    for (let i = 0; i < count; i++) {
      const task = await createTask(workspace.scope, {
        title: `${pick(TASK_VERBS)} ${pick(TASK_OBJECTS)}`,
        description: `Extracted from "${note.title}".`,
        priority: pickTaskPriority(),
        dueDate: toDateString(pickTaskDueDate()),
        linkedNoteId: note.id,
        projectId: note.projectId ?? undefined,
      });
      tasks.push(task);
    }
  }

  return tasks;
}

async function seedTaskNotes(workspace: OpenWorkspace, tasks: Task[]): Promise<Note[]> {
  const candidates = shuffle(tasks).slice(0, Math.round(tasks.length * TASK_NOTE_RATE));
  const notes: Note[] = [];

  for (const task of candidates) {
    const note = await createNote(workspace.scope, {
      title: task.title,
      linkedTaskId: task.id,
      projectId: task.projectId ?? undefined,
    });
    await updateNoteContent(workspace.scope, note.id, sized(taskNoteContent(task)));
    notes.push(note);
    addLinkTargets([note], 'note');
  }

  return notes;
}

async function seedSubtasks(workspace: OpenWorkspace, tasks: Task[]): Promise<Task[]> {
  const candidates = shuffle(tasks).slice(0, Math.round(tasks.length * SUBTASK_RATE));
  const subtasks: Task[] = [];

  for (const parent of candidates) {
    const count = randomInt(1, 3);
    for (let i = 0; i < count; i++) {
      const status =
        parent.status === TaskStatus.COMPLETED
          ? TaskStatus.COMPLETED
          : weightedPick<TaskStatus>([
              [TaskStatus.NOT_STARTED, 0.5],
              [TaskStatus.IN_PROGRESS, 0.3],
              [TaskStatus.COMPLETED, 0.2],
            ]);

      const subtask = await createSubtask(workspace.scope, parent.id, {
        title: pick(SUBTASK_FRAGMENTS),
        status,
        // a seeded parent is local, so it has one; NONE only comes from sync
        priority: parent.priority === TaskPriority.NONE ? undefined : parent.priority,
      });
      subtasks.push(subtask);
    }
  }

  return subtasks;
}

// ---------------------------------------------------------------------------
// Time scheduled for tasks
// ---------------------------------------------------------------------------

// a stretch on a weekday, `days` from today (moved off a weekend), within working hours
function workStretch(days: number): { startAt: Date; endAt: Date } {
  let day = addDays(startOfDay(new Date()), days);
  while (day.getDay() === 0 || day.getDay() === 6) day = addDays(day, days < 0 ? -1 : 1);
  // from 9:00 to 16:00 on the half hour, for 30 minutes to two hours
  const startAt = addMinutes(day, 9 * 60 + randomInt(0, 14) * 30);
  return { startAt, endAt: addMinutes(startAt, pick([30, 60, 60, 90, 120])) };
}

/**
 * Puts time on the calendar for some tasks, as the app's Schedule time does: open tasks that are
 * due soon or in progress get one or two stretches this week and next (the rest stay among the
 * calendar's "To schedule"), and a few completed ones keep the time they were worked on last week.
 */
function seedScheduledTime(workspace: OpenWorkspace, tasks: Task[]): number {
  const soon = toDateString(addDays(new Date(), 14));
  const open = shuffle(
    tasks.filter(
      (task) =>
        task.status === TaskStatus.IN_PROGRESS ||
        (task.status === TaskStatus.NOT_STARTED && task.dueDate !== null && task.dueDate < soon),
    ),
  ).slice(0, SCHEDULED_TASK_COUNT);
  const done = shuffle(tasks.filter((task) => task.status === TaskStatus.COMPLETED)).slice(
    0,
    PAST_SCHEDULED_TASK_COUNT,
  );
  let count = 0;
  for (const task of open) {
    // a third of them are worked on twice
    for (let i = 0, times = chance(0.33) ? 2 : 1; i < times; i++) {
      createTimeBlock(workspace.scope, { taskId: task.id, ...workStretch(randomInt(0, 9)) });
      count++;
    }
  }
  for (const task of done) {
    createTimeBlock(workspace.scope, { taskId: task.id, ...workStretch(-randomInt(1, 7)) });
    count++;
  }
  return count;
}

// ---------------------------------------------------------------------------
// Favorites, recents, Trash and one very long note (large workspace only)
// ---------------------------------------------------------------------------

const VERY_LONG_NOTE_TITLE = 'Engineering handbook (long note)';
// the parent docs/performance.md expands in the task list: more subtasks than a page brings inline
const BIG_PARENT_TITLE = 'Migrate every endpoint to v2 (1,000 subtasks)';
const BIG_PARENT_SUBTASKS = 1000;

async function seedLargeExtras(
  workspace: OpenWorkspace,
  {
    tasks,
    projects,
    notes,
    events,
  }: { tasks: Task[]; projects: Project[]; notes: Note[]; events: Event[] },
): Promise<{ veryLongNote: Note; favorites: number; recents: number; archived: number }> {
  // the parent docs/performance.md expands: High, so it is on the task list's first page, with a
  // hundred subtasks and nine under each of those
  const bigParent = createTask(workspace.scope, {
    title: BIG_PARENT_TITLE,
    priority: TaskPriority.HIGH,
  });
  let firstLevel: Task | null = null;
  for (let i = 0; i < BIG_PARENT_SUBTASKS; i++) {
    const under = i % 10 === 0 || !firstLevel ? bigParent : firstLevel;
    const subtask = createSubtask(workspace.scope, under.id, {
      title: `Move endpoint ${i + 1} to v2`,
      priority: TaskPriority.HIGH,
      // a third of the deeper ones done, so a filter that hides closed tasks leaves out some
      status: under !== bigParent && i % 3 === 0 ? TaskStatus.COMPLETED : TaskStatus.NOT_STARTED,
    });
    if (under === bigParent) firstLevel = subtask;
  }

  // the note docs/performance.md opens and types in: about 200 KB
  const veryLongNote = await createNote(workspace.scope, { title: VERY_LONG_NOTE_TITLE });
  await updateNoteContent(
    workspace.scope,
    veryLongNote.id,
    lengthen(`# ${VERY_LONG_NOTE_TITLE}\n\n${pick(FILLER_SENTENCES)}`, 200_000),
  );

  // archived first, so nothing favorited or viewed is then hidden by the Trash. Archiving cascades
  // (a project takes its tasks and notes, a task its subtasks and note), so a row the Trash already
  // holds is skipped
  const skipArchived = (archive: () => unknown) => {
    try {
      archive();
    } catch (error) {
      if ((error as { code?: string }).code !== 'already_archived') throw error;
    }
  };
  for (const project of pickMany(projects, 10)) {
    skipArchived(() => archiveProject(workspace.scope, project.id));
  }
  const topLevel = tasks.filter((task) => task.parentTaskId === null);
  for (const task of pickMany(topLevel, 300)) {
    skipArchived(() => archiveTask(workspace.scope, task.id));
  }
  for (const note of pickMany(notes, 100)) {
    skipArchived(() => archiveNote(workspace.scope, note.id));
  }
  // what is left out of the Trash: getById leaves archived rows out
  const isLive = (get: () => unknown) => {
    try {
      get();
      return true;
    } catch {
      return false;
    }
  };
  const liveTasks = tasks.filter((task) => isLive(() => getTask(workspace.scope, task.id)));
  const liveNotes = notes.filter((note) => isLive(() => getNote(workspace.scope.db, note.id)));
  const liveProjects = projects.filter((project) =>
    isLive(() => getProject(workspace.scope.db, project.id)),
  );
  const archived =
    tasks.length -
    liveTasks.length +
    notes.length -
    liveNotes.length +
    projects.length -
    liveProjects.length;

  const favorites = [
    ...pickMany(liveTasks, 30).map((task) => () => setTaskFavorite(workspace.scope, task.id, true)),
    ...pickMany(liveProjects, 12).map(
      (project) => () => setProjectFavorite(workspace.scope, project.id, true),
    ),
    ...pickMany(liveNotes, 20).map((note) => () => setNoteFavorite(workspace.scope, note.id, true)),
    ...pickMany(events, 5).map((event) => () => setEventFavorite(workspace.scope, event.id, true)),
  ];
  favorites.forEach((favorite) => favorite());

  const viewed = shuffle([
    ...pickMany(liveTasks, 120).map((task) => task.id),
    ...pickMany(liveProjects, 30).map((project) => project.id),
    ...pickMany(liveNotes, 60).map((note) => note.id),
    ...pickMany(events, 20).map((event) => event.id),
  ]);
  for (const id of viewed) recordView(workspace.scope, id);
  recordView(workspace.scope, veryLongNote.id);

  return {
    veryLongNote,
    favorites: favorites.length,
    recents: viewed.length + 1,
    archived,
  };
}

// ---------------------------------------------------------------------------
// Linear
// ---------------------------------------------------------------------------

// With --linear, connects DEV_LINEAR_API_KEY's account. A failed connect only warns: the seeded
// data is still useful without it. Returns a line for the summary; never prints the key.
//
// Nothing is synced here. Connecting a source asks the workspace's scheduler for a first sync, so
// the scheduler is stopped first; the app syncs every source when it opens the workspace.
async function connectLinear(workspace: OpenWorkspace): Promise<string> {
  if (!CONNECT_LINEAR) return 'not connected (pass --linear to connect it)';
  if (!LINEAR_API_KEY) {
    console.warn('--linear needs DEV_LINEAR_API_KEY, which is unset, so Linear is not connected.');
    return 'not connected (DEV_LINEAR_API_KEY is unset)';
  }

  console.log('Connecting Linear...');
  workspace.sync.stop();
  try {
    const integration = await connectWithApiKey(workspace.scope, Provider.LINEAR, LINEAR_API_KEY);
    return `connected as ${integration.accountLabel} (${integration.id}), syncs when the app opens it`;
  } catch (err) {
    const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    console.warn(`Connecting Linear failed, so the workspace is not connected. ${message}`);
    return 'not connected (connect failed)';
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const startedAt = Date.now();

  const alreadyExists = await fs
    .stat(ROOT_PATH)
    .then(() => true)
    .catch(() => false);

  if (alreadyExists && !RESET) {
    console.error(`A directory already exists at ${ROOT_PATH}.`);
    console.error('Re-run with --reset to wipe and recreate it.');
    process.exit(1);
  }

  console.log(`Seeding dev workspace at ${ROOT_PATH}${RESET ? ' (--reset)' : ''} [seed=${SEED}]`);

  // --reset wipes the folder here: opening a DevBrain folder never deletes anything
  if (alreadyExists) await fs.rm(ROOT_PATH, { recursive: true, force: true });
  const app = await openApp({
    settingsStore: openElectronSettingsStore,
    path: ROOT_PATH,
    createIfMissing: true,
  });
  const created = await createWorkspace(app, WORKSPACE_OPTIONS, {
    name: WORKSPACE_NAME,
    color: pick(PALETTE),
  });
  // create leaves it closed; seed it open
  const workspace = await openWorkspace(app, WORKSPACE_OPTIONS, created.id);

  try {
    console.log('Creating projects...');
    const projects = await seedProjects(workspace);

    console.log('Creating events...');
    const events = await seedEvents(workspace);

    console.log('Creating regular tasks...');
    const regularTasks = await seedRegularTasks(workspace, projects);
    // what the notes made from here on mention
    addLinkTargets(projects, 'project');
    // a repeating event is mentioned by its meetings, as "@" offers it, never as a whole
    addLinkTargets(
      events.filter((event) => event.recurrenceRule === null),
      'event',
    );
    addOccurrenceTargets(events, new Date());
    addLinkTargets(regularTasks, 'task');

    console.log('Creating meeting notes and event follow-up tasks...');
    const eventFollowups = await seedEventFollowups(workspace, events, projects);

    console.log('Creating project and freestanding notes...');
    const freeformNotes = await seedFreeformNotes(workspace, projects);

    console.log('Creating tasks derived from notes...');
    const noteDerivedTasks = await seedNoteDerivedTasks(workspace, freeformNotes);

    const topLevelTasks = [...regularTasks, ...eventFollowups.tasks, ...noteDerivedTasks];

    console.log('Creating task notes...');
    const taskNotes = await seedTaskNotes(workspace, topLevelTasks);

    console.log('Creating subtasks...');
    const subtasks = await seedSubtasks(workspace, topLevelTasks);

    console.log('Scheduling time for tasks...');
    const scheduledTimes = seedScheduledTime(workspace, topLevelTasks);

    const allNotes = [...eventFollowups.notes, ...freeformNotes, ...taskNotes];
    const allTasks = [...topLevelTasks, ...subtasks];

    let extras: Awaited<ReturnType<typeof seedLargeExtras>> | null = null;
    if (LARGE) {
      console.log('Creating a long note, favorites, recents and the Trash...');
      extras = await seedLargeExtras(workspace, {
        tasks: allTasks,
        projects,
        notes: allNotes,
        events,
      });
      allNotes.push(extras.veryLongNote);
    }

    const linear = await connectLinear(workspace);

    await closeApp(app);

    const elapsedSeconds = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log('');
    console.log('Done.');
    console.table({
      projects: projects.length,
      events: events.length,
      'tasks (top-level)': topLevelTasks.length,
      'tasks (subtasks)': subtasks.length,
      'tasks (total)': allTasks.length,
      'scheduled times': scheduledTimes,
      'notes (total)': allNotes.length,
      ...(extras && {
        favorites: extras.favorites,
        recents: extras.recents,
        'archived (Trash)': extras.archived,
      }),
    });
    console.log(`Linear: ${linear}`);
    console.log(`Workspace: ${WORKSPACE_NAME} (${workspace.scope.info.id})`);
    console.log(`Path: ${ROOT_PATH}`);
    console.log(`Elapsed: ${elapsedSeconds}s`);
  } catch (err) {
    await closeApp(app);
    throw err;
  }
}

main().catch((err) => {
  console.error('Failed to seed dev workspace:');
  console.error(err);
  process.exit(1);
});
