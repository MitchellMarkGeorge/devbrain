import nodePath from 'node:path';
import { pathToFileURL } from 'node:url';

// The packaged app's page is served from a custom scheme of its own, not file:// (Electron's
// security checklist, item 18; docs/security/electron.md). The page then has an origin of its own,
// `devbrainapp://app`, which the sender check matches (isAppUrl), and can reach the built renderer's
// files and nothing else on disk: file: needs none of its extra privileges, and the
// grantFileProtocolExtraPrivileges fuse is off (electron-builder.yml). In development the page is
// the Vite server's, and the scheme is not served. These take the few parts of Electron and the
// file system they use, so the tests pass fakes.

/**
 * The scheme. Not `devbrain:`, which names a task, note, project or event in a note's markdown
 * (`ENTITY_URL_PREFIX`, src/common/entity-links.ts).
 */
export const APP_SCHEME = 'devbrainapp';
// the one host it answers for: the page's origin is devbrainapp://app
export const APP_HOST = 'app';

/** The app's page, `devbrainapp://app/`; its route goes in the hash. */
export const APP_PAGE_URL = `${APP_SCHEME}://${APP_HOST}/`;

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

// the part of a protocol request the handler reads (GlobalRequest)
export interface AppRequest {
  url: string;
}

/**
 * Fetches a file: URL: Electron's net.fetch, which reads inside the asar and gives the file its
 * type from its extension, as Chromium does for file://. Main's net.fetch is unaffected by the
 * grantFileProtocolExtraPrivileges fuse, which only limits pages loaded over file://.
 */
export type FetchFile = (fileUrl: string) => Promise<Response>;

/**
 * Answers a request for the app's scheme with the file it names under `root`, and 404 when it
 * names none (outside `root`: resolveAppFile) or the file can't be read (missing).
 */
export function createAppProtocolHandler(
  root: string,
  fetchFile: FetchFile,
  path: PathApi = nodePath,
): (request: AppRequest) => Promise<Response> {
  return async (request) => {
    const file = resolveAppFile(request.url, root, path);
    if (file === null) return notFound();
    try {
      return await fetchFile(pathToFileURL(file).href);
    } catch {
      return notFound();
    }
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
 * Serves the built renderer (`root`, dist/renderer, inside the asar when packaged) on the app's
 * scheme. Call after `ready`, once the scheme is registered as privileged.
 */
export function serveApp(protocol: AppProtocol, root: string, fetchFile: FetchFile): void {
  protocol.handle(APP_SCHEME, createAppProtocolHandler(root, fetchFile));
}
