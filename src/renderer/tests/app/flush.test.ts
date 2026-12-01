import { describe, expect, it, vi } from 'vitest';
import type { AppEvents } from '@common/events';
import { answerFlushRequests } from '@renderer/app/flush';
import type { EventClient } from '@renderer/ipc/events';
import { createInFlight } from '@renderer/ipc/in-flight';

// an event client main pushes to by hand
function fakeEvents() {
  const listeners = new Map<string, (payload: never) => void>();
  const events: EventClient<AppEvents> = {
    on(name, listener) {
      listeners.set(name, listener as (payload: never) => void);
      return () => listeners.delete(name);
    },
  };
  const push = <K extends keyof AppEvents>(name: K, payload: AppEvents[K]) =>
    (listeners.get(name) as ((payload: AppEvents[K]) => void) | undefined)?.(payload);
  return { events, push, listeners };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('answerFlushRequests', () => {
  it('sends the pending edits, waits for their saves, then answers main', async () => {
    const { events, push } = fakeEvents();
    const inFlight = createInFlight();
    const save = deferred();
    const steps: string[] = [];
    const answer = vi.fn(async (requestId: number) => {
      steps.push(`answer ${requestId}`);
    });
    answerFlushRequests({
      events,
      flushEdits: () => {
        steps.push('flush');
        inFlight.track(save.promise.then(() => steps.push('saved')));
      },
      savesSettled: () => inFlight.settled(),
      answer,
    });

    push('app.flush', { requestId: 4 });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(steps).toEqual(['flush']);
    expect(answer).not.toHaveBeenCalled();

    save.resolve();
    await vi.waitFor(() => expect(answer).toHaveBeenCalledWith(4));
    expect(steps).toEqual(['flush', 'saved', 'answer 4']);
  });

  it('answers after the timeout when a save is never answered', async () => {
    const { events, push } = fakeEvents();
    const inFlight = createInFlight();
    const answer = vi.fn(async () => {});
    answerFlushRequests({
      events,
      flushEdits: () => inFlight.track(new Promise(() => {})),
      savesSettled: () => inFlight.settled(),
      answer,
      timeoutMs: 30,
    });

    push('app.flush', { requestId: 1 });
    await vi.waitFor(() => expect(answer).toHaveBeenCalledWith(1));
  });

  it('still answers when flushing an edit throws', async () => {
    const { events, push } = fakeEvents();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const answer = vi.fn(async () => {});
    answerFlushRequests({
      events,
      flushEdits: () => {
        throw new Error('boom');
      },
      savesSettled: async () => {},
      answer,
    });
    push('app.flush', { requestId: 2 });
    await vi.waitFor(() => expect(answer).toHaveBeenCalledWith(2));
    error.mockRestore();
  });

  it('stops answering once unsubscribed', () => {
    const { events, listeners } = fakeEvents();
    const stop = answerFlushRequests({
      events,
      flushEdits: () => {},
      savesSettled: async () => {},
      answer: async () => {},
    });
    expect(listeners.has('app.flush')).toBe(true);
    stop();
    expect(listeners.has('app.flush')).toBe(false);
  });
});

describe('createInFlight', () => {
  it('settles once every call has, including one sent meanwhile, and never rejects', async () => {
    const inFlight = createInFlight();
    const first = deferred();
    const second = deferred();
    inFlight.track(first.promise);
    expect(inFlight.size).toBe(1);
    let settled = false;
    void inFlight.settled().then(() => {
      settled = true;
    });
    inFlight.track(second.promise.then(() => Promise.reject(new Error('refused'))));
    first.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);
    second.resolve();
    await vi.waitFor(() => expect(settled).toBe(true));
    expect(inFlight.size).toBe(0);
  });
});
