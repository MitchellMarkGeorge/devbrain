import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, forwardRef } from 'react';
import { DateTime } from 'luxon';
import type { WorkspaceId } from '@common/ids';
import { addDaysToDateString, todayString } from '@common/dates';
import { event } from '../../fixtures/calendar';
import { FakeMain, workspace } from '../../routing/fake-main';
import { fakeTask, FakeTasks } from '../../routing/fake-tasks';
import { byText, eventually, startApp, stopApps } from '../../routing/harness';

// The sidebar's figures tick inside their own items (implementation plan, "Risks": the sidebar's
// live figures): as the minute clock moves, Calendar's item and the meeting card re-render, and no
// other item of the sidebar does. Every SidebarItem and SidebarUpNext drawn is recorded by its label.

const renders: string[] = [];

vi.mock('@renderer/components', async (importOriginal) => {
  const components = await importOriginal<typeof import('@renderer/components')>();
  const record = <P extends object>(
    Component: React.ComponentType<P>,
    label: (props: P) => string,
  ) =>
    forwardRef<unknown, P>(function Recorded(props, ref) {
      renders.push(label(props as P));
      return createElement(Component as React.ComponentType<P & { ref: unknown }>, {
        ...(props as P),
        ref,
      });
    });
  return {
    ...components,
    SidebarItem: record(components.SidebarItem, (props) => props.children),
    SidebarUpNext: record(components.SidebarUpNext, (props) => `card: ${props.title}`),
  };
});

const WORK = 'wsp_work' as WorkspaceId;
const MINUTE = 60_000;
const at = (hour: number, minute = 0) =>
  DateTime.now().set({ hour, minute, second: 0, millisecond: 0 }).toJSDate();

beforeEach(() => {
  vi.useFakeTimers({ now: at(9, 50), shouldAdvanceTime: true });
});
afterEach(() => {
  stopApps();
  vi.useRealTimers();
});

const count = (label: string) => renders.filter((r) => r === label).length;

describe("the sidebar's figures", () => {
  it('re-render only their own items as the clock ticks', async () => {
    const main = new FakeMain([workspace(WORK, 'Work')], WORK);
    main.taskStores.set(
      WORK,
      new FakeTasks([
        fakeTask('tsk_today', 'Write the guide', {
          dueDate: addDaysToDateString(todayString(), 0),
        }),
      ]),
    );
    main.calendarEvents.push(
      event({
        id: 'evt_standup' as never,
        title: 'Daily standup',
        startAt: at(10),
        endAt: at(10, 15),
        meetingUrl: 'https://meet.example.com/abc',
      }),
    );
    startApp(main, { url: `/app/${WORK}/home` });
    const nav = () => document.querySelector('nav[aria-label="Main"]')!;
    await eventually(() => expect(nav().textContent).toContain('in 10m · 10:00 AM'));
    await eventually(() => expect(byText(nav(), 'a', 'Focus')?.textContent).toBe('Focus1'));
    // settled: then three minutes pass
    await vi.advanceTimersByTimeAsync(2_000);
    renders.length = 0;
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    await eventually(() => expect(nav().textContent).toContain('in 7m · 10:00 AM'));
    // the card and Calendar re-rendered on each tick
    expect(count('card: Daily standup')).toBeGreaterThanOrEqual(3);
    expect(count('Calendar')).toBeGreaterThanOrEqual(3);
    // nothing else in the sidebar did, Focus's figure included
    expect(renders.filter((r) => r !== 'Calendar' && r !== 'card: Daily standup')).toEqual([]);
  });
});
