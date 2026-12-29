import { spawnSync } from 'node:child_process';
import path from 'node:path';
import electronPath from 'electron';
import { developmentIdentity } from './lib/signing-identities.mts';

/**
 * Signs the Electron that `npm run dev` starts, on macOS: `npm run sign:dev` (docs/releasing.md,
 * "Signing the development app"). macOS refuses some things to an app no developer has signed,
 * such as notifications.
 *
 * It uses the keychain's Apple Development certificate, or its Developer ID Application one. The
 * signature is on the copy in node_modules, so run it again once Electron is reinstalled.
 */
if (process.platform !== 'darwin') fail('sign:dev is for macOS: nothing needs signing here.');

const listed = run('security', ['find-identity', '-v', '-p', 'codesigning']);
const identity = developmentIdentity(listed.stdout);
if (identity === null) {
  fail(
    'No certificate to sign with. In Xcode, open Settings › Accounts › Manage Certificates…, ' +
      'click + and choose Apple Development. Then run this again.',
  );
}

// In Node, `electron` exports the path to its binary, though its types describe the app's API
const binary = electronPath as unknown as string;
// Electron.app/Contents/MacOS/Electron, up to Electron.app: the whole app is signed
const app = path.resolve(binary, '..', '..', '..');
console.log(`Signing ${path.relative(process.cwd(), app)} as "${identity.name}"`);
// --deep for its helpers and frameworks too. No hardened runtime: only a release needs it, and it
// would need entitlements
run('codesign', ['--force', '--deep', '--sign', identity.hash, app]);
run('codesign', ['--verify', '--deep', '--strict', app]);
console.log('Signed. Quit DevBrain if npm run dev is running, and start it again.');

function run(command: string, args: string[]) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.status !== 0) {
    fail(`${command} failed: ${result.error?.message ?? result.stderr.trim()}`);
  }
  return result;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
