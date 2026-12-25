import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';
import { CoreError, IntegrationAuthError, OAuthUnavailableError } from '../../shared/errors';
import {
  OAUTH_CALLBACK_TIMEOUT_MS,
  OAUTH_OUTCOME_LINGER_MS,
  OAUTH_OUTCOME_TIMEOUT_MS,
} from '../../sync/constants';
import { NOT_COMPLETED } from './outcome';
import { BAD_REQUEST_PAGE, FAILED_PAGE, finishingPage, NOT_FOUND_PAGE } from './pages';
import { SignInOutcome } from './types';

// The temporary HTTP listener the browser is redirected to at the end of an OAuth flow. Bound to
// 127.0.0.1 only, single use, and closed on every way out.
//
// The callback that carries the code is answered at once with the Finishing page, so the browser
// leaves the provider's page. That page asks `<path>/status?t=<token>` how the sign-in ended: a
// long poll, answered once the caller calls finish() (or at once if it already has). The token is
// random per sign-in and only in that page, so nothing else can read the outcome. The listener
// stays up until the page has read it, or for OAUTH_OUTCOME_LINGER_MS after finish(), and says
// "not completed" if finish() doesn't come within OAUTH_OUTCOME_TIMEOUT_MS.

const HOST = '127.0.0.1';

export interface LoopbackOptions {
  ports: number[] | 'any';
  path: string;
  // the state sent in the authorize URL; a callback without it is turned away
  state: string;
  signal: AbortSignal;
  // how long to wait for the callback
  timeoutMs?: number;
  // from the code until finish(), after which the page is told "not completed"
  outcomeTimeoutMs?: number;
  // how long to stay up after finish() for a page that hasn't asked yet
  lingerMs?: number;
}

export interface LoopbackListener {
  // the exact URI that was bound, to send as redirect_uri in both the authorize URL and the exchange
  redirectUri: string;
  // the authorization code; rejects on a provider error, timeout or abort. Settles once; the
  // signal no longer matters once it has.
  code: Promise<string>;
  // tells the Finishing page how the sign-in ended; only the first call counts, and it does
  // nothing before the code arrived
  finish(outcome: SignInOutcome): void;
  // ends the sign-in: before the code, stops listening at once; after it, finishes as not
  // completed unless finish() came first. Safe to call more than once.
  close(): void;
}

export class OAuthCallbackTimeoutError extends CoreError {
  readonly code = 'oauth_callback_timeout';
  constructor(timeoutMs: number) {
    super(`No sign-in arrived from the browser within ${Math.round(timeoutMs / 1000)} seconds`);
    this.name = 'OAuthCallbackTimeoutError';
  }
}

export async function startLoopback(options: LoopbackOptions): Promise<LoopbackListener> {
  const { path, state, signal } = options;
  const timeoutMs = options.timeoutMs ?? OAUTH_CALLBACK_TIMEOUT_MS;
  const outcomeTimeoutMs = options.outcomeTimeoutMs ?? OAUTH_OUTCOME_TIMEOUT_MS;
  const lingerMs = options.lingerMs ?? OAUTH_OUTCOME_LINGER_MS;
  signal.throwIfAborted();

  const server = createServer();
  const port = await listen(server, options.ports);
  const redirectUri = `http://${HOST}:${port}${path}`;
  const statusPath = `${path}/status`;
  const statusToken = randomBytes(24).toString('base64url');

  // waiting: for the callback. finishing: the code came, the caller hasn't said how it ended.
  // finished: the outcome is known, kept for the page. closed: not listening.
  let phase: 'waiting' | 'finishing' | 'finished' | 'closed' = 'waiting';
  let outcome: SignInOutcome | null = null;
  // the page's status requests, held until the outcome is known
  const pending = new Set<ServerResponse>();
  let timer: NodeJS.Timeout | undefined;
  let resolveCode!: (code: string) => void;
  let rejectCode!: (error: unknown) => void;
  const code = new Promise<string>((resolve, reject) => {
    resolveCode = resolve;
    rejectCode = reject;
  });
  // the caller may not be awaiting yet, e.g. while the browser opens; it still sees the rejection
  code.catch(() => undefined);

  // runs `then` after `ms`, replacing the timer running now; never keeps the process alive
  const after = (ms: number, then: () => void) => {
    clearTimeout(timer);
    timer = setTimeout(then, ms);
    timer.unref();
  };

  const shutDown = () => {
    if (phase === 'closed') return;
    phase = 'closed';
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
    for (const res of pending) sendJson(res, outcome ?? NOT_COMPLETED);
    pending.clear();
    // stops accepting and drops idle connections; every response sets Connection: close, so the
    // ones still open end once answered
    server.close();
    server.closeIdleConnections();
  };

  // the callback never brought a code: the code rejects and the listener closes
  const fail = (error: unknown) => {
    if (phase !== 'waiting') return;
    rejectCode(error);
    shutDown();
  };

  const finish = (value: SignInOutcome) => {
    if (phase !== 'finishing') return;
    phase = 'finished';
    outcome = value;
    // a page already waiting gets it now, and that was what the listener stayed up for
    if (pending.size > 0) return shutDown();
    after(lingerMs, shutDown);
  };

  const close = () => {
    if (phase === 'finishing') return finish(NOT_COMPLETED);
    // the page may still ask; the listener closes once it has, or when the linger ends
    if (phase === 'finished') return;
    shutDown();
  };

  const onAbort = () => fail(signal.reason);
  after(timeoutMs, () => fail(new OAuthCallbackTimeoutError(timeoutMs)));
  signal.addEventListener('abort', onAbort, { once: true });
  // an abort between the check above and here would otherwise be missed
  if (signal.aborted) onAbort();

  const answerStatus = (url: URL, res: ServerResponse) => {
    // before the code there is nothing to ask about, and a wrong token isn't the page's
    if (phase === 'waiting' || phase === 'closed' || !matches(url.searchParams.get('t'))) {
      return send(res, 404, NOT_FOUND_PAGE);
    }
    if (outcome !== null) {
      sendJson(res, outcome);
      return shutDown();
    }
    pending.add(res);
    // the tab was closed while it waited
    res.on('close', () => pending.delete(res));
  };

  const matches = (token: string | null) => {
    if (token === null) return false;
    const given = Buffer.from(token);
    const expected = Buffer.from(statusToken);
    return given.length === expected.length && timingSafeEqual(given, expected);
  };

  server.on('request', (req: IncomingMessage, res: ServerResponse) => {
    // the request target comes from whoever connected and can be any string the HTTP parser
    // accepts, e.g. `http://[`; one that is not a URL is answered here instead of throwing
    const url = parseTarget(req.url, redirectUri);
    if (url === null) return send(res, 400, BAD_REQUEST_PAGE);
    if (req.method === 'GET' && url.pathname === statusPath) return answerStatus(url, res);
    if (phase !== 'waiting' || req.method !== 'GET' || url.pathname !== path) {
      return send(res, 404, NOT_FOUND_PAGE);
    }
    // a callback that is not ours, e.g. a stale tab or another local process: turn it away and
    // keep waiting for the real one
    if (url.searchParams.get('state') !== state) {
      return send(res, 400, BAD_REQUEST_PAGE);
    }

    const error = url.searchParams.get('error');
    const value = url.searchParams.get('code');
    if (error !== null || !value) {
      send(res, 200, FAILED_PAGE);
      return fail(
        new IntegrationAuthError(
          error === null
            ? 'The sign-in callback carried no authorization code'
            : `Sign-in was not completed (${error})`,
        ),
      );
    }

    phase = 'finishing';
    signal.removeEventListener('abort', onAbort);
    after(outcomeTimeoutMs, () => finish(NOT_COMPLETED));
    send(res, 200, finishingPage(`${statusPath}?t=${statusToken}`));
    resolveCode(value);
  });
  server.on('error', (error) => {
    if (phase === 'waiting') return fail(error);
    // the code came; the page can't be told, so it sends the user back to the app
    shutDown();
  });

  return { redirectUri, code, finish, close };
}

// tries each fixed port in turn, or asks the OS for a free one; returns the port bound
async function listen(server: Server, ports: number[] | 'any'): Promise<number> {
  const candidates = ports === 'any' ? [0] : ports;
  if (candidates.length === 0) throw new Error('No redirect ports are configured');

  for (const port of candidates) {
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, HOST, () => {
          server.off('error', reject);
          resolve();
        });
      });
      return (server.address() as AddressInfo).port;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EADDRINUSE' && code !== 'EACCES') throw error;
    }
  }
  throw new OAuthUnavailableError(`None of the redirect ports is free: ${candidates.join(', ')}`);
}

function parseTarget(target: string | undefined, base: string): URL | null {
  try {
    return new URL(target ?? '/', base);
  } catch {
    return null;
  }
}

function send(res: ServerResponse, status: number, body: string): void {
  write(res, status, 'text/html; charset=utf-8', body);
}

// the outcome, to the Finishing page's script only: same origin, so no CORS headers
function sendJson(res: ServerResponse, outcome: SignInOutcome): void {
  write(res, 200, 'application/json; charset=utf-8', JSON.stringify(outcome));
}

function write(res: ServerResponse, status: number, type: string, body: string): void {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    // each request on its own connection, so closing the listener leaves none open
    Connection: 'close',
  });
  res.end(body);
}
