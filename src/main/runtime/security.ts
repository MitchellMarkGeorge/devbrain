// The window's defences, from Electron's security checklist
// (https://www.electronjs.org/docs/latest/tutorial/security) and docs/security/electron.md: the
// app's one page is the only content DevBrain trusts. Nothing else may load in its window, open
// another, reach main over IPC or be granted a permission. These take the few parts of Electron
// they use, so the tests pass fakes.

/**
 * Whether `url` is the app's own page (`appUrl`), whatever its route: the hash and the query are
 * the renderer's. The packaged app's page is a file, matched by its path; in development it is the
 * Vite server, matched by its origin. Anything that doesn't parse is not the app.
 */
export function isAppUrl(url: string | null | undefined, appUrl: string): boolean {
  if (!url) return false;
  let candidate: URL;
  let app: URL;
  try {
    candidate = new URL(url);
    app = new URL(appUrl);
  } catch {
    return false;
  }
  if (candidate.protocol !== app.protocol) return false;
  if (app.protocol === 'file:') {
    return candidate.host === app.host && filePath(candidate) === filePath(app);
  }
  return candidate.origin === app.origin;
}

// A file URL's path, decoded, so Chromium's encoding and Node's (pathToFileURL) compare equal. A
// Windows path is compared without case, as Windows does, since the drive letter's case differs.
function filePath(url: URL): string {
  const decoded = decodeURIComponent(url.pathname);
  return /^\/[a-z]:\//i.test(decoded) ? decoded.toLowerCase() : decoded;
}

// the parts of an IPC event the sender check reads (IpcMainEvent, IpcMainInvokeEvent)
export interface IpcSenderEvent {
  senderFrame: { url: string; parent: unknown } | null;
}

/**
 * Whether an IPC message comes from the app's page: its top frame, still on the app's URL. A frame
 * that has since navigated or gone has no `senderFrame`, and is refused too. Every IPC handler in
 * main checks this first (attachRouter, attachInitialLoadContext).
 */
export function isAppSender(event: IpcSenderEvent, appUrl: string): boolean {
  const frame = event.senderFrame;
  return frame !== null && frame.parent === null && isAppUrl(frame.url, appUrl);
}

// The one permission the page uses: writing text to the clipboard (navigator.clipboard.writeText,
// the "Copy as Markdown" commands). Reading the clipboard, notifications, the camera, location,
// opening other apps' links and every other permission are refused.
const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set(['clipboard-sanitized-write']);

// the parts of a Session restrictPermissions sets
export interface PermissionSession {
  setPermissionRequestHandler(
    handler:
      | ((
          webContents: unknown,
          permission: string,
          callback: (granted: boolean) => void,
          details: { requestingUrl?: string },
        ) => void)
      | null,
  ): void;
  setPermissionCheckHandler(
    handler:
      | ((
          webContents: { getURL(): string } | null,
          permission: string,
          requestingOrigin: string,
          details: { requestingUrl?: string },
        ) => boolean)
      | null,
  ): void;
}

/**
 * Grants the app's page the permissions it uses and refuses everything else. Electron grants every
 * permission by default; a page that isn't the app's (which the window's other defences already
 * keep out) gets none.
 */
export function restrictPermissions(session: PermissionSession, appUrl: string): void {
  session.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    callback(ALLOWED_PERMISSIONS.has(permission) && isAppUrl(details.requestingUrl, appUrl));
  });
  session.setPermissionCheckHandler((webContents, permission, _origin, details) => {
    const url = details.requestingUrl ?? webContents?.getURL();
    return ALLOWED_PERMISSIONS.has(permission) && isAppUrl(url, appUrl);
  });
}

// the parts of a WebContents hardenWebContents sets
export interface HardenableWebContents {
  getURL(): string;
  setWindowOpenHandler(handler: () => { action: 'deny' }): void;
  on(
    event: 'will-navigate',
    listener: (event: { url: string; preventDefault(): void }) => void,
  ): void;
  on(event: 'will-attach-webview', listener: (event: { preventDefault(): void }) => void): void;
}

/**
 * Keeps a web contents on the app's page (docs/security/untrusted-content.md): a link that escapes
 * the renderer's rules can't open a window, load another page inside DevBrain, or
 * attach a <webview>. Links open in the browser through workspace.openUrl only. The app routes
 * within its page, which is no navigation; reloading it (as Vite does in development) is the one
 * navigation allowed. Applied to every web contents the app makes (app's `web-contents-created`),
 * so a new window or frame gets it without having to remember to.
 */
export function hardenWebContents(contents: HardenableWebContents): void {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => {
    if (event.url !== contents.getURL()) event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
}
