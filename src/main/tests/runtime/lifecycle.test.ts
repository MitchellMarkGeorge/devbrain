import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { DevBrain } from '@main/core';
import {
  closeBeforeQuit,
  forwardSyncTriggers,
  holdSingleInstance,
  triggerSync,
  WindowFlush,
} from '../../runtime/lifecycle';

// Electron's app and powerMonitor, as plain emitters: the lifecycle only listens and quits.

function quietLogger() {
  return { warn: vi.fn() };
}

// a DevBrain whose open workspace, if any, records the triggers its scheduler gets
function fakeDevBrain() {
  const workspace = (name: string) => ({
    name,
    sync: { trigger: vi.fn<(reason: string) => Promise<void>>(async () => undefined) },
  });
  const brain = { currentWorkspace: null as ReturnType<typeof workspace> | null, workspace };
  return brain;
}

const asDevBrain = (brain: ReturnType<typeof fakeDevBrain>) =>
  brain as unknown as Pick<DevBrain, 'currentWorkspace'>;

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
    const brain = fakeDevBrain();
    expect(() => triggerSync(asDevBrain(brain), 'resume', logger)).not.toThrow();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('forwards window focus and system resume to the open workspace', () => {
    const app = new EventEmitter();
    const powerMonitor = new EventEmitter();
    const brain = fakeDevBrain();
    forwardSyncTriggers({ app, powerMonitor }, asDevBrain(brain), quietLogger());

    // no workspace yet: nothing to sync
    app.emit('browser-window-focus');
    const first = brain.workspace('first');
    brain.currentWorkspace = first;
    app.emit('browser-window-focus');
    powerMonitor.emit('resume');
    expect(first.sync.trigger.mock.calls).toEqual([['focus'], ['resume']]);

    // after a switch, only the workspace open now is asked
    const second = brain.workspace('second');
    brain.currentWorkspace = second;
    app.emit('browser-window-focus');
    expect(first.sync.trigger).toHaveBeenCalledTimes(2);
    expect(second.sync.trigger.mock.calls).toEqual([['focus']]);
  });

  it('logs a trigger that fails, by its error class only', async () => {
    const logger = quietLogger();
    const brain = fakeDevBrain();
    const workspace = brain.workspace('first');
    workspace.sync.trigger.mockRejectedValueOnce(new TypeError('secret detail'));
    brain.currentWorkspace = workspace;

    triggerSync(asDevBrain(brain), 'focus', logger);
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

describe('WindowFlush', () => {
  it('waits for the window to answer the request it was sent', async () => {
    const flushes = new WindowFlush(quietLogger(), 1000);
    const sent: number[] = [];
    let done = false;
    const waiting = flushes
      .flush((requestId) => {
        sent.push(requestId);
        return true;
      })
      .then(() => {
        done = true;
      });
    expect(sent).toHaveLength(1);
    // another request's answer, or one never sent, doesn't end the wait
    flushes.done(sent[0] + 1);
    await Promise.resolve();
    expect(done).toBe(false);

    flushes.done(sent[0]);
    await waiting;
    expect(done).toBe(true);
  });

  it("doesn't wait for a window that is gone", async () => {
    const logger = quietLogger();
    await new WindowFlush(logger, 60_000).flush(() => false);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('stops waiting after the timeout, and logs it', async () => {
    vi.useFakeTimers();
    try {
      const logger = quietLogger();
      const flushes = new WindowFlush(logger, 2000);
      let requestId = 0;
      let done = false;
      void flushes
        .flush((id) => {
          requestId = id;
          return true;
        })
        .then(() => {
          done = true;
        });
      await vi.advanceTimersByTimeAsync(1999);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(done).toBe(true);
      expect(logger.warn).toHaveBeenCalledWith('The window did not save its edits within 2000ms');
      // a late answer is ignored
      expect(() => flushes.done(requestId)).not.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes the workspace only after the window has saved its edits, on quit', async () => {
    const app = new FakeApp();
    const flushes = new WindowFlush(quietLogger(), 60_000);
    const steps: string[] = [];
    let requestId = 0;
    closeBeforeQuit(
      app,
      async () => {
        await flushes.flush((id) => {
          requestId = id;
          steps.push('flush sent');
          return true;
        });
        steps.push('close');
      },
      quietLogger(),
    );

    app.requestQuit();
    await Promise.resolve();
    expect(steps).toEqual(['flush sent']);
    expect(app.quitted).toBe(false);

    flushes.done(requestId);
    await vi.waitFor(() => expect(app.quitted).toBe(true));
    expect(steps).toEqual(['flush sent', 'close']);
  });
});
