import { afterEach, describe, expect, it } from 'vitest';
import type { EventId, NoteId, ProjectId, TaskId, WorkspaceId } from '@common/ids';
import { TaskStatus, type Mention } from '@common/types';
import { FakeMain, workspace } from '../../routing/fake-main';
import { fakeNote, fakeProject, fakeTask, FakeTasks } from '../../routing/fake-tasks';
import { byText, click, eventually, startApp, stopApps } from '../../routing/harness';

// What mentions a task, note or project, on its page ("n mentions", opening a popover) and in its
// sheet ("Mentioned in", folded), over a fake main's mentions.list.

const WORK = 'wsp_work' as WorkspaceId;
const TASK = 'tsk_pkce' as TaskId;
const NOTE = 'nte_adr' as NoteId;
const PROJECT = 'prj_auth' as ProjectId;

afterEach(() => stopApps());

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000);
function startOfYesterday(): Date {
  const day = new Date();
  day.setDate(day.getDate() - 1);
  day.setHours(0, 0, 0, 0);
  return day;
}

const BY_NOTE: Mention = {
  source: {
    type: 'note',
    id: NOTE,
    title: 'Architecture ADR #4',
    linkedEventId: null,
    linkedEventOriginalStart: null,
  },
  updatedAt: hoursAgo(2.5),
};
const BY_TASK: Mention = {
  source: {
    type: 'task',
    id: 'tsk_guide' as TaskId,
    title: 'Write the migration guide',
    status: TaskStatus.NOT_STARTED,
  },
  // the start of yesterday: "Yesterday" at whatever time of day the test runs
  updatedAt: startOfYesterday(),
};
const BY_EVENT: Mention = {
  source: {
    type: 'event',
    id: 'evt_review' as EventId,
    title: 'Security review',
    startAt: new Date(2026, 5, 24, 10),
    color: null,
    originalStart: null,
    cancelled: false,
  },
  updatedAt: hoursAgo(50),
};

function app(url: string, mentions: Record<string, Mention[]> = {}) {
  const main = new FakeMain([workspace(WORK, 'Work')], WORK);
  main.taskStores.set(
    WORK,
    new FakeTasks(
      [
        fakeTask(TASK, 'Implement PKCE flow', {
          status: TaskStatus.IN_PROGRESS,
          linkedNoteId: NOTE,
        }),
        fakeTask('tsk_guide', 'Write the migration guide'),
      ],
      [fakeProject(PROJECT, 'Auth Overhaul')],
      [fakeNote(NOTE, 'Architecture ADR #4')],
    ),
  );
  for (const [id, list] of Object.entries(mentions)) main.mentions.set(id, list);
  return { main, app: startApp(main, { url }) };
}

const pill = () => document.querySelector<HTMLElement>('[data-testid="mentions-pill"]');
// the open popover (the sidebar's drawer is a dialog too, closed)
const popup = () => document.querySelector<HTMLElement>('[role="dialog"][data-side]');
const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-source-id="${id}"]`);

// a task page shows what mentions it as a pill under its title, as a note's header does; its sheet
// and a project's page keep the section
describe('a task page', () => {
  const section = () => document.querySelector<HTMLElement>('[data-testid="mentions-section"]');

  it('says how many mention it in a pill under its title, there on the first frame', async () => {
    const { main } = app(`/app/${WORK}/tasks/${TASK}`, { [TASK]: [BY_NOTE, BY_TASK] });
    await eventually(() =>
      expect(document.querySelector('[data-testid="task-page"]')).not.toBeNull(),
    );
    // the loader read it with the task
    expect(pill()?.textContent).toBe('2 mentions');
    // under the title, not among the rail's properties, and not a section of the page
    expect(pill()!.closest('[aria-label="Links"]')).not.toBeNull();
    expect(pill()!.closest('[aria-label="Task details"]')).toBeNull();
    expect(section()).toBeNull();
    expect(main.callsTo('mentions.list').map((call) => call.input)).toContainEqual({
      targetId: TASK,
    });
  });

  it('lists them in a popover, each its source’s title and when it changed', async () => {
    app(`/app/${WORK}/tasks/${TASK}`, { [TASK]: [BY_NOTE, BY_TASK] });
    await eventually(() => expect(pill()).not.toBeNull());
    expect(rowOf(NOTE)).toBeNull();
    click(pill());
    await eventually(() => expect(rowOf(NOTE)).not.toBeNull());
    expect(popup()!.textContent).toContain('Mentioned in');
    expect(rowOf(NOTE)?.textContent).toBe('Architecture ADR #4' + '2h ago');
    expect(rowOf('tsk_guide')?.textContent).toContain('Write the migration guide');
    expect(rowOf('tsk_guide')?.textContent).toContain('Yesterday');
  });

  it('opens a row’s source where it lives', async () => {
    const { app: running } = app(`/app/${WORK}/tasks/${TASK}`, { [TASK]: [BY_NOTE] });
    await eventually(() => expect(pill()).not.toBeNull());
    click(pill());
    await eventually(() => expect(rowOf(NOTE)).not.toBeNull());
    click(rowOf(NOTE));
    await eventually(() => expect(running.path()).toBe(`/app/${WORK}/notes/${NOTE}`));
  });

  it('has no pill while nothing mentions it, and gains one when a save adds a mention', async () => {
    const { main } = app(`/app/${WORK}/tasks/${TASK}`);
    await eventually(() =>
      expect(document.querySelector('[data-testid="task-page"]')).not.toBeNull(),
    );
    expect(pill()).toBeNull();

    main.mentions.set(TASK, [BY_NOTE]);
    main.push('db.changes', { entities: ['mention'] });
    await eventually(() => expect(pill()?.textContent).toBe('1 mention'));
  });
});

describe('a note page', () => {
  it('shows what mentions it in its header, an event opening on its day in the calendar', async () => {
    const { app: running } = app(`/app/${WORK}/notes/${NOTE}`, { [NOTE]: [BY_EVENT] });
    await eventually(() => expect(pill()?.textContent).toBe('1 mention'));
    click(pill());
    await eventually(() => expect(rowOf('evt_review')).not.toBeNull());
    click(rowOf('evt_review'));
    await eventually(() =>
      expect(running.path()).toBe(`/app/${WORK}/calendar?date=2026-06-24&sheet=evt_review`),
    );
  });

  it('opens a series that mentions it on the occurrence core named for it', async () => {
    const occurrence = new Date(2026, 5, 23, 10, 30);
    const bySeries: Mention = {
      ...BY_EVENT,
      source: {
        ...(BY_EVENT.source as Extract<Mention['source'], { type: 'event' }>),
        id: 'evt_1on1' as EventId,
        title: 'Mitchell / Jesse 1:1',
        startAt: occurrence,
        originalStart: occurrence,
      },
    };
    const { app: running } = app(`/app/${WORK}/notes/${NOTE}`, { [NOTE]: [bySeries] });
    await eventually(() => expect(pill()?.textContent).toBe('1 mention'));
    click(pill());
    await eventually(() => expect(rowOf('evt_1on1')).not.toBeNull());
    click(rowOf('evt_1on1'));
    await eventually(() =>
      expect(running.path()).toBe(
        `/app/${WORK}/calendar?date=2026-06-23&sheet=evt_1on1&originalStart=${encodeURIComponent(occurrence.toISOString())}`,
      ),
    );
  });

  it('opens its tasks in a popover from their pill, with New', async () => {
    app(`/app/${WORK}/notes/${NOTE}`);
    const tasks = () => document.querySelector<HTMLElement>('[data-testid="note-tasks-pill"]');
    await eventually(() => expect(tasks()?.textContent).toBe('0/1'));
    // nothing under the editor
    expect(document.querySelector('[data-testid="note-tasks"]')).toBeNull();
    click(tasks());
    await eventually(() =>
      expect(document.querySelector('[data-testid="note-tasks"]')?.textContent).toContain(
        'Implement PKCE flow',
      ),
    );
    expect(byText(popup()!, 'button', 'Link')).toBeNull();
    expect(byText(popup()!, 'button', 'New')).not.toBeNull();
  });
});

describe('a project page', () => {
  const section = () => document.querySelector<HTMLElement>('[data-testid="mentions-section"]');

  it('shows what mentions it as a section under the description', async () => {
    app(`/app/${WORK}/projects/${PROJECT}`, { [PROJECT]: [BY_NOTE, BY_TASK, BY_EVENT] });
    await eventually(() => expect(section()?.textContent).toContain('Mentioned in'));
    expect(section()!.textContent).toContain('3');
    // not a pill under the name too
    expect(pill()).toBeNull();
  });
});

describe('a task sheet', () => {
  const section = () => document.querySelector<HTMLElement>('[data-testid="mentions-section"]');
  const sheetPill = () =>
    document.querySelector<HTMLElement>('[data-testid="task-sheet"] [data-testid="mentions-pill"]');

  it('shows what mentions it as its page does: a pill ending its links, opening the list', async () => {
    app(`/app/${WORK}/notes/${NOTE}?sheet=${TASK}`, { [TASK]: [BY_NOTE, BY_TASK] });
    await eventually(() => expect(sheetPill()?.textContent).toBe('2 mentions'));
    expect(sheetPill()!.closest('[aria-label="Links"]')).not.toBeNull();
    // no section at the sheet's foot
    expect(section()).toBeNull();
    click(sheetPill());
    await eventually(() => expect(rowOf('tsk_guide')).not.toBeNull());
  });

  it('leaves it out while nothing mentions the task', async () => {
    app(`/app/${WORK}/notes/${NOTE}?sheet=${TASK}`);
    await eventually(() =>
      expect(
        document.querySelector('[data-testid="task-sheet"] textarea[aria-label="Title"]'),
      ).not.toBeNull(),
    );
    expect(sheetPill()).toBeNull();
    expect(section()).toBeNull();
  });
});
