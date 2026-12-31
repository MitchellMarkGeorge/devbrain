import { afterEach, describe, expect, it } from 'vitest';
import type { WorkspaceId } from '@common/ids';
import { FakeMain, workspace } from './fake-main';
import { eventually, startApp, stopApps } from './harness';

// A clicked reminder (`reminder.open`, sent by main once it has shown the window): the window
// opens what it is about in its sheet on the calendar, as Home opens a meeting.

const WORK = 'wsp_work' as WorkspaceId;
const HOME = 'wsp_home' as WorkspaceId;

afterEach(() => stopApps());

async function onWorkHome() {
  const main = new FakeMain([workspace(WORK, 'Work'), workspace(HOME, 'Home')], WORK);
  const app = startApp(main, { url: `/app/${WORK}/home` });
  await eventually(() => expect(app.text()).toContain('Work recents.list'));
  return { main, app };
}

const search = (app: { path(): string }) => new URL(app.path(), 'http://x').searchParams;
const pathname = (app: { path(): string }) => new URL(app.path(), 'http://x').pathname;
const start = new Date(2026, 11, 2, 9, 30);

describe('reminder.open', () => {
  it("opens a meeting of a series in the calendar's sheet, on its day", async () => {
    const { main, app } = await onWorkHome();
    main.push('reminder.open', {
      workspaceId: WORK,
      target: { id: 'evt_daily', startAt: start.toISOString(), originalStart: start.toISOString() },
    });

    await eventually(() => expect(pathname(app)).toBe(`/app/${WORK}/calendar`));
    expect(search(app).get('sheet')).toBe('evt_daily');
    expect(search(app).get('date')).toBe('2026-12-02');
    expect(new Date(search(app).get('originalStart')!)).toEqual(start);
  });

  it("opens scheduled time in its task's sheet beside the week", async () => {
    const { main, app } = await onWorkHome();
    main.push('reminder.open', {
      workspaceId: WORK,
      target: { id: 'tbk_1', startAt: start.toISOString(), originalStart: null },
    });

    await eventually(() => expect(search(app).get('sheet')).toBe('tbk_1'));
    expect(search(app).get('view')).toBe('week');
  });

  it('opens the calendar for a reminder about several', async () => {
    const { main, app } = await onWorkHome();
    main.push('reminder.open', { workspaceId: WORK, target: null });

    await eventually(() => expect(pathname(app)).toBe(`/app/${WORK}/calendar`));
    expect(search(app).get('sheet')).toBeNull();
  });

  it('drops a reminder of another workspace', async () => {
    const { main, app } = await onWorkHome();
    main.push('reminder.open', {
      workspaceId: HOME,
      target: { id: 'evt_daily', startAt: start.toISOString(), originalStart: null },
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(app.path()).toBe(`/app/${WORK}/home`);
  });
});
