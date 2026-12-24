import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { dump, load } from 'js-yaml';

/**
 * Tests an update end to end, on Linux: `npm run test:update` (docs/releasing.md, "Testing an
 * update"). It packages the app twice as an AppImage, an older and a newer version, both reading
 * their updates from a server on this machine instead of GitHub; serves the newer one; starts the
 * older; and checks that it finds the update, downloads and verifies it, and that Restart to
 * update replaces the AppImage and starts the new version on the same DevBrain folder.
 *
 * Everything but the release host is as shipped: electron-updater, the update service, the
 * Settings page and the quit. What it can't cover is in docs/releasing.md: the macOS and Windows
 * installers, and their signature checks.
 *
 * `--no-build` reuses dist/ (npm run build). The AppImages run with APPIMAGE_EXTRACT_AND_RUN, so
 * no FUSE is needed (a container). On Linux without a display it needs `xvfb-run`.
 */
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const OLD = '9.0.0';
const NEW = '9.0.1';
const WAIT_MS = 120_000;

if (process.platform !== 'linux') {
  console.error('test:update packages AppImages, so it runs on Linux only.');
  process.exit(1);
}

const run = (command: string, args: string[]) => {
  const result = spawnSync(command, args, { cwd: REPO_ROOT, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed`);
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(`Failed: ${message}`);
  console.log(`  ok  ${message}`);
}
const sha512 = (file: string) => createHash('sha512').update(readFileSync(file)).digest('base64');

const work = mkdtempSync(path.join(os.tmpdir(), 'devbrain-update-'));
let app: ChildProcess | undefined;
const log: string[] = [];
let failed = false;

// the release host: the newer version's files, as GitHub would serve a release's
const served = path.join(work, 'served');
// the ids the app's requests carried: electron-updater's per-copy id, which DevBrain replaces
// with one value for every copy (ANONYMOUS_HEADERS in src/main/runtime/updates/electron.ts)
const stagingIds = new Set<string>();
const server = createServer((request, response) => {
  const stagingId = request.headers['x-user-staging-id'];
  if (typeof stagingId === 'string') stagingIds.add(stagingId);
  const file = path.join(
    served,
    path.basename(decodeURIComponent(request.url ?? '').split('?')[0]),
  );
  if (!existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end();
    return;
  }
  const { size } = statSync(file);
  // electron-updater downloads only the blocks that changed, by byte range
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
  if (range) {
    const start = Number(range[1]);
    const end = range[2] ? Number(range[2]) : size - 1;
    response.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': end - start + 1,
      'Accept-Ranges': 'bytes',
    });
    createReadStream(file, { start, end }).pipe(response);
    return;
  }
  response.writeHead(200, { 'Content-Length': size, 'Accept-Ranges': 'bytes' });
  createReadStream(file).pipe(response);
});

try {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

  if (!process.argv.includes('--no-build')) run('npm', ['run', 'build']);
  // The same app at two versions, each reading its updates from the server above. Stored, not
  // compressed: the test is of the update, and maximum compression takes minutes.
  const config = load(readFileSync(path.join(REPO_ROOT, 'electron-builder.yml'), 'utf8')) as Record<
    string,
    unknown
  >;
  const testConfig = path.join(work, 'electron-builder.yml');
  const packageVersion = (version: string) => {
    const out = path.join(work, version);
    writeFileSync(
      testConfig,
      dump({
        ...config,
        directories: { ...(config.directories as object), output: out },
        extraMetadata: { version },
        compression: 'store',
        publish: { provider: 'generic', url },
      }),
    );
    run('npx', [
      'electron-builder',
      '--config',
      testConfig,
      '--projectDir',
      REPO_ROOT,
      '--linux',
      'AppImage',
      '--publish',
      'never',
    ]);
    return out;
  };
  const oldOut = packageVersion(OLD);
  const newOut = packageVersion(NEW);
  mkdirSync(served);
  for (const file of readdirSync(newOut)) {
    if (/\.(AppImage|yml|blockmap)$/.test(file) && file !== 'builder-debug.yml') {
      copyFileSync(path.join(newOut, file), path.join(served, file));
    }
  }
  const newAppImage = path.join(newOut, `DevBrain-${NEW}-x86_64.AppImage`);

  // the installed copy: the old AppImage where a user keeps one, in a home of its own
  const home = path.join(work, 'home');
  const installed = path.join(home, 'Applications', `DevBrain-${OLD}-x86_64.AppImage`);
  mkdirSync(path.dirname(installed), { recursive: true });
  copyFileSync(path.join(oldOut, path.basename(installed)), installed);
  const env = {
    ...process.env,
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, '.config'),
    XDG_CACHE_HOME: path.join(home, '.cache'),
    DEVBRAIN_PATH: path.join(home, '.devbrain'),
    APPIMAGE_EXTRACT_AND_RUN: '1',
    TMPDIR: path.join(work, 'tmp'),
    PATH: process.env.PATH,
  };
  mkdirSync(env.TMPDIR);
  // As root (a container), Chromium refuses to start with its sandbox, and the relaunched copy
  // takes no arguments from here. The AppImage's own launcher adds --no-sandbox when `unshare`
  // fails (a system without user namespaces), so as root it is given one that does.
  if (process.getuid?.() === 0) {
    const bin = path.join(work, 'bin');
    mkdirSync(bin);
    writeFileSync(path.join(bin, 'unshare'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    env.PATH = `${bin}${path.delimiter}${process.env.PATH ?? ''}`;
  }
  const mainLog = path.join(env.XDG_CONFIG_HOME, 'DevBrain/logs/main.log');
  const readLog = () => (existsSync(mainLog) ? readFileSync(mainLog, 'utf8') : '');

  const port = await new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const found = (probe.address() as AddressInfo).port;
      probe.close(() => resolve(found));
    });
  });
  console.log(`Starting DevBrain ${OLD}`);
  app = spawn(installed, [`--remote-debugging-port=${port}`, '--password-store=basic'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  app.stdout?.on('data', (chunk: Buffer) => log.push(chunk.toString()));
  app.stderr?.on('data', (chunk: Buffer) => log.push(chunk.toString()));
  const exited = new Promise<void>((resolve) => app!.once('exit', () => resolve()));

  const deadline = Date.now() + WAIT_MS;
  let browser;
  for (;;) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
      break;
    } catch (error) {
      if (Date.now() > deadline || app.exitCode !== null) throw error;
      await sleep(250);
    }
  }
  let window = browser.contexts().flatMap((context) => context.pages())[0];
  while (!window) {
    if (Date.now() > deadline) throw new Error('The app opened no window');
    await sleep(250);
    window = browser.contexts().flatMap((context) => context.pages())[0];
  }
  window.setDefaultTimeout(WAIT_MS);

  await window.getByRole('button', { name: 'Create workspace' }).click();
  const form = window.getByRole('form', { name: 'Create workspace' });
  await form.getByRole('textbox', { name: 'Workspace name' }).fill('Updating');
  await form.getByRole('button', { name: 'Create workspace' }).click();
  await window.getByRole('heading', { name: 'Welcome to Updating' }).waitFor();
  const workspaceId = /#\/app\/(wsp_[^/?]+)/.exec(window.url())?.[1];
  await window.evaluate((id) => {
    window.location.hash = `#/app/${id}/settings/preferences`;
  }, workspaceId);
  await window.getByText(`Version ${OLD}`, { exact: true }).waitFor();
  check(true, `the installed copy runs ${OLD}`);

  // by its own schedule, a few seconds after starting, or by the button, whichever is first
  const checkButton = window.getByRole('button', { name: 'Check for updates' });
  if (await checkButton.isEnabled().catch(() => false)) await checkButton.click().catch(() => {});
  await window.getByText(`${NEW} is ready. It installs when you restart or quit.`).waitFor();
  check(true, `it found ${NEW}, downloaded it and verified it`);
  await window.getByText(`DevBrain ${NEW} is ready`).waitFor();
  check(true, 'it said so in a toast');
  check(
    [...stagingIds].join() === '00000000-0000-0000-0000-000000000000',
    'its requests carried nothing that tells this copy from another',
  );

  await window.getByRole('button', { name: 'Restart to update' }).click();
  await Promise.race([exited, sleep(30_000)]);
  check(app.exitCode !== null || app.signalCode !== null, `${OLD} quit`);
  app = undefined;

  const updated = path.join(path.dirname(installed), `DevBrain-${NEW}-x86_64.AppImage`);
  check(existsSync(updated) && !existsSync(installed), 'the AppImage was replaced by the new one');
  check(sha512(updated) === sha512(newAppImage), 'it is the file that was published');

  // the new version starts by itself, on the same folder: its log line names it
  const started = `DevBrain ${NEW} updates=install`;
  const relaunchDeadline = Date.now() + WAIT_MS;
  while (!readLog().includes(started) && Date.now() < relaunchDeadline) await sleep(500);
  check(readLog().includes(started), `${NEW} started by itself`);
  check(
    !/Loading DevBrain failed|WorkspaceTooNew/.test(readLog()),
    'it opened the same DevBrain folder',
  );
  console.log('The update works.');
} catch (error) {
  failed = true;
  console.error(error);
  console.error('--- the app printed ---');
  console.error(
    log
      .join('')
      .split('\n')
      .filter((line) => !line.includes('dbus/') && !line.includes('(ipc)'))
      .join('\n'),
  );
} finally {
  app?.kill('SIGKILL');
  // the relaunched copy, which is no child of this script
  spawnSync('pkill', ['-KILL', '-f', work]);
  server.close();
  await sleep(500);
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
process.exit(failed ? 1 : 0);
