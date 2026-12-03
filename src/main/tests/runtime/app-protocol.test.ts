import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  APP_PAGE_URL,
  APP_SCHEME,
  APP_SCHEME_PRIVILEGES,
  createAppProtocolHandler,
  mimeTypeOf,
  resolveAppFile,
  serveApp,
  type ReadFile,
} from '@main/runtime/app-protocol';

// The packaged app's page, served on devbrainapp://app from the built renderer and nothing else
// (docs/security/electron.md, item 18).

const ROOT = '/opt/DevBrain/resources/app.asar/dist/renderer';

describe('resolveAppFile', () => {
  it('names a file under the root, and index.html for /', () => {
    expect(resolveAppFile(APP_PAGE_URL, ROOT)).toBe(`${ROOT}/index.html`);
    expect(resolveAppFile('devbrainapp://app/', ROOT)).toBe(`${ROOT}/index.html`);
    expect(resolveAppFile('devbrainapp://app/assets/index-a1b2.js', ROOT)).toBe(
      `${ROOT}/assets/index-a1b2.js`,
    );
    // the hash and the query are the page's, not the file's
    expect(resolveAppFile(`${APP_PAGE_URL}?x=1#/app/wsp_1/tasks`, ROOT)).toBe(`${ROOT}/index.html`);
    expect(resolveAppFile('devbrainapp://app/assets/Inter%20Var.woff2', ROOT)).toBe(
      `${ROOT}/assets/Inter Var.woff2`,
    );
  });

  it('keeps a .. that stays inside the root', () => {
    expect(resolveAppFile('devbrainapp://app/assets/%2e%2e/index.html', ROOT)).toBe(
      `${ROOT}/index.html`,
    );
  });

  it('refuses a path outside the root, however it is spelled', () => {
    for (const url of [
      'devbrainapp://app/..%2f..%2f..%2f..%2fetc%2fpasswd',
      'devbrainapp://app/..%2F..%2F..%2F..%2F..%2F..%2Fetc%2Fpasswd',
      'devbrainapp://app/assets/..%2f..%2f..%2frenderer-secret',
      'devbrainapp://app/%2e%2e%2f%2e%2e%2fmain/index.js',
      'devbrainapp://app/..%2f',
      'devbrainapp://app/%2fetc%2fpasswd/..%2f..%2f..%2f..%2f..%2f..%2f..%2fetc%2fpasswd',
    ]) {
      const file = resolveAppFile(url, ROOT);
      // either refused or still inside the root: never anywhere else
      if (file !== null) expect(file.startsWith(`${ROOT}/`), `${url} → ${file}`).toBe(true);
    }
    expect(resolveAppFile('devbrainapp://app/..%2f..%2f..%2f..%2fetc%2fpasswd', ROOT)).toBeNull();
    expect(resolveAppFile('devbrainapp://app/..%2f', ROOT)).toBeNull();
    expect(resolveAppFile('devbrainapp://app/%2e%2e%2f%2e%2e%2fmain/index.js', ROOT)).toBeNull();
  });

  it('drops plain .. segments as the URL parser does, so they reach no further than the root', () => {
    expect(resolveAppFile('devbrainapp://app/../../etc/passwd', ROOT)).toBe(`${ROOT}/etc/passwd`);
    expect(resolveAppFile('devbrainapp://app/%2e%2e/%2e%2e/etc/passwd', ROOT)).toBe(
      `${ROOT}/etc/passwd`,
    );
  });

  it('refuses Windows separators, drives and shares outside the root', () => {
    const root = 'C:\\Program Files\\DevBrain\\resources\\app.asar\\dist\\renderer';
    expect(resolveAppFile('devbrainapp://app/assets/app.js', root, path.win32)).toBe(
      `${root}\\assets\\app.js`,
    );
    for (const url of [
      'devbrainapp://app/..%5c..%5c..%5cWindows%5cwin.ini',
      'devbrainapp://app/..%5C..%5C..%5C..%5C..%5C..%5CWindows%5Cwin.ini',
      'devbrainapp://app/assets%5c..%5c..%5c..%5csecret',
    ]) {
      expect(resolveAppFile(url, root, path.win32), url).toBeNull();
    }
    for (const url of [
      'devbrainapp://app/C:%5cWindows%5cwin.ini',
      'devbrainapp://app/%5c%5cserver%5cshare',
    ]) {
      const file = resolveAppFile(url, root, path.win32);
      if (file !== null) expect(file.startsWith(`${root}\\`), `${url} → ${file}`).toBe(true);
    }
  });

  it('refuses another scheme or host, a NUL, a bad escape, and the root itself', () => {
    expect(resolveAppFile('file:///etc/passwd', ROOT)).toBeNull();
    expect(resolveAppFile('devbrainapp://evil/index.html', ROOT)).toBeNull();
    expect(resolveAppFile('app://app/index.html', ROOT)).toBeNull();
    expect(resolveAppFile('devbrain://task/tsk_1', ROOT)).toBeNull();
    expect(resolveAppFile('devbrainapp://app/index.html%00.png', ROOT)).toBeNull();
    expect(resolveAppFile('devbrainapp://app/%E0%A4%A', ROOT)).toBeNull();
    expect(resolveAppFile('devbrainapp://app/.', ROOT)).toBe(`${ROOT}/index.html`);
    expect(resolveAppFile('devbrainapp://app/assets/..', ROOT)).toBe(`${ROOT}/index.html`);
    expect(resolveAppFile('not a url', ROOT)).toBeNull();
  });
});

describe('mimeTypeOf', () => {
  it("gives the page's files their types, and bytes for anything else", () => {
    expect(mimeTypeOf('index.html')).toBe('text/html; charset=utf-8');
    expect(mimeTypeOf('assets/index-a1b2.js')).toBe('text/javascript; charset=utf-8');
    expect(mimeTypeOf('assets/index.CSS')).toBe('text/css; charset=utf-8');
    expect(mimeTypeOf('assets/inter.woff2')).toBe('font/woff2');
    expect(mimeTypeOf('assets/logo.svg')).toBe('image/svg+xml');
    expect(mimeTypeOf('assets/icon.png')).toBe('image/png');
    expect(mimeTypeOf('assets/thing.bin')).toBe('application/octet-stream');
    expect(mimeTypeOf('LICENSE')).toBe('application/octet-stream');
  });
});

describe('createAppProtocolHandler', () => {
  const files: Record<string, string> = {
    [`${ROOT}/index.html`]: '<!doctype html>',
    [`${ROOT}/assets/app.js`]: 'console.log(1)',
  };
  const readFile: ReadFile = vi.fn(async (file: string) => {
    if (file === `${ROOT}/assets`) throw Object.assign(new Error('dir'), { code: 'EISDIR' });
    if (file === `${ROOT}/broken.js`) throw Object.assign(new Error('io'), { code: 'EIO' });
    const text = files[file];
    if (text === undefined) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    return new TextEncoder().encode(text);
  });
  const handle = createAppProtocolHandler(ROOT, readFile, path.posix);
  const get = (url: string, method = 'GET') => handle({ url, method });

  it('serves a file with its type', async () => {
    const page = await get(`${APP_PAGE_URL}#/onboarding`);
    expect(page.status).toBe(200);
    expect(page.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(page.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(await page.text()).toBe('<!doctype html>');
    const script = await get('devbrainapp://app/assets/app.js');
    expect(script.headers.get('Content-Type')).toBe('text/javascript; charset=utf-8');
    expect(await script.text()).toBe('console.log(1)');
  });

  it('answers HEAD with no body', async () => {
    const head = await get('devbrainapp://app/assets/app.js', 'HEAD');
    expect(head.status).toBe(200);
    expect(head.headers.get('Content-Length')).toBe('14');
    expect(await head.text()).toBe('');
  });

  it('is 404 for a missing file or a folder, and 500 for a failed read', async () => {
    expect((await get('devbrainapp://app/assets/missing.js')).status).toBe(404);
    expect((await get('devbrainapp://app/assets')).status).toBe(404);
    expect((await get('devbrainapp://app/broken.js')).status).toBe(500);
  });

  it('is 404 for a path outside the root, without reading it', async () => {
    vi.mocked(readFile).mockClear();
    expect((await get('devbrainapp://app/..%2f..%2f..%2f..%2f..%2fetc%2fpasswd')).status).toBe(404);
    expect((await get('devbrainapp://evil/index.html')).status).toBe(404);
    expect(readFile).not.toHaveBeenCalled();
  });

  it('is 405 for anything but GET and HEAD', async () => {
    const post = await get(APP_PAGE_URL, 'POST');
    expect(post.status).toBe(405);
    expect(post.headers.get('Allow')).toBe('GET, HEAD');
  });
});

describe('serveApp', () => {
  it("handles the app's scheme, registered with an origin and a secure context", async () => {
    const handle = vi.fn();
    serveApp({ handle }, ROOT, async () => new Uint8Array());
    expect(handle).toHaveBeenCalledWith(APP_SCHEME, expect.any(Function));
    expect(APP_SCHEME_PRIVILEGES).toEqual({
      scheme: APP_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true },
    });
    expect(APP_SCHEME).not.toBe('devbrain');
    expect(APP_PAGE_URL).toBe('devbrainapp://app/');
  });
});
