import { describe, expect, it, vi } from 'vitest';
import {
  hardenWebContents,
  isAppSender,
  isAppUrl,
  restrictPermissions,
  type HardenableWebContents,
  type PermissionSession,
} from '@main/runtime/security';

const PACKAGED = 'devbrainapp://app/';
const DEV = 'http://localhost:5173/';

describe('isAppUrl', () => {
  it("takes the packaged page's origin on any route, and no other", () => {
    expect(isAppUrl(`${PACKAGED}#/app/ws_1/tasks`, PACKAGED)).toBe(true);
    expect(isAppUrl(`${PACKAGED}?x=1`, PACKAGED)).toBe(true);
    expect(isAppUrl('devbrainapp://app/index.html', PACKAGED)).toBe(true);
    // another app's scheme of the same host, the page's old one included
    expect(isAppUrl('app://app/', PACKAGED)).toBe(false);
    expect(isAppUrl('app://devbrain/index.html', PACKAGED)).toBe(false);
    expect(isAppUrl('devbrainapp://evil/index.html', PACKAGED)).toBe(false);
    expect(isAppUrl('devbrainapp://app.evil/index.html', PACKAGED)).toBe(false);
    expect(isAppUrl('devbrain://task/tsk_1', PACKAGED)).toBe(false);
  });

  it('refuses every file: URL, the old packaged page included', () => {
    const file =
      'file:///Applications/DevBrain.app/Contents/Resources/app.asar/dist/renderer/index.html';
    expect(isAppUrl(file, PACKAGED)).toBe(false);
    expect(isAppUrl('file:///etc/passwd', PACKAGED)).toBe(false);
    // a file: page is never the app, even given as one: it has no host
    expect(isAppUrl('file:///etc/passwd', file)).toBe(false);
  });

  it("takes the dev server's origin, and no other", () => {
    expect(isAppUrl('http://localhost:5173/#/app/ws_1', DEV)).toBe(true);
    expect(isAppUrl('http://localhost:5174/', DEV)).toBe(false);
    expect(isAppUrl('https://localhost:5173/', DEV)).toBe(false);
    expect(isAppUrl('http://evil.example/', DEV)).toBe(false);
  });

  it('refuses another scheme, and anything that is not a URL', () => {
    expect(isAppUrl('https://evil.example/index.html', PACKAGED)).toBe(false);
    expect(isAppUrl('about:blank', PACKAGED)).toBe(false);
    expect(isAppUrl('not a url', PACKAGED)).toBe(false);
    expect(isAppUrl('', PACKAGED)).toBe(false);
    expect(isAppUrl(undefined, PACKAGED)).toBe(false);
  });
});

describe('isAppSender', () => {
  it("takes the app page's top frame", () => {
    expect(isAppSender({ senderFrame: { url: `${PACKAGED}#/`, parent: null } }, PACKAGED)).toBe(
      true,
    );
  });

  it('refuses a subframe, another page, and a frame that has gone', () => {
    const top = { url: PACKAGED, parent: null };
    expect(isAppSender({ senderFrame: { url: PACKAGED, parent: top } }, PACKAGED)).toBe(false);
    expect(
      isAppSender({ senderFrame: { url: 'https://evil.example/', parent: null } }, PACKAGED),
    ).toBe(false);
    expect(isAppSender({ senderFrame: null }, PACKAGED)).toBe(false);
  });
});

describe('restrictPermissions', () => {
  function handlers() {
    let request: Parameters<PermissionSession['setPermissionRequestHandler']>[0] = null;
    let check: Parameters<PermissionSession['setPermissionCheckHandler']>[0] = null;
    restrictPermissions(
      {
        setPermissionRequestHandler: (handler) => (request = handler),
        setPermissionCheckHandler: (handler) => (check = handler),
      },
      PACKAGED,
    );
    const ask = (permission: string, requestingUrl: string) => {
      const callback = vi.fn();
      request!(null, permission, callback, { requestingUrl });
      return callback.mock.calls[0][0] as boolean;
    };
    const has = (permission: string, url: string, requestingUrl?: string) =>
      check!({ getURL: () => url }, permission, 'devbrainapp://app', { requestingUrl });
    return { ask, has };
  }

  it("grants the app's page clipboard writes", () => {
    const { ask, has } = handlers();
    expect(ask('clipboard-sanitized-write', `${PACKAGED}#/`)).toBe(true);
    expect(has('clipboard-sanitized-write', PACKAGED)).toBe(true);
  });

  it('refuses every other permission, and any to another page', () => {
    const { ask, has } = handlers();
    for (const permission of [
      'clipboard-read',
      'media',
      'geolocation',
      'notifications',
      'openExternal',
    ]) {
      expect(ask(permission, PACKAGED)).toBe(false);
      expect(has(permission, PACKAGED)).toBe(false);
    }
    expect(ask('clipboard-sanitized-write', 'https://evil.example/')).toBe(false);
    expect(has('clipboard-sanitized-write', PACKAGED, 'https://evil.example/')).toBe(false);
  });
});

describe('hardenWebContents', () => {
  function harden(url = PACKAGED) {
    const listeners = new Map<string, (event: { url: string; preventDefault(): void }) => void>();
    let openHandler: (() => { action: string }) | undefined;
    const contents = {
      getURL: () => url,
      setWindowOpenHandler: (handler: () => { action: 'deny' }) => (openHandler = handler),
      on: (name: string, listener: (event: { url: string; preventDefault(): void }) => void) =>
        listeners.set(name, listener),
    } as unknown as HardenableWebContents;
    hardenWebContents(contents);
    const fire = (name: string, target = '') => {
      const preventDefault = vi.fn();
      listeners.get(name)!({ url: target, preventDefault });
      return preventDefault.mock.calls.length > 0;
    };
    return { openWindow: () => openHandler!(), fire };
  }

  it('denies every new window', () => {
    expect(harden().openWindow()).toEqual({ action: 'deny' });
  });

  it('cancels a navigation away from the page, and allows a reload', () => {
    const { fire } = harden();
    expect(fire('will-navigate', 'https://evil.example/')).toBe(true);
    expect(fire('will-navigate', 'file:///etc/passwd')).toBe(true);
    expect(fire('will-navigate', PACKAGED)).toBe(false);
  });

  it('refuses to attach a <webview>', () => {
    expect(harden().fire('will-attach-webview')).toBe(true);
  });
});
