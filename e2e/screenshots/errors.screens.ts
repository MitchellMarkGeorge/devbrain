import path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { test, expect } from '../support/fixtures';
import { REPO_ROOT } from '../support/paths';


// Phase 4 feedback review: each page's loading state next to the loaded page. Not committed.
const OUT = process.env.FB_OUT ?? path.join(REPO_ROOT, 'test-results/feedback');
const ONLY = process.env.FB_ONLY?.split(',');

async function installGate(app: ElectronApplication) {
  await app.evaluate(({ ipcMain }) => {
    const g = globalThis as unknown as { __gate: { re: RegExp; waiters: (() => void)[] } | null; __log: string[] };
    if ((g as unknown as { __installed?: boolean }).__installed) return;
    (g as unknown as { __installed?: boolean }).__installed = true;
    g.__gate = null;
    g.__log = [];
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (e: unknown, r: { path: string; type: string }) => unknown> })._invokeHandlers;
    const original = handlers.get('ipc:call')!;
    handlers.set('ipc:call', async (event, request) => {
      const gate = g.__gate;
      if (gate && request.type === 'query' && gate.re.test(request.path)) {
        g.__log.push(request.path);
        await new Promise<void>((resolve) => gate.waiters.push(resolve));
      }
      return original(event, request);
    });
  });
}
async function hold(app: ElectronApplication, re = '.*') {
  await app.evaluate((_, source) => {
    (globalThis as unknown as { __gate: unknown }).__gate = { re: new RegExp(source), waiters: [] };
    (globalThis as unknown as { __log: string[] }).__log = [];
  }, re);
}
async function release(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(() => {
    const g = globalThis as unknown as { __gate: { waiters: (() => void)[] } | null; __log: string[] };
    const gate = g.__gate;
    g.__gate = null;
    gate?.waiters.forEach((resolve) => resolve());
    return g.__log;
  });
}
async function size(app: ElectronApplication, width: number, height: number) {
  await app.evaluate(({ BrowserWindow }, [w, h]) => {
    BrowserWindow.getAllWindows()[0].setContentSize(w, h);
  }, [width, height]);
}
async function theme(app: ElectronApplication, window: Page, name: 'dark' | 'light') {
  await app.evaluate(({ nativeTheme }, source) => {
    nativeTheme.themeSource = source;
  }, name);
  await window.evaluate((n) => {
    document.documentElement.dataset.theme = n;
  }, name);
}



async function failRead(app: ElectronApplication, re: string) {
  await app.evaluate(({ ipcMain }, source) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (e: unknown, r: { path: string; type: string }) => unknown> })._invokeHandlers;
    const g = globalThis as unknown as { __orig?: (e: unknown, r: unknown) => unknown };
    g.__orig ??= handlers.get('ipc:call')!;
    const original = g.__orig;
    const pattern = new RegExp(source);
    handlers.set('ipc:call', async (event, request) => {
      if (request.type === 'query' && pattern.test(request.path)) {
        return { ok: false, error: { code: 'internal', message: 'The database is locked', data: {} } };
      }
      return original(event, request);
    });
  }, re);
}

test('error captures', async ({ devbrain }) => {
  process.env.TZ = process.env.E2E_TZ ?? 'UTC';
  await devbrain.seed({ dataset: 'showcase', name: 'Acme' });
  const { app, window } = await devbrain.launch();
  await window.getByRole('button', { name: /^Acme Last opened/ }).click();
  await expect(window.getByRole('button', { name: 'Workspace: Acme' })).toBeVisible();
  await size(app, 1440, 1024);
  await theme(app, window, 'dark');
  // a task's page, its task's read failing
  await window.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await window.keyboard.press('g');
  await window.keyboard.press('t');
  await window.waitForTimeout(1500);
  // open the first task, to learn its id from the URL
  await window.getByRole('main').getByRole('row').first().dblclick();
  await window.waitForTimeout(1200);
  const href = await window.evaluate(() => /tsk_[A-Za-z0-9]+/.exec(location.hash)?.[0] ?? null);
  console.log('task', href);
  await window.goBack().catch(() => {});
  await window.waitForTimeout(800);
  await failRead(app, '^tasks\\.get$');
  await window.evaluate((id) => {
    const ws = /#\/app\/([^/?]+)/.exec(location.hash)?.[1];
    location.hash = `#/app/${ws}/tasks/${id}`;
  }, href);
  await window.mouse.move(1439, 1023);
  await window.waitForTimeout(2000);
  await window.screenshot({ path: path.join(OUT, `${process.env.FB_TAG}-task-error.png`) });
});
