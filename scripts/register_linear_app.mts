/**
 * Opens Linear's "Create OAuth app" page, filled in from DevBrain's manifest
 * (src/main/core/integrations/providers/linear/oauth-app.json), in the default browser.
 * docs/integrations/linear-oauth.md says what to do on that page and after.
 *
 * Usage:
 *   npm run linear:register-app              # print the link and open it
 *   npm run linear:register-app -- --print   # only print it
 *
 * The link creates an application; it does not change one already registered.
 */

import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';

const MANIFEST = new URL(
  '../src/main/core/integrations/providers/linear/oauth-app.json',
  import.meta.url,
);
const CREATE_APP_URL = 'https://linear.app/settings/api/applications/new';

const manifest: unknown = JSON.parse(await readFile(MANIFEST, 'utf8'));
const url = `${CREATE_APP_URL}?manifest=${encodeURIComponent(JSON.stringify(manifest))}`;

console.log(url);
console.log('');
console.log('Sign in to the Linear workspace that should own the application, check the form and');
console.log('create it. Then copy its client ID into .env as LINEAR_CLIENT_ID.');

if (!process.argv.includes('--print')) open(url);

// the platform's own command for opening a link in the default browser
function open(link: string): void {
  const [command, args] =
    process.platform === 'darwin'
      ? ['open', [link]]
      : process.platform === 'win32'
        ? // start's first quoted argument is the window title
          ['cmd', ['/c', 'start', '""', link.replace(/&/g, '^&')]]
        : ['xdg-open', [link]];
  const child = spawn(command, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => console.log('\nCould not open a browser: open the link above yourself.'));
  child.unref();
}
