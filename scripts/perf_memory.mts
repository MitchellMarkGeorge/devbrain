/**
 * Measures what the built app holds in memory over a large workspace: each process's memory, the
 * JavaScript heaps of main and the renderer after a collection, and the page's DOM nodes and
 * listeners, at startup and after repeating what a person does (a tour of every page, a sheet
 * opened and closed, ⌘K, a workspace switch, a list scrolled to its end, the long note).
 * Growth that a repeat adds and never gives back is a leak. docs/performance.md explains the numbers.
 *
 *   npm run seed:large -- --path=.perf --reset
 *   npm run build
 *   npm run perf:memory -- --path=.perf [--json=out.json] [--repeats=10]   # Linux without a display: xvfb-run -a
 *
 * The run creates a second workspace to switch to ("Perf switch"), and changes nothing else.
 */

import path from 'node:path';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (name: string, fallback: string) =>
  argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const ROOT_PATH = path.resolve(REPO_ROOT, opt('path', '.perf'));
const JSON_OUT = opt('json', '');
const REPEATS = Number(opt('repeats', '10'));
const SWITCH_NAME = 'Perf switch';

/* eslint-disable @typescript-eslint/no-explicit-any -- Playwright's types aren't installed with the app */
type App = any;
type Page = any;

const require = createRequire(import.meta.url);

interface Sample {
  name: string;
  /** resident memory of each process, MB */
  mainRssMb: number;
  rendererRssMb: number;
  gpuRssMb: number;
  totalRssMb: number;
  /** JavaScript heap in use after a collection, MB */
  mainHeapMb: number;
  rendererHeapMb: number;
  domNodes: number;
  listeners: number;
}
const samples: Sample[] = [];
const mb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;

async function sample(app: App, cdp: any, name: string): Promise<Sample> {
  // twice: the first collection frees what the second can then let go of (weak refs, detached DOM)
  for (let i = 0; i < 2; i++) {
    await cdp.send('HeapProfiler.collectGarbage');
    await app.evaluate(() => (globalThis as any).gc?.());
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  const heap = await cdp.send('Runtime.getHeapUsage');
  const dom = await cdp.send('Memory.getDOMCounters');
  const main = await app.evaluate(({ app: electronApp }: any) => ({
    heap: process.memoryUsage().heapUsed,
    metrics: electronApp
      .getAppMetrics()
      .map((metric: any) => ({ type: metric.type, kb: metric.memory.workingSetSize })),
  }));
  const rss = (type: string) =>
    mb(
      main.metrics
        .filter((metric: any) => metric.type === type)
        .reduce((total: number, metric: any) => total + metric.kb * 1024, 0),
    );
  const result: Sample = {
    name,
    mainRssMb: rss('Browser'),
    rendererRssMb: rss('Tab'),
    gpuRssMb: rss('GPU'),
    totalRssMb: mb(main.metrics.reduce((total: number, m: any) => total + m.kb * 1024, 0)),
    mainHeapMb: mb(main.heap),
    rendererHeapMb: mb(heap.usedSize),
    domNodes: dom.nodes,
    listeners: dom.jsEventListeners,
  };
  samples.push(result);
  console.log(`${name}: ${JSON.stringify({ ...result, name: undefined })}`);
  return result;
}

const go = (page: Page, to: string) =>
  page.evaluate((url: string) => {
    location.hash = `#${url}`;
  }, to);

// the page shown and main quiet: no splash, and the page's frame drawn
async function visit(page: Page, to: string, waitMs = 350) {
  await go(page, to);
  await page.waitForFunction(
    () =>
      !document.querySelector('[data-testid=splash]') &&
      document.querySelector('[data-testid=page], main') !== null,
    null,
    { timeout: 60_000 },
  );
  await page.waitForTimeout(waitMs);
}

async function main() {
  const { _electron: electron } = await import('playwright-core');
  await fs.stat(path.join(ROOT_PATH, 'workspaces.json')).catch(() => {
    console.error(`No DevBrain folder at ${ROOT_PATH}: npm run seed:large -- --path=… first`);
    process.exit(1);
  });
  const app = await electron.launch({
    executablePath: require('electron') as string,
    // gc() in main and in the page, to measure what is still held
    args: ['.', '--js-flags=--expose-gc'],
    cwd: REPO_ROOT,
    env: { ...process.env, DEV_PATH: ROOT_PATH },
  });
  const page: Page = await app.firstWindow();
  page.setDefaultTimeout(120_000);
  const defineName = 'globalThis.__name = (fn) => fn';
  await page.evaluate(defineName);
  await app.evaluate(defineName);
  const cdp = await page.context().newCDPSession(page);
  // a folder never opened starts on Choose workspace: the run opens the large one itself
  await page.waitForFunction(() => (window as any).ipcBridge !== undefined);

  const ids = await page.evaluate(async (switchName: string) => {
    const bridge = (window as any).ipcBridge;
    const call = async (route: string, input: unknown, type = 'query') => {
      const result = await bridge.invoke({ path: route, type, input });
      if (!result.ok) throw new Error(`${route}: ${JSON.stringify(result.error)}`);
      return result.data;
    };
    const listed = await call('workspaces.list', undefined);
    const workspaces = (Array.isArray(listed) ? listed : listed.items) as any[];
    const large = workspaces.find((ws) => ws.name !== switchName)!;
    const other =
      workspaces.find((ws) => ws.name === switchName) ??
      (await call('workspaces.create', { name: switchName, color: '#22c55e' }, 'mutation'));
    return { large: large.id as string, other: other.id as string };
  }, SWITCH_NAME);
  const W = `/app/${ids.large}`;
  await visit(page, `${W}/home`, 3_000);

  const found = await page.evaluate(async () => {
    const bridge = (window as any).ipcBridge;
    // the workspace of the page shown, as the app's own calls name it
    const workspaceId = /^#\/app\/([^/?]+)/.exec(location.hash)?.[1] ?? null;
    const call = async (route: string, input: unknown) => {
      const result = await bridge.invoke({ path: route, type: 'query', input, workspaceId });
      if (!result.ok) throw new Error(`${route}: ${JSON.stringify(result.error)}`);
      return result.data;
    };
    const [long] = await call('search.search', {
      query: 'Engineering handbook',
      entityType: ['note'],
      limit: 1,
    });
    const tasks = (
      await call('tasks.list', { sort: { sortBy: 'priority', direction: 'desc' }, limit: 30 })
    ).items;
    const notes = (await call('notes.list', { limit: 30 })).items;
    const projects = (await call('projects.list', { limit: 5 })).items;
    return {
      longNote: long?.entity.id as string | undefined,
      tasks: tasks.map((task: any) => task.id) as string[],
      notes: notes.map((note: any) => note.id).filter((id: string) => id !== long?.entity.id),
      project: projects[0].id as string,
    };
  });

  await sample(app, cdp, 'Startup, idle on Home');

  // every page once, then again and again: what a tour adds after the first is growth
  const tour = async (round: number) => {
    const task = found.tasks[round % found.tasks.length];
    const note = found.notes[round % found.notes.length];
    for (const to of [
      `${W}/home`,
      `${W}/focus`,
      `${W}/tasks`,
      `${W}/tasks?view=group&group_by=project`,
      `${W}/tasks?view=board`,
      `${W}/tasks/${task}`,
      `${W}/notes`,
      `${W}/notes?view=card`,
      `${W}/notes/${note}`,
      `${W}/projects`,
      `${W}/projects/${found.project}`,
      `${W}/calendar?view=month`,
      `${W}/calendar?view=week`,
      `${W}/trash`,
      `${W}/settings/general`,
      `${W}/home`,
    ]) {
      await visit(page, to);
    }
  };
  await tour(0);
  await sample(app, cdp, 'After a tour of every page');
  for (let round = 1; round <= REPEATS; round++) await tour(round);
  await sample(app, cdp, `After ${REPEATS} more tours`);
  for (let round = 1; round <= REPEATS; round++) await tour(round);
  await sample(app, cdp, `After ${REPEATS} more tours again (the same items)`);

  // a task's sheet beside the list, opened and closed
  await visit(page, `${W}/tasks`);
  const sheets = async () => {
    for (let i = 0; i < REPEATS * 3; i++) {
      await visit(page, `${W}/tasks?sheet=${found.tasks[i % found.tasks.length]}`, 250);
      await visit(page, `${W}/tasks`, 150);
    }
  };
  await sheets();
  await sample(app, cdp, `Tasks, after ${REPEATS * 3} sheets opened and closed`);
  await sheets();
  await sample(app, cdp, `Tasks, after ${REPEATS * 3} more (the same tasks)`);

  // ⌘K, typed in and closed
  const search = async () => {
    for (let i = 0; i < REPEATS * 2; i++) {
      await page.keyboard.press('Control+K');
      // not waitForSelector: the element handle it returns would keep the closed dialog alive
      await page.waitForFunction(() => document.querySelector('[role=dialog] input') !== null);
      await page.keyboard.type(['design', 'standup', 'api docs', 'migrate'][i % 4], { delay: 30 });
      await page.waitForTimeout(350);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
    }
  };
  await search();
  await sample(app, cdp, `After ${REPEATS * 2} searches in ⌘K`);
  await search();
  await sample(app, cdp, `After ${REPEATS * 2} more`);

  // the workspace switched away and back
  const switches = async () => {
    for (let i = 0; i < REPEATS; i++) {
      await visit(page, `/app/${ids.other}/tasks`, 900);
      await visit(page, `${W}/tasks`, 900);
    }
  };
  await switches();
  await sample(app, cdp, `After ${REPEATS} workspace switches there and back`);
  await switches();
  await sample(app, cdp, `After ${REPEATS} more`);

  // the tasks list scrolled to its end, then left
  {
    await visit(page, `${W}/tasks`);
    let last = '';
    for (let same = 0; same <= 5; ) {
      const now: string = await page.evaluate(() => {
        const grid = document.querySelector('[role=grid]')!;
        grid.scrollTop = grid.scrollHeight;
        return `${grid.getAttribute('aria-rowcount')}:${grid.scrollHeight}`;
      });
      await page.waitForTimeout(120);
      if (now === last) same++;
      else {
        same = 0;
        last = now;
      }
    }
    await sample(app, cdp, `Tasks list scrolled to its end (${last.split(':')[0]} rows)`);
    await visit(page, `${W}/home`, 1_000);
    await sample(app, cdp, 'Home, having left that list');
  }

  if (found.longNote) {
    await visit(page, `${W}/notes/${found.longNote}`, 500);
    await page.waitForFunction(
      () => (document.querySelector('.tiptap')?.textContent ?? '').length > 100_000,
    );
    await page.waitForTimeout(1_500);
    await sample(app, cdp, 'The long note open');
    await visit(page, `${W}/home`, 1_500);
    await sample(app, cdp, 'Home, having left the long note');
    for (let i = 0; i < 3; i++) {
      await visit(page, `${W}/notes/${found.longNote}`, 500);
      await page.waitForFunction(
        () => (document.querySelector('.tiptap')?.textContent ?? '').length > 100_000,
      );
      await visit(page, `${W}/home`, 1_000);
    }
    await sample(app, cdp, 'Home, after the long note three more times');
  }

  await app.close();
  if (JSON_OUT) await fs.writeFile(JSON_OUT, JSON.stringify(samples, null, 1));
}

main().catch((error) => {
  console.error(error);
  if (JSON_OUT) fs.writeFile(JSON_OUT, JSON.stringify(samples, null, 1));
  process.exit(1);
});
