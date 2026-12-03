import nodePath from 'node:path';

// The packaged app's page is served from a custom scheme of its own, not file:// (Electron's
// security checklist, item 18; docs/security/electron.md). The page then has an origin of its own,
// `app://devbrain`, which the sender check matches (isAppUrl), and can reach the built renderer's
// files and nothing else on disk: file: needs none of its extra privileges, and the
// grantFileProtocolExtraPrivileges fuse is off (electron-builder.yml). In development the page is
// the Vite server's, and the scheme is not served. These take the few parts of Electron and the
// file system they use, so the tests pass fakes.

/**
 * The scheme. Not `devbrain:`, which names a task, note, project or event in a note's markdown
 * (`ENTITY_URL_PREFIX`, src/common/entity-links.ts).
 */
export const APP_SCHEME = 'app';
// the one host it answers for: the page's origin is app://devbrain
export const APP_HOST = 'devbrain';

/** The app's page, `app://devbrain/index.html`; its route goes in the hash. */
export const APP_PAGE_URL = `${APP_SCHEME}://${APP_HOST}/index.html`;

/**
 * What the scheme may do, registered before `ready` (protocol.registerSchemesAsPrivileged).
 * Standard, so relative URLs resolve and the page has an origin, which its Content-Security-Policy's
 * 'self' means; secure, as https is, so secure-context APIs (the clipboard) work; fetch() and V8's
 * code cache, as for file://. Nothing else: no bypassing the CSP, no service workers.
 */
export const APP_SCHEME_PRIVILEGES = {
  scheme: APP_SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true },
} as const;

// The types the page's files have (vite/renderer.config.ts emits them). Anything else is served
// as bytes, and never sniffed into something it isn't.
const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
};

/** The Content-Type a file is served with, from its extension. */
export function mimeTypeOf(file: string): string {
  return MIME_TYPES[nodePath.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

// the parts of node:path resolveAppFile uses: path.posix and path.win32 both fit, for the tests
type PathApi = Pick<typeof nodePath, 'resolve' | 'relative' | 'isAbsolute' | 'sep'>;

/**
 * The file under `root` that an app: URL names, or null when it names none: another scheme or
 * host, a path that doesn't decode, or one that resolves outside `root` (`..`, encoded as %2e%2e
 * or with %2f or %5c for its slashes, or an absolute path). The URL parser already drops plain `..`
 * segments; the containment check is what catches every other spelling. `/` is index.html.
 */
export function resolveAppFile(url: string, root: string, path: PathApi = nodePath): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${APP_SCHEME}:` || parsed.host !== APP_HOST) return null;
  let relative: string;
  try {
    relative = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  if (relative.includes('\0')) return null;
  if (relative === '/' || relative === '') relative = '/index.html';
  const base = path.resolve(root);
  const file = path.resolve(base, `.${relative}`);
  const inside = path.relative(base, file);
  if (
    inside === '' ||
    inside === '..' ||
    inside.startsWith(`..${path.sep}`) ||
    path.isAbsolute(inside)
  ) {
    return null;
  }
  return file;
}

// the parts of a protocol request the handler reads (GlobalRequest)
export interface AppRequest {
  url: string;
  method: string;
}

/** Reads a file whole; rejects with a Node error (its `code`) when it can't. */
export type ReadFile = (file: string) => Promise<Uint8Array>;

// a read that failed because there is no such file to serve, rather than a fault
const NOT_FOUND_CODES: ReadonlySet<string> = new Set(['ENOENT', 'ENOTDIR', 'EISDIR']);

/**
 * Answers a request for the app's scheme: the file it names under `root` with its type, 404 when
 * it names none (outside `root`, or missing), and 405 for anything but GET and HEAD. A read that
 * fails otherwise is a 500.
 */
export function createAppProtocolHandler(
  root: string,
  readFile: ReadFile,
  path: PathApi = nodePath,
): (request: AppRequest) => Promise<Response> {
  return async (request) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    const file = resolveAppFile(request.url, root, path);
    if (file === null) return notFound();
    let body: Uint8Array;
    try {
      body = await readFile(file);
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (typeof code === 'string' && NOT_FOUND_CODES.has(code)) return notFound();
      return new Response(null, { status: 500 });
    }
    return new Response(
      request.method === 'HEAD' ? null : (body as ConstructorParameters<typeof Response>[0]),
      {
        status: 200,
        headers: {
          'Content-Type': mimeTypeOf(file),
          'Content-Length': String(body.byteLength),
          'X-Content-Type-Options': 'nosniff',
        },
      },
    );
  };
}

function notFound(): Response {
  return new Response(null, { status: 404 });
}

// the part of Electron's protocol module serveApp uses
export interface AppProtocol {
  handle(scheme: string, handler: (request: AppRequest) => Promise<Response>): void;
}

/**
 * Serves the built renderer (`root`, dist/renderer: in the packaged app, inside the asar, which
 * Electron's fs reads) on the app's scheme. Call after `ready`, once the scheme is registered as
 * privileged.
 */
export function serveApp(protocol: AppProtocol, root: string, readFile: ReadFile): void {
  protocol.handle(APP_SCHEME, createAppProtocolHandler(root, readFile));
}
