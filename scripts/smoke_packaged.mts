import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from '@playwright/test';

/**
 * Starts the packaged app (`npm run compile` first) as a user's first run and checks the things
 * only the package can get wrong: `npm run smoke:packaged`. The end-to-end tests cover the app's
 * behaviour, on the built app; this covers the packaging (docs/releasing.md, "Checking a build").
 *
 * - it starts, and its page is served from the app's own scheme, out of the asar;
 * - the page draws in Inter, so the fonts were shipped;
 * - creating a workspace works: the native module loaded from app.asar.unpacked, and the shipped
 *   migrations ran, every one of them;
 * - Settings shows the version in package.json.
 *
 * The packaged app can't be driven as the end-to-end tests drive the built one: its fuses refuse
 * `--inspect`, which Playwright's Electron support needs. So this starts the binary itself with
 * Chromium's remote debugging port and drives the window alone, then reads the folder back.
 * On Linux without a display it needs `xvfb-run`; `--app=<path>` names another binary (an
 * AppImage, an installed copy).
 */
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const VERSION = (
  JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { version: string }
).version;
const MIGRATIONS = path.join(REPO_ROOT, 'src/main/db/migrations');
const START_TIMEOUT_MS = 60_000;

function packagedBinary(): string {
  const named = process.argv.find((arg) => arg.startsWith('--app='));
  if (named) return path.resolve(named.slice('--app='.length));
  const release = path.join(REPO_ROOT, 'release');
  const candidates =
    process.platform === 'darwin'
      ? [`mac-${process.arch}`, 'mac', 'mac-arm64', 'mac-x64'].map((dir) =>
          path.join(release, dir, 'DevBrain.app/Contents/MacOS/DevBrain'),
        )
      : process.platform === 'win32'
        ? [path.join(release, 'win-unpacked/DevBrain.exe')]
        : [path.join(release, 'linux-unpacked/devbrain')];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error(`No packaged app in ${release}: run npm run compile`);
  return found;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
    });
  });
}

async function connect(port: number, child: ChildProcess) {
  const deadline = Date.now() + START_TIMEOUT_MS;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`The app exited with ${child.exitCode}`);
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

async function appWindow(browser: Awaited<ReturnType<typeof connect>>): Promise<Page> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  for (;;) {
    const page = browser.contexts().flatMap((context) => context.pages())[0];
    if (page) return page;
    if (Date.now() > deadline) throw new Error('The app opened no window');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(`Failed: ${message}`);
  console.log(`  ok  ${message}`);
}

const binary = packagedBinary();
const home = mkdtempSync(path.join(os.tmpdir(), 'devbrain-smoke-'));
const folder = path.join(home, 'devbrain');
const port = await freePort();
const log: string[] = [];
console.log(`Starting ${path.relative(REPO_ROOT, binary)}`);
const child = spawn(
  binary,
  [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${path.join(home, 'user-data')}`,
    // Linux without a keyring: safeStorage's fixed key, instead of waiting on a secret service
    ...(process.platform === 'linux' ? ['--password-store=basic'] : []),
    // Chromium refuses to run as root with its sandbox (a container)
    ...(process.platform === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox'] : []),
  ],
  { env: { ...process.env, DEVBRAIN_PATH: folder, TZ: 'UTC' }, stdio: ['ignore', 'pipe', 'pipe'] },
);
child.stdout.on('data', (chunk: Buffer) => log.push(chunk.toString()));
child.stderr.on('data', (chunk: Buffer) => log.push(chunk.toString()));
const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));

let failed = false;
try {
  const browser = await connect(port, child);
  const window = await appWindow(browser);
  window.setDefaultTimeout(30_000);

  await window.getByText('Welcome to DevBrain').waitFor();
  check(window.url().startsWith('devbrainapp://app/'), "the page is served from the app's scheme");
  check(
    await window.evaluate(() =>
      document.fonts.ready.then(() => document.fonts.check('14px Inter Variable')),
    ),
    'the page draws in Inter',
  );

  await window.getByRole('button', { name: 'Create workspace' }).click();
  const form = window.getByRole('form', { name: 'Create workspace' });
  await form.getByRole('textbox', { name: 'Workspace name' }).fill('Smoke');
  await form.getByRole('button', { name: 'Create workspace' }).click();
  // a first workspace shows Get reminders (a test notification) before it opens: skip it
  const home = window.getByRole('heading', { name: 'Welcome to Smoke' });
  const skip = window.getByRole('button', { name: 'Skip for now' });
  await home.or(skip).waitFor();
  if (await skip.isVisible()) await skip.click();
  await home.waitFor();
  check(true, 'a workspace was created and opened');

  const workspaceId = /#\/app\/(wsp_[^/?]+)/.exec(window.url())?.[1];
  check(workspaceId !== undefined, 'the window is on the workspace');
  await window.evaluate((id) => {
    window.location.hash = `#/app/${id}/settings/preferences`;
  }, workspaceId);
  await window.getByText(`Version ${VERSION}`, { exact: true }).waitFor();
  check(true, `Settings shows version ${VERSION}`);

  await browser.close();
  // the window's close quits the app on Windows and Linux; macOS keeps it running, so ask
  child.kill('SIGTERM');
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 15_000))]);
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  await exited;

  // every shipped migration ran: the database holds as many as the repository's journal lists
  const journal = JSON.parse(readFileSync(path.join(MIGRATIONS, 'meta/_journal.json'), 'utf8')) as {
    entries: unknown[];
  };
  const databases = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((file) =>
    /\.(db|sqlite)$/.test(file),
  );
  check(databases.length === 1, 'the workspace has its database');
  const db = new DatabaseSync(path.join(folder, databases[0]), { readOnly: true });
  const applied = db.prepare('SELECT count(*) AS n FROM __drizzle_migrations').get() as {
    n: number;
  };
  db.close();
  check(applied.n === journal.entries.length, `all ${journal.entries.length} migrations ran`);
  console.log('The packaged app works.');
} catch (error) {
  failed = true;
  console.error(error);
  console.error('--- the app printed ---');
  console.error(
    log
      .join('')
      .split('\n')
      .filter((line) => !line.includes('dbus/'))
      .join('\n'),
  );
} finally {
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  await exited;
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(failed ? 1 : 0);
