import { describe, expect, it, vi } from 'vitest';
import { WorkspaceClosedError } from '../../shared/errors';
import { Jobs } from '../../shared/jobs';
import { deferred } from '../utils';

const SECRET = 'ada@example.com';

function createJobs() {
  const logger = { error: vi.fn() };
  return { jobs: new Jobs(logger), logger };
}

// work that stops when asked to, with its signal's reason, as fetch does
function untilAborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

// long enough for everything already able to settle to have done so
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

// whether a promise has settled, without waiting for it
async function isSettled(promise: Promise<unknown>): Promise<boolean> {
  let settled = false;
  promise.then(
    () => (settled = true),
    () => (settled = true),
  );
  await turn();
  return settled;
}

describe('Jobs — run', () => {
  it("starts the work in the caller's turn and returns its result", async () => {
    const { jobs, logger } = createJobs();
    const work = vi.fn(async (signal: AbortSignal) => {
      expect(signal.aborted).toBe(false);
      return 7;
    });

    const result = jobs.run('count', work);

    expect(work).toHaveBeenCalledOnce();
    await expect(result).resolves.toBe(7);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('runs jobs of the same name side by side', () => {
    const { jobs } = createJobs();
    const work = vi.fn(untilAborted);
    jobs.run('build', work);
    jobs.run('build', work);
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('logs a failure by its class only, and rejects with it', async () => {
    const { jobs, logger } = createJobs();
    const failure = new TypeError(`no account ${SECRET}`);

    await expect(jobs.run('build', () => Promise.reject(failure))).rejects.toBe(failure);

    expect(logger.error).toHaveBeenCalledExactlyOnceWith('Job build failed error=TypeError');
  });

  it('rejects when the work throws before it returns a promise', async () => {
    const { jobs, logger } = createJobs();
    const failure = new RangeError('thrown');

    const result = jobs.run('build', () => {
      throw failure;
    });

    await expect(result).rejects.toBe(failure);
    expect(logger.error).toHaveBeenCalledExactlyOnceWith('Job build failed error=RangeError');
  });

  it('leaves no unhandled rejection when nobody awaits a job that fails or is refused', async () => {
    const { jobs, logger } = createJobs();
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const fail = () => Promise.reject(new TypeError());
      jobs.run('run', fail);
      jobs.inOrder('ordered', fail);
      jobs.shared('shared', fail);
      await turn();
      await jobs.shutdown();
      jobs.run('run', fail);
      jobs.inOrder('ordered', fail);
      jobs.shared('shared', fail);
      await turn();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
    expect(unhandled).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledTimes(3);
  });

  it('logs to the console when given no logger', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(new Jobs().run('build', () => Promise.reject('text'))).rejects.toBe('text');
      expect(error).toHaveBeenCalledExactlyOnceWith('Job build failed error=string');
    } finally {
      error.mockRestore();
    }
  });
});

describe('Jobs — inOrder', () => {
  it('runs one at a time for a key, in the order asked', async () => {
    const { jobs } = createJobs();
    const log: string[] = [];
    const gates = [deferred<void>(), deferred<void>(), deferred<void>()];
    const results = gates.map((gate, i) =>
      jobs.inOrder('note:a', async () => {
        log.push(`start ${i}`);
        await gate.promise;
        log.push(`end ${i}`);
        return i;
      }),
    );

    // released last to first: the order asked still holds
    gates[2].resolve();
    gates[1].resolve();
    await turn();
    expect(log).toEqual(['start 0']);

    gates[0].resolve();
    await expect(Promise.all(results)).resolves.toEqual([0, 1, 2]);
    expect(log).toEqual(['start 0', 'end 0', 'start 1', 'end 1', 'start 2', 'end 2']);
  });

  it('starts at once when nothing is running for its key', async () => {
    const { jobs } = createJobs();
    jobs.inOrder('note:a', untilAborted);
    const other = vi.fn(async () => {});
    jobs.inOrder('note:b', other);
    expect(other).toHaveBeenCalledOnce();

    await turn();
    const again = vi.fn(async () => {});
    jobs.inOrder('note:b', again);
    expect(again).toHaveBeenCalledOnce();
  });

  it('runs the next when one fails, whose error only its own caller gets', async () => {
    const { jobs, logger } = createJobs();
    const failure = new TypeError(SECRET);
    const first = jobs.inOrder('note:a', () => Promise.reject(failure));
    const second = jobs.inOrder('note:a', async () => 'saved');

    await expect(first).rejects.toBe(failure);
    await expect(second).resolves.toBe('saved');
    expect(logger.error).toHaveBeenCalledExactlyOnceWith('Job note:a failed error=TypeError');
  });

  it('makes what the work asks for with its own key wait for it', async () => {
    const { jobs } = createJobs();
    const log: string[] = [];
    let nested!: Promise<void>;
    await jobs.inOrder('note:a', async () => {
      nested = jobs.inOrder('note:a', async () => {
        log.push('nested');
      });
      await turn();
      log.push('outer');
    });
    await nested;
    expect(log).toEqual(['outer', 'nested']);
  });
});

describe('Jobs — shared', () => {
  it('gives callers with the same key the one in flight', async () => {
    const { jobs } = createJobs();
    const gate = deferred<string>();
    const work = vi.fn(() => gate.promise);
    const callers = [jobs.shared('refresh:a', work), jobs.shared('refresh:a', work)];
    const other = jobs.shared('refresh:b', async () => 'other');

    gate.resolve('token');

    await expect(Promise.all(callers)).resolves.toEqual(['token', 'token']);
    await expect(other).resolves.toBe('other');
    expect(work).toHaveBeenCalledOnce();
  });

  it('gives every caller its failure, logged once, and starts again after it', async () => {
    const { jobs, logger } = createJobs();
    const failure = new TypeError(SECRET);
    const work = vi.fn(() => Promise.reject(failure));
    const callers = [jobs.shared('refresh:a', work), jobs.shared('refresh:a', work)];

    for (const caller of callers) await expect(caller).rejects.toBe(failure);
    expect(work).toHaveBeenCalledOnce();
    expect(logger.error).toHaveBeenCalledExactlyOnceWith('Job refresh:a failed error=TypeError');

    await expect(jobs.shared('refresh:a', async () => 'token')).resolves.toBe('token');
  });
});

describe('Jobs — cancel', () => {
  it('aborts the work running for the key only, which is not logged as a failure', async () => {
    const { jobs, logger } = createJobs();
    let otherSignal!: AbortSignal;
    jobs.shared('other', (signal) => {
      otherSignal = signal;
      return untilAborted(signal);
    });
    const connect = jobs.shared('connect', untilAborted);

    expect(jobs.cancel('connect')).toBe(true);

    await expect(connect).rejects.toMatchObject({ name: 'AbortError' });
    expect(otherSignal.aborted).toBe(false);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('returns false when nothing is running for the key', async () => {
    const { jobs } = createJobs();
    jobs.run('build', untilAborted);
    await jobs.shared('connect', async () => {});
    expect(jobs.cancel('connect')).toBe(false);
    // a name is not a key
    expect(jobs.cancel('build')).toBe(false);
  });

  it('leaves work waiting its turn to run', async () => {
    const { jobs } = createJobs();
    const first = jobs.inOrder('note:a', untilAborted);
    const second = jobs.inOrder('note:a', async (signal) => signal.aborted);

    expect(jobs.cancel('note:a')).toBe(true);

    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await expect(second).resolves.toBe(false);
  });

  it('starts a new shared job while the cancelled one is still settling', async () => {
    const { jobs } = createJobs();
    const gate = deferred<string>();
    const cancelled = jobs.shared('connect', () => gate.promise);
    jobs.cancel('connect');

    const next = deferred<string>();
    const started = jobs.shared('connect', () => next.promise);
    gate.resolve('late');
    await expect(cancelled).resolves.toBe('late');

    // the old one settling doesn't take the new one's place away
    const joined = jobs.shared('connect', async () => 'third');
    next.resolve('second');
    await expect(Promise.all([started, joined])).resolves.toEqual(['second', 'second']);
  });

  it('logs work that fails some other way once cancelled', async () => {
    const { jobs, logger } = createJobs();
    const gate = deferred<void>();
    const connect = jobs.shared('connect', () => gate.promise);
    jobs.cancel('connect');
    gate.reject(new TypeError(SECRET));
    await expect(connect).rejects.toBeInstanceOf(TypeError);
    expect(logger.error).toHaveBeenCalledExactlyOnceWith('Job connect failed error=TypeError');
  });
});

describe('Jobs — isRunning', () => {
  it('is true from when work is asked for under the key until it settles, however it does', async () => {
    const { jobs } = createJobs();
    expect(jobs.isRunning('connect')).toBe(false);

    const work = deferred<void>();
    const running = jobs.shared('connect', () => work.promise);
    expect(jobs.isRunning('connect')).toBe(true);
    expect(jobs.isRunning('reconnect')).toBe(false);
    work.resolve();
    await running;
    expect(jobs.isRunning('connect')).toBe(false);

    await expect(jobs.shared('connect', () => Promise.reject(new Error('down')))).rejects.toThrow();
    expect(jobs.isRunning('connect')).toBe(false);
  });

  it('counts work waiting its turn', async () => {
    const { jobs } = createJobs();
    const first = deferred<void>();
    const second = deferred<void>();
    const done = jobs.inOrder('note', () => first.promise);
    const waiting = jobs.inOrder('note', () => second.promise);

    first.resolve();
    await done;
    expect(jobs.isRunning('note')).toBe(true);
    second.resolve();
    await waiting;
    expect(jobs.isRunning('note')).toBe(false);
  });

  it('counts cancelled work until it has settled', async () => {
    const { jobs } = createJobs();
    const work = deferred<void>();
    const cancelled = jobs.shared('connect', () => work.promise);
    jobs.cancel('connect');
    expect(jobs.isRunning('connect')).toBe(true);
    work.resolve();
    await cancelled;
    expect(jobs.isRunning('connect')).toBe(false);
  });

  it("knows nothing of a job started by its name, which isn't a key", async () => {
    const { jobs } = createJobs();
    const work = deferred<void>();
    const running = jobs.run('connect', () => work.promise);
    expect(jobs.isRunning('connect')).toBe(false);
    work.resolve();
    await running;
  });
});

describe('Jobs — shutdown', () => {
  it('resolves at once with nothing running, for every call', async () => {
    const { jobs } = createJobs();
    const closing = jobs.shutdown();
    expect(jobs.shutdown()).toBe(closing);
    await expect(closing).resolves.toBeUndefined();
  });

  it('aborts everything running, and resolves without rejecting', async () => {
    const { jobs, logger } = createJobs();
    const running = [
      jobs.run('build', untilAborted),
      jobs.inOrder('note:a', untilAborted),
      jobs.shared('connect', untilAborted),
    ];

    await expect(jobs.shutdown()).resolves.toBeUndefined();

    for (const job of running) await expect(job).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('waits for work that ignores its signal, and for work that then fails', async () => {
    const { jobs, logger } = createJobs();
    const refresh = deferred<string>();
    const build = deferred<void>();
    const refreshed = jobs.shared('refresh:a', () => refresh.promise);
    jobs.run('build', () => build.promise);

    const closing = jobs.shutdown();
    expect(await isSettled(closing)).toBe(false);
    build.reject(new TypeError(SECRET));
    expect(await isSettled(closing)).toBe(false);
    refresh.resolve('token');

    await expect(closing).resolves.toBeUndefined();
    await expect(refreshed).resolves.toBe('token');
    expect(logger.error).toHaveBeenCalledExactlyOnceWith('Job build failed error=TypeError');
  });

  it('still runs work waiting its turn, with its signal aborted', async () => {
    const { jobs } = createJobs();
    const gate = deferred<void>();
    const saved: string[] = [];
    jobs.inOrder('note:a', () => gate.promise);
    // a save ignores the signal; a read that can be dropped checks it
    jobs.inOrder('note:a', async () => {
      await turn();
      saved.push('second');
    });
    const dropped = jobs.inOrder('note:a', async (signal) => {
      signal.throwIfAborted();
      saved.push('third');
    });

    const closing = jobs.shutdown();
    gate.resolve();
    await closing;

    expect(saved).toEqual(['second']);
    await expect(dropped).rejects.toBeInstanceOf(WorkspaceClosedError);
  });

  it('refuses work asked for after it, without starting or logging it', async () => {
    const { jobs, logger } = createJobs();
    const gate = deferred<void>();
    jobs.shared('refresh:a', () => gate.promise);
    const closing = jobs.shutdown();
    const work = vi.fn(async () => {});

    // while it waits, and once it is done; a shared job still running is not joined
    for (const wait of [undefined, closing]) {
      if (wait) gate.resolve();
      await wait;
      for (const refused of [
        jobs.run('build', work),
        jobs.inOrder('note:a', work),
        jobs.shared('refresh:a', work),
      ]) {
        await expect(refused).rejects.toBeInstanceOf(WorkspaceClosedError);
      }
    }
    expect(work).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });
});
