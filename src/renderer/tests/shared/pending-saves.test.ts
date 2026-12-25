import { describe, expect, it, vi } from 'vitest';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import type { AppEvents } from '@common/events';
import type { EventClient } from '@renderer/ipc/events';
import {
  answerFlushRequests,
  flushPendingSaves,
  registerPendingSave,
} from '@renderer/shared/lib/pending-saves';

// Main asks the window to save what is typed before a quit, a close or a reload (`app.flush`), and
// waits for its answer.

function fakeEvents() {
  const listeners = new Set<(payload: AppEvents['app.flush']) => void>();
  const events: EventClient<AppEvents> = {
    on(name, listener) {
      if (name !== 'app.flush') return () => undefined;
      const flush = listener as (payload: AppEvents['app.flush']) => void;
      listeners.add(flush);
      return () => listeners.delete(flush);
    },
  };
  return { events, ask: (id: number) => listeners.forEach((listener) => listener({ id })) };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}

describe('flushPendingSaves', () => {
  it('runs every save registered, and none taken back; one that throws stops no other', () => {
    const first = vi.fn(() => {
      throw new Error('failed');
    });
    const second = vi.fn();
    const gone = vi.fn();
    const takeBack = [registerPendingSave(first), registerPendingSave(second)];
    registerPendingSave(gone)();

    flushPendingSaves();

    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
    expect(gone).not.toHaveBeenCalled();
    takeBack.forEach((take) => take());
  });
});

describe('answerFlushRequests', () => {
  it('saves what is typed, and answers main once the save has been answered', async () => {
    const queryClient = new QueryClient();
    const saving = deferred();
    const save = new MutationObserver(queryClient, { mutationFn: () => saving.promise });
    const takeBack = registerPendingSave(() => void save.mutate());
    const { events, ask } = fakeEvents();
    const flushed = vi.fn(async () => undefined);
    const stop = answerFlushRequests({ events, queryClient, flushed });

    ask(7);
    await vi.waitFor(() => expect(queryClient.isMutating()).toBe(1));
    expect(flushed).not.toHaveBeenCalled();

    saving.resolve();
    await vi.waitFor(() => expect(flushed).toHaveBeenCalledExactlyOnceWith(7));

    stop();
    takeBack();
  });

  it('leaves the field being typed in, which saves as it is left', async () => {
    const title = document.createElement('input');
    const saved = vi.fn();
    title.addEventListener('blur', saved);
    document.body.append(title);
    title.focus();
    const { events, ask } = fakeEvents();
    const flushed = vi.fn(async () => undefined);
    const stop = answerFlushRequests({ events, queryClient: new QueryClient(), flushed });

    ask(3);

    expect(saved).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(flushed).toHaveBeenCalledExactlyOnceWith(3));
    stop();
    title.remove();
  });

  it('answers at once when nothing is waiting to be saved, and not at all once stopped', async () => {
    const { events, ask } = fakeEvents();
    const flushed = vi.fn(async () => undefined);
    const stop = answerFlushRequests({ events, queryClient: new QueryClient(), flushed });

    ask(1);
    await vi.waitFor(() => expect(flushed).toHaveBeenCalledExactlyOnceWith(1));

    stop();
    ask(2);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(flushed).toHaveBeenCalledTimes(1);
  });
});
