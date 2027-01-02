import { connect } from 'node:net';
import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  LoopbackListener,
  OAuthCallbackTimeoutError,
  startLoopback,
} from '../../../integrations/oauth/loopback';
import { IntegrationAuthError } from '../../../shared/errors';
import {
  finishingStatusUrl,
  freePorts,
  isListening,
  occupyPort,
  portOf,
  readStatus,
} from './fake-auth-server';

const STATE = 'state-123';

describe('OAuth — loopback listener', () => {
  const opened: LoopbackListener[] = [];

  async function start(overrides: Partial<Parameters<typeof startLoopback>[0]> = {}) {
    const listener = await startLoopback({
      ports: 'any',
      path: '/callback',
      state: STATE,
      signal: new AbortController().signal,
      ...overrides,
    });
    opened.push(listener);
    return listener;
  }

  function callback(listener: LoopbackListener, query: string) {
    return fetch(`${listener.redirectUri}?${query}`);
  }

  // sends a request exactly as given, which fetch would refuse to build; resolves with the raw response
  function rawRequest(listener: LoopbackListener, target: string) {
    return new Promise<string>((resolve, reject) => {
      const socket = connect(portOf(listener.redirectUri), '127.0.0.1');
      let response = '';
      socket.setEncoding('utf8');
      socket.on('data', (chunk) => (response += chunk));
      socket.on('end', () => resolve(response));
      socket.on('error', reject);
      socket.write(`GET ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`);
    });
  }

  afterEach(() => {
    // a listener past the code ends as not completed and closes once its linger is up
    for (const listener of opened.splice(0)) listener.close();
  });

  it('binds 127.0.0.1 and returns the exact redirect URI', async () => {
    const listener = await start();
    expect(listener.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
    expect(await isListening(portOf(listener.redirectUri))).toBe(true);
  });

  // the callback with the code, as the browser makes it: the Finishing page, and its status URL
  async function arrive(listener: LoopbackListener, code = 'the-code') {
    const response = await callback(listener, `code=${code}&state=${STATE}`);
    const page = await response.text();
    return { response, page, statusUrl: finishingStatusUrl(page, response.url) };
  }

  // whether a promise is still pending after the listener has had a moment
  async function isPending(promise: Promise<unknown>) {
    const marker = Symbol('pending');
    const result = await Promise.race([
      promise.then(
        () => null,
        () => null,
      ),
      new Promise((resolve) => setTimeout(() => resolve(marker), 50)),
    ]);
    return result === marker;
  }

  it('answers the callback with the Finishing page at once, before finish', async () => {
    const listener = await start();
    const { response, page } = await arrive(listener);
    expect(await listener.code).toBe('the-code');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    // its heading says nothing of how the sign-in ended until the page asks
    expect(page).toContain('<h1 id="title">Finishing the connection…</h1>');
    // still listening, for the page to ask how it ended
    expect(await isListening(portOf(listener.redirectUri))).toBe(true);
  });

  it('holds the status request until finish, then answers with the outcome and closes', async () => {
    const listener = await start();
    const { statusUrl } = await arrive(listener);
    const status = fetch(statusUrl);
    expect(await isPending(status)).toBe(true);

    const outcome = { ok: false as const, title: 'Wrong account', message: 'Sign in as <ada>.' };
    listener.finish(outcome);
    const response = await status;
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/^application\/json/);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(await response.json()).toEqual(outcome);
    // the page has read it, so the listener has nothing left to do
    await vi.waitFor(async () =>
      expect(await isListening(portOf(listener.redirectUri))).toBe(false),
    );
  });

  it('answers at once when finish came before the page asked, then closes', async () => {
    const listener = await start();
    const { statusUrl } = await arrive(listener);
    listener.finish({ ok: true });
    // only the first finish counts
    listener.finish({ ok: false, title: 'Later', message: 'Ignored.' });
    expect(await readStatus(statusUrl)).toEqual({ ok: true });
    await vi.waitFor(async () =>
      expect(await isListening(portOf(listener.redirectUri))).toBe(false),
    );
  });

  it('stays up for a while after finish for a page that has not asked, then closes', async () => {
    const listener = await start({ lingerMs: 100 });
    await arrive(listener);
    listener.finish({ ok: true });
    expect(await isListening(portOf(listener.redirectUri))).toBe(true);
    await vi.waitFor(async () =>
      expect(await isListening(portOf(listener.redirectUri))).toBe(false),
    );
  });

  it('answers "not completed" and closes when finish never comes', async () => {
    const listener = await start({ outcomeTimeoutMs: 50 });
    const { statusUrl } = await arrive(listener);
    expect(await readStatus(statusUrl)).toEqual({
      ok: false,
      title: 'Sign-in not completed',
      message: 'You can close this tab and try again from DevBrain.',
    });
    await vi.waitFor(async () =>
      expect(await isListening(portOf(listener.redirectUri))).toBe(false),
    );
  });

  it('answers "not completed" when closed before finish, and finish then does nothing', async () => {
    const listener = await start();
    const { statusUrl } = await arrive(listener);
    const status = readStatus(statusUrl);
    await isPending(status);
    listener.close();
    listener.finish({ ok: true });
    expect(await status).toMatchObject({ ok: false, title: 'Sign-in not completed' });
  });

  it('answers 404 to a wrong or missing token, and keeps the outcome for the page', async () => {
    const listener = await start();
    const { statusUrl } = await arrive(listener);
    const url = new URL(statusUrl);
    const token = url.searchParams.get('t')!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);

    // one character off; a token that ends in "x" already must not get its own back, which the
    // listener would hold as the page's request
    url.searchParams.set('t', `${token.slice(0, -1)}${token.endsWith('x') ? 'y' : 'x'}`);
    expect((await fetch(url)).status).toBe(404);
    url.searchParams.set('t', token.slice(1));
    expect((await fetch(url)).status).toBe(404);
    url.searchParams.delete('t');
    expect((await fetch(url)).status).toBe(404);

    listener.finish({ ok: true });
    expect(await readStatus(statusUrl)).toEqual({ ok: true });
  });

  it('answers 404 to a status request before the code arrived', async () => {
    const listener = await start();
    const origin = new URL(listener.redirectUri).origin;
    expect((await fetch(`${origin}/callback/status`)).status).toBe(404);
    expect((await fetch(`${origin}/callback/status?t=anything`)).status).toBe(404);
    expect(await isListening(portOf(listener.redirectUri))).toBe(true);
  });

  it('gives each sign-in its own status token', async () => {
    const first = await start();
    const second = await start();
    const a = new URL((await arrive(first)).statusUrl).searchParams.get('t');
    const b = new URL((await arrive(second)).statusUrl).searchParams.get('t');
    expect(a).not.toBe(b);
  });

  it('turns away a wrong or missing state and keeps waiting for the real callback', async () => {
    const listener = await start();
    expect((await callback(listener, 'code=forged&state=wrong')).status).toBe(400);
    expect((await callback(listener, 'code=forged')).status).toBe(400);
    expect(await isListening(portOf(listener.redirectUri))).toBe(true);

    await arrive(listener, 'real');
    expect(await listener.code).toBe('real');
  });

  it('answers 400 to a request target that is not a valid URL, and keeps waiting', async () => {
    const listener = await start();
    expect(await rawRequest(listener, 'http://[')).toMatch(/^HTTP\/1\.1 400 /);
    expect(await rawRequest(listener, '//[/callback')).toMatch(/^HTTP\/1\.1 400 /);
    expect(await isListening(portOf(listener.redirectUri))).toBe(true);

    await arrive(listener, 'real');
    expect(await listener.code).toBe('real');
  });

  it('answers 404 to any other path or method, and keeps waiting', async () => {
    const listener = await start();
    const origin = new URL(listener.redirectUri).origin;
    expect((await fetch(`${origin}/favicon.ico`)).status).toBe(404);
    expect((await fetch(`${origin}/callback/extra?state=${STATE}`)).status).toBe(404);
    expect((await fetch(listener.redirectUri, { method: 'POST' })).status).toBe(404);
    expect(await isListening(portOf(listener.redirectUri))).toBe(true);
  });

  it('answers 404 to a second callback once the code arrived', async () => {
    const listener = await start();
    await arrive(listener, 'first');
    expect(await listener.code).toBe('first');
    expect((await callback(listener, `code=second&state=${STATE}`)).status).toBe(404);
    expect(await listener.code).toBe('first');
  });

  it('rejects with IntegrationAuthError when the provider reports an error, and closes', async () => {
    const listener = await start();
    const response = await callback(listener, `error=access_denied&state=${STATE}`);
    expect(await response.text()).toContain('Sign-in not completed');
    await expect(listener.code).rejects.toThrow(IntegrationAuthError);
    await expect(listener.code).rejects.toThrow('access_denied');
    expect(await isListening(portOf(listener.redirectUri))).toBe(false);
  });

  it('times out and closes when no callback arrives', async () => {
    const listener = await start({ timeoutMs: 50 });
    await expect(listener.code).rejects.toThrow(OAuthCallbackTimeoutError);
    expect(await isListening(portOf(listener.redirectUri))).toBe(false);
  });

  it('stops on abort and closes', async () => {
    const controller = new AbortController();
    const listener = await start({ signal: controller.signal });
    controller.abort();
    await expect(listener.code).rejects.toThrow(expect.objectContaining({ name: 'AbortError' }));
    expect(await isListening(portOf(listener.redirectUri))).toBe(false);
  });

  it('does not start when the signal is already aborted', async () => {
    const [port] = await freePorts(1);
    const controller = new AbortController();
    controller.abort();
    await expect(start({ ports: [port], signal: controller.signal })).rejects.toThrow(
      expect.objectContaining({ name: 'AbortError' }),
    );
    expect(await isListening(port)).toBe(false);
  });

  it('closes on request, and closing twice is harmless', async () => {
    const listener = await start();
    listener.close();
    listener.close();
    expect(await isListening(portOf(listener.redirectUri))).toBe(false);
  });

  it('falls through to the next fixed port when the first is busy', async () => {
    const busy = await occupyPort();
    try {
      const [free] = await freePorts(1);
      const listener = await start({ ports: [busy.port, free] });
      expect(listener.redirectUri).toBe(`http://127.0.0.1:${free}/callback`);
      await arrive(listener, 'c');
      expect(await listener.code).toBe('c');
    } finally {
      await busy.close();
    }
  });

  it('fails when every fixed port is busy', async () => {
    const busy = await occupyPort();
    try {
      await expect(start({ ports: [busy.port] })).rejects.toMatchObject({
        code: 'oauth_unavailable',
        message: expect.stringContaining('None of the redirect ports'),
      });
    } finally {
      await busy.close();
    }
  });
});
