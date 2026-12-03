import { describe, expect, it, vi } from 'vitest';
import { resolveAppFile } from '@main/runtime/app-protocol';

// resolveAppFile on Windows, whose paths take \ as a separator and have drives and shares. CI runs
// on Linux, so node:path is Windows' here (path.win32) for this file alone.
vi.mock('node:path', async () => {
  const { win32 } = await vi.importActual<typeof import('node:path')>('node:path');
  return { ...win32, default: win32 };
});

const ROOT = 'C:\\Program Files\\DevBrain\\resources\\app.asar\\dist\\renderer';

describe('resolveAppFile on Windows', () => {
  it('names a file under the root', () => {
    expect(resolveAppFile('devbrainapp://app/assets/app.js', ROOT)).toBe(`${ROOT}\\assets\\app.js`);
    expect(resolveAppFile('devbrainapp://app/', ROOT)).toBe(`${ROOT}\\index.html`);
  });

  it('refuses \\ separators that climb outside the root', () => {
    for (const url of [
      'devbrainapp://app/..%5c..%5c..%5cWindows%5cwin.ini',
      'devbrainapp://app/..%5C..%5C..%5C..%5C..%5C..%5CWindows%5Cwin.ini',
      'devbrainapp://app/assets%5c..%5c..%5c..%5csecret',
      'devbrainapp://app/..%2f..%2f..%2fWindows%2fwin.ini',
    ]) {
      expect(resolveAppFile(url, ROOT), url).toBeNull();
    }
  });

  it('keeps a drive or a share in the path inside the root', () => {
    for (const url of [
      'devbrainapp://app/C:%5cWindows%5cwin.ini',
      'devbrainapp://app/D:%5csecret',
      'devbrainapp://app/%5c%5cserver%5cshare',
    ]) {
      const file = resolveAppFile(url, ROOT);
      if (file !== null) expect(file.startsWith(`${ROOT}\\`), `${url} → ${file}`).toBe(true);
    }
  });
});
