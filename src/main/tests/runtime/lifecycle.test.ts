import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { AppScope } from '@main/core';
import {
  closeBeforeQuit,
  forwardSyncTriggers,
  holdSingleInstance,
  triggerSync,
} from '../../runtime/lifecycle';

// Electron's app and powerMonitor, as plain emitters: the lifecycle only listens and quits.

function quietLogger() {
  return { warn: vi.fn() };
}

// an app whose open workspace, if any, records the triggers its scheduler gets
function fakeApp() {
  const workspace = (name: string) => ({
    name,
    sync: { trigger: vi.fn<(reason: string) => Promise<void>>(async () => undefined) },
  });
  const open = new Map<string, ReturnType<typeof workspace>>();
  // the one open, in place of any before it
  const show = (next: ReturnType<typeof workspace>) => {
    open.clear();
    open.set(next.name, next);
  };
  return { open, workspace, show };
}

const asAppScope = (fake: ReturnType<typeof fakeApp>) => fake as unknown as Pick<AppScope, 'open'>;

class FakeApp extends EventEmitter {
  quit = vi.fn(() => {
    const event = { preventDefault: vi.fn() };
    this.emit('before-quit', event);
    if (!event.preventDefault.mock.calls.length) this.quitted = true;
  });
  quitted = false;

  // what a quit from the user does: before-quit, then the quit unless it was prevented
  requestQuit(): { preventDefault: ReturnType<typeof vi.fn> } {
    const event = { preventDefault: vi.fn() };
    this.emit('before-quit', event);
    if (!event.preventDefault.mock.calls.length) this.quitted = true;
    return event;
  }
}

describe('Lifecycle — sync triggers', () => {
  it('does nothing while no workspace is open', () => {
    const logger = quietLogger();
    const appScope = fakeApp();
    expect(() => triggerSync(asAppScope(appScope), 'resume', logger)).not.toThrow();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('forwards window focus and system resume to the open workspace', () => {
    const app = new EventEmitter();
    const powerMonitor = new EventEmitter();
    const appScope = fakeApp();
    forwardSyncTriggers({ app, powerMonitor }, asAppScope(appScope), quietLogger());

    // no workspace yet: nothing to sync
    app.emit('browser-window-focus');
    const first = appScope.workspace('first');
    appScope.show(first);
    app.emit('browser-window-focus');
    powerMonitor.emit('resume');
    expect(first.sync.trigger.mock.calls).toEqual([['focus'], ['resume']]);

    // after a switch, only the workspace open now is asked
    const second = appScope.workspace('second');
    appScope.show(second);
    app.emit('browser-window-focus');
    expect(first.sync.trigger).toHaveBeenCalledTimes(2);
    expect(second.sync.trigger.mock.calls).toEqual([['focus']]);
  });

  it('logs a trigger that fails, by its error class only', async () => {
    const logger = quietLogger();
    const appScope = fakeApp();
    const workspace = appScope.workspace('first');
    workspace.sync.trigger.mockRejectedValueOnce(new TypeError('secret detail'));
    appScope.show(workspace);

    triggerSync(asAppScope(appScope), 'focus', logger);
    await vi.waitFor(() => expect(logger.warn).toHaveBeenCalledOnce());
    expect(logger.warn.mock.calls[0][0]).toBe('Sync trigger threw reason=focus error=TypeError');
  });
});

describe('Lifecycle — quitting', () => {
  it('holds the quit until DevBrain has closed, then quits', async () => {
    const app = new FakeApp();
    let finishClose!: () => void;
    const close = vi.fn(() => new Promise<void>((resolve) => (finishClose = resolve)));
    closeBeforeQuit(app, close, quietLogger());

    const event = app.requestQuit();
    expect(event.preventDefault).toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
    expect(app.quitted).toBe(false);

    // quitting again while closing waits on the same close
    expect(app.requestQuit().preventDefault).toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
    expect(app.quit).not.toHaveBeenCalled();

    finishClose();
    await vi.waitFor(() => expect(app.quitted).toBe(true));
    expect(app.quit).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it('quits on a later turn when the close settles at once, not inside the before-quit', async () => {
    const app = new FakeApp();
    closeBeforeQuit(app, async () => undefined, quietLogger());

    // Electron runs the microtasks a before-quit listener leaves before the event returns
    app.requestQuit();
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
    expect(app.quit).not.toHaveBeenCalled();

    await vi.waitFor(() => expect(app.quitted).toBe(true));
    expect(app.quit).toHaveBeenCalledOnce();
  });

  it('still quits when closing fails, and logs it', async () => {
    const app = new FakeApp();
    const logger = quietLogger();
    closeBeforeQuit(app, async () => Promise.reject(new RangeError('boom')), logger);

    app.requestQuit();
    await vi.waitFor(() => expect(app.quitted).toBe(true));
    expect(logger.warn).toHaveBeenCalledWith(
      'Closing DevBrain before quitting threw error=RangeError',
    );
  });
});

describe('holdSingleInstance', () => {
  function app(lockHeldElsewhere: boolean) {
    const emitter = new EventEmitter();
    return Object.assign(emitter, {
      requestSingleInstanceLock: vi.fn(() => !lockHeldElsewhere),
      quit: vi.fn(),
    });
  }

  it('runs the first instance, which shows its window when another is launched', () => {
    const first = app(false);
    const showWindow = vi.fn();

    expect(holdSingleInstance(first, showWindow)).toBe(true);
    expect(first.quit).not.toHaveBeenCalled();

    first.emit('second-instance');
    expect(showWindow).toHaveBeenCalledOnce();
  });

  it('quits a later instance at once, without waiting on a launch', () => {
    const second = app(true);
    const showWindow = vi.fn();

    expect(holdSingleInstance(second, showWindow)).toBe(false);
    expect(second.quit).toHaveBeenCalledOnce();
    expect(second.listenerCount('second-instance')).toBe(0);
  });
});
