/**
 * `promise`, or the signal's reason once it aborts, whichever comes first. The promise runs on: this
 * only stops the caller waiting, for work that is shared or that may not heed a signal. What it
 * settles with after an abort is dropped, a rejection included.
 */
export function untilAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
}
