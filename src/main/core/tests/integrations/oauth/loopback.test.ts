import { connect } from 'node:net';
import { describe, it, expect, afterEach } from 'vitest';
import {
  LoopbackListener,
  OAuthCallbackTimeoutError,
  startLoopback,
} from '../../../integrations/oauth/loopback';
import { IntegrationAuthError } from '../../../shared/errors';
import { freePorts, isListening, occupyPort, portOf } from './fake-auth-server';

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
    for (const listener of opened.splice(0)) listener.close();
  });

  it('binds 127.0.0.1 and returns the exact redirect URI', async () => {
    const listener = await start();
    expect(listener.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
    expect(await isListening(portOf(listener.redirectUri))).toBe(true);
  });

  it('takes the code, holds the browser until respond, then shows the signed-in page', async () => {
    const listener = await start();
    let answered = false;
    const response = callback(listener, `code=the-code&state=${STATE}`).then((res) => {
      answered = true;
      return res;
    });
    expect(await listener.code).toBe('the-code');
    expect(await isListening(portOf(listener.redirectUri))).toBe(false);
    // the code has arrived, but the browser waits for how the exchange went
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(answered).toBe(false);

    listener.respond('done');
    expect((await response).status).toBe(200);
    expect(await (await response).text()).toContain('You’re signed in');
  });

  it('shows the not-completed page when the sign-in failed after the code arrived', async () => {
    const listener = await start();
    const response = callback(listener, `code=the-code&state=${STATE}`);
    await listener.code;
    listener.respond('failed');
    const page = await (await response).text();
    expect(page).toContain('Sign-in not completed');
    expect(page).not.toContain('You’re signed in');
  });

  it('answers a held callback as failed when closed without respond', async () => {
    const listener = await start();
    const response = callback(listener, `code=the-code&state=${STATE}`);
    await listener.code;
    listener.close();
    expect(await (await response).text()).toContain('Sign-in not completed');
    // responding after that does nothing
    listener.respond('done');
  });

  it('turns away a wrong or missing state and keeps waiting for the real callback', async () => {
    const listener = await start();
    expect((await callback(listener, 'code=forged&state=wrong')).status).toBe(400);
    expect((await callback(listener, 'code=forged')).status).toBe(400);
    expect(await isListening(portOf(listener.redirectUri))).toBe(true);

    // held until respond or close (afterEach)
    void callback(listener, `code=real&state=${STATE}`);
    expect(await listener.code).toBe('real');
  });

  it('answers 400 to a request target that is not a valid URL, and keeps waiting', async () => {
    const listener = await start();
    expect(await rawRequest(listener, 'http://[')).toMatch(/^HTTP\/1\.1 400 /);
    expect(await rawRequest(listener, '//[/callback')).toMatch(/^HTTP\/1\.1 400 /);
    expect(await isListening(portOf(listener.redirectUri))).toBe(true);

    // held until respond or close (afterEach)
    void callback(listener, `code=real&state=${STATE}`);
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

  it('ignores a second request: the listener is gone once the code arrived', async () => {
    const listener = await start();
    const first = callback(listener, `code=first&state=${STATE}`);
    expect(await listener.code).toBe('first');
    await expect(callback(listener, `code=second&state=${STATE}`)).rejects.toThrow();
    // the second request doesn't drop the first, still held
    listener.respond('done');
    expect((await first).status).toBe(200);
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
      // held until respond or close (afterEach)
      void callback(listener, `code=c&state=${STATE}`);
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
