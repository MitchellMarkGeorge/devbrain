import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  APP_PAGE_URL,
  APP_SCHEME,
  APP_SCHEME_PRIVILEGES,
  createAppProtocolHandler,
  resolveAppFile,
  serveApp,
  type FetchFile,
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

describe('createAppProtocolHandler', () => {
  // net.fetch's stand-in: the file: URL it was given, or a rejection for a missing file
  const files: Record<string, string> = {
    [`file://${ROOT}/index.html`]: '<!doctype html>',
    [`file://${ROOT}/assets/Inter%20Var.woff2`]: 'font',
  };
  const fetchFile: FetchFile = vi.fn(async (url: string) => {
    const text = files[url];
    if (text === undefined) throw new Error('net::ERR_FILE_NOT_FOUND');
    return new Response(text, { headers: { 'Content-Type': 'text/html' } });
  });
  const handle = createAppProtocolHandler(ROOT, fetchFile, path.posix);
  const get = (url: string) => handle({ url });

  it("answers with net.fetch's response for the file's own file: URL", async () => {
    const page = await get(`${APP_PAGE_URL}#/onboarding`);
    expect(page.status).toBe(200);
    expect(page.headers.get('Content-Type')).toBe('text/html');
    expect(await page.text()).toBe('<!doctype html>');
    // decoded, then encoded again for file:
    expect((await get('devbrainapp://app/assets/Inter%20Var.woff2')).status).toBe(200);
  });

  it("is 404 for a file net.fetch can't read", async () => {
    expect((await get('devbrainapp://app/assets/missing.js')).status).toBe(404);
  });

  it('is 404 for a path outside the root, without fetching it', async () => {
    vi.mocked(fetchFile).mockClear();
    expect((await get('devbrainapp://app/..%2f..%2f..%2f..%2f..%2fetc%2fpasswd')).status).toBe(404);
    expect((await get('devbrainapp://evil/index.html')).status).toBe(404);
    expect(fetchFile).not.toHaveBeenCalled();
  });
});

describe('serveApp', () => {
  it("handles the app's scheme, registered with an origin and a secure context", async () => {
    const handle = vi.fn();
    serveApp({ handle }, ROOT, async () => new Response());
    expect(handle).toHaveBeenCalledWith(APP_SCHEME, expect.any(Function));
    expect(APP_SCHEME_PRIVILEGES).toEqual({
      scheme: APP_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true },
    });
    expect(APP_SCHEME).not.toBe('devbrain');
    expect(APP_PAGE_URL).toBe('devbrainapp://app/');
  });
});
