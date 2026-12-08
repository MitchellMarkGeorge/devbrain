import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Runs the end-to-end tests (docs/testing.md): builds the app, then runs Playwright with the
 * arguments given, `npm run e2e -- e2e/flows/tasks.spec.ts --trace on`.
 *
 * - `--no-build` skips the build, for running again against the app just built.
 * - `--website-screenshots` takes the website's screenshots of the app instead of running the tests
 *   (e2e/screenshots, website/README.md): `npm run website:screenshots`.
 * - On Linux without a display (CI, a container), Playwright runs under Xvfb (`xvfb-run`), where
 *   Electron's window can open.
 */
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const skipBuild = args.includes('--no-build');
const screenshots = args.includes('--website-screenshots');
const playwrightArgs = args.filter(
  (arg) => arg !== '--no-build' && arg !== '--website-screenshots',
);

function run(command: string, commandArgs: string[], env = process.env): number {
  const result = spawnSync(command, commandArgs, { cwd: REPO_ROOT, stdio: 'inherit', env });
  if (result.error) {
    console.error(`Could not run ${command}:`, result.error.message);
    return 1;
  }
  return result.status ?? 1;
}

// The screenshots show what a release offers, whatever this checkout's .env holds: a placeholder
// OAuth client for each provider (the build reads the environment over .env), with Google's secret,
// which it needs to offer sign-in, so Integrations names the same ways to sign in. The app captured
// never signs in, so none of it is sent.
const SCREENSHOT_CLIENTS = {
  GOOGLE_CLIENT_ID: 'screenshots',
  GOOGLE_CLIENT_SECRET: 'screenshots',
  LINEAR_CLIENT_ID: 'screenshots',
};

if (!skipBuild) {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const env = screenshots ? { ...SCREENSHOT_CLIENTS, ...process.env } : process.env;
  const code = run(npm, ['run', 'build'], env);
  if (code !== 0) process.exit(code);
}

const playwright = createRequire(import.meta.url).resolve('@playwright/test/cli');
const command = [
  process.execPath,
  playwright,
  'test',
  '--config',
  screenshots ? 'e2e/screenshots/playwright.config.ts' : 'e2e/playwright.config.ts',
  ...playwrightArgs,
];

const needsXvfb = process.platform === 'linux' && !process.env.DISPLAY;
// -a picks a free display number, so two runs side by side don't collide. The screenshots' window
// is 2880x1800 at 2x, larger than Xvfb's default screen
const xvfbArgs = screenshots ? ['-a', '-s', '-screen 0 3200x2000x24'] : ['-a'];
process.exit(
  needsXvfb ? run('xvfb-run', [...xvfbArgs, ...command]) : run(command[0], command.slice(1)),
);
