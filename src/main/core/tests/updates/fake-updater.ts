import { vi } from 'vitest';
import type { UpdateCheck, Updater } from '../../updates';

export const quietLogger = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });

// A release host the test controls: what a check answers, and a download that reports progress
// and ends when the test says
export function fakeUpdater(
  found: UpdateCheck | null | Error = { version: '1.1.0', available: true },
) {
  let finishDownload: (error?: Error) => void = () => {};
  let report: (percent: number) => void = () => {};
  const updater = {
    found,
    check: vi.fn(async () => {
      if (updater.found instanceof Error) throw updater.found;
      return updater.found;
    }),
    download: vi.fn(
      (onProgress: (percent: number) => void) =>
        new Promise<void>((resolve, reject) => {
          report = onProgress;
          finishDownload = (error) => (error ? reject(error) : resolve());
        }),
    ),
    quitAndInstall: vi.fn(),
    progress: (percent: number) => report(percent),
    finishDownload: async (error?: Error) => {
      finishDownload(error);
      // let the download's continuation run
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
  return updater satisfies Updater;
}
