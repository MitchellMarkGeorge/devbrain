import { WorkspaceClosedError } from './errors';
import { consoleLogger, errorClass, type Logger } from './logger';

/** What a job does. `signal` aborts when the workspace closes, or when the job's key is cancelled. */
export type JobWork<T> = (signal: AbortSignal) => Promise<T>;

// one call's work, from when it is asked for until it settles
interface Job {
  // what `cancel` and `isRunning` find it by; null for one started by `run`
  key: string | null;
  // false while it waits its turn (inOrder)
  started: boolean;
  controller: AbortController;
}

/**
 * The work of one workspace that outlives the call that started it: everything here is waited for
 * before the workspace closes SQLite (docs/core/redesign.md, "Jobs"). The app has one too, never
 * shut down, whose work is opening and closing workspaces (`AppScope.jobs`).
 *
 * - Each job has a signal of its own, so cancelling one leaves the others running. Aborting asks;
 *   it never drops a job. Work that must finish (a token refresh, a save) ignores its signal and is
 *   still waited for.
 * - Work starts in the caller's turn unless it waits for another (`inOrder`), so one started inside
 *   a transaction reads the rows that transaction sees. Work that throws before its first await
 *   rejects like any other.
 * - A job that fails is logged once, by its error's class only, and its error goes to whoever
 *   awaits it. A caller that doesn't care need not catch it: the log line is its report. A job that
 *   rejects with its own signal's reason stopped as it was asked to, which is not logged.
 */
export class Jobs {
  // every job asked for and not settled, waiting ones included
  private readonly jobs = new Set<Job>();
  // the last turn taken for each key of `inOrder`; resolves when it is over, and never rejects
  private readonly turns = new Map<string, Promise<void>>();
  // the job callers of `shared` join, by key
  private readonly flights = new Map<string, Promise<unknown>>();
  // set once `shutdown` is called
  private stopping: Promise<void> | null = null;
  // resolves `stopping`; called when the last job settles
  private stopped: () => void = () => {};

  constructor(private readonly logger: Pick<Logger, 'error'> = consoleLogger) {}

  /** Starts `work` now. `name` labels its failure in the log, so it holds no user data. */
  run<T>(name: string, work: JobWork<T>): Promise<T> {
    return this.start(name, null, work);
  }

  /**
   * Runs `work` once everything asked for earlier with this key has settled. One that fails or is
   * cancelled rejects for its own caller only, and the next still runs: they are separate
   * requests, such as two saves of a note. Work waiting its turn when the workspace closes was
   * accepted, so it still runs, with a signal already aborted: work that can be dropped checks it.
   */
  inOrder<T>(key: string, work: JobWork<T>): Promise<T> {
    const previous = this.turns.get(key);
    // taken before the work starts, so what it asks for with the same key waits for it
    let release!: () => void;
    const turn = new Promise<void>((resolve) => (release = resolve));
    this.turns.set(key, turn);
    const end = () => {
      if (this.turns.get(key) === turn) this.turns.delete(key);
      release();
    };
    const result = this.start(key, key, work, previous);
    result.then(end, end);
    return result;
  }

  /**
   * Starts `work`, or returns the job already running for this key, whose result or error every
   * caller then gets. A key always stands for the same work, so for the same type of result. A
   * cancelled job is not joined, even while it is still settling: the next caller didn't ask for
   * it to stop, so it starts one of its own.
   */
  shared<T>(key: string, work: JobWork<T>): Promise<T> {
    const running = this.flights.get(key);
    if (running) return running as Promise<T>;
    const flight = this.start(key, key, work);
    this.flights.set(key, flight);
    const end = () => {
      if (this.flights.get(key) === flight) this.flights.delete(key);
    };
    flight.then(end, end);
    return flight;
  }

  /**
   * Aborts the work running for `key` (`inOrder` or `shared`) and returns whether there was any.
   * Its signal's reason is an AbortError. Work waiting its turn is left to run: it was not running,
   * and cancelling what is under way says nothing about what was asked for after it.
   */
  cancel(key: string): boolean {
    const running = [...this.jobs].filter((job) => job.started && job.key === key);
    this.flights.delete(key);
    for (const job of running) job.controller.abort();
    return running.length > 0;
  }

  /**
   * Whether work asked for under `key` (`inOrder` or `shared`) has not settled yet, waiting its turn
   * included. A cancelled job counts until it has settled. For work that refuses to start while
   * another is running, where `shared` joins it and `inOrder` waits for it.
   */
  isRunning(key: string): boolean {
    for (const job of this.jobs) if (job.key === key) return true;
    return false;
  }

  /**
   * Aborts every job with a WorkspaceClosedError and resolves once all have settled, however they
   * do; never rejects. From this call on, anything asked for is refused with a WorkspaceClosedError
   * and not logged, by a job still running too, and a shared job is no longer joined. Every caller
   * shares the same promise.
   */
  shutdown(): Promise<void> {
    if (!this.stopping) {
      this.stopping = new Promise((resolve) => (this.stopped = resolve));
      this.flights.clear();
      const reason = new WorkspaceClosedError();
      for (const job of [...this.jobs]) job.controller.abort(reason);
      if (this.jobs.size === 0) this.stopped();
    }
    return this.stopping;
  }

  private start<T>(
    name: string,
    key: string | null,
    work: JobWork<T>,
    after?: Promise<void>,
  ): Promise<T> {
    if (this.stopping) {
      const refused = Promise.reject<T>(new WorkspaceClosedError());
      // handled here for a caller that doesn't await it, as a failure is below
      refused.catch(() => undefined);
      return refused;
    }
    const job: Job = { key, started: false, controller: new AbortController() };
    const { signal } = job.controller;
    const begin = async () => {
      job.started = true;
      return work(signal);
    };
    this.jobs.add(job);
    const result = after ? after.then(begin) : begin();
    // handling the rejection here is what lets a caller leave the promise it gets alone
    result.then(
      () => this.settle(job),
      (error) => {
        this.settle(job);
        if (signal.aborted && error === signal.reason) return;
        this.logger.error(`Job ${name} failed error=${errorClass(error)}`);
      },
    );
    return result;
  }

  private settle(job: Job): void {
    this.jobs.delete(job);
    if (this.jobs.size === 0) this.stopped();
  }
}
