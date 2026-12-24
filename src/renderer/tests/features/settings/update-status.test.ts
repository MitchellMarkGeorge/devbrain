import { describe, expect, it } from 'vitest';
import type { UpdateProgress, UpdateState } from '@common/types';
import { updateStatusLine } from '@renderer/features/settings/lib/update-status';

const state = (progress: UpdateProgress, mode: UpdateState['mode'] = 'install'): UpdateState => ({
  currentVersion: '1.0.0',
  mode,
  progress,
  checkedAt: null,
});

describe('updateStatusLine', () => {
  it('offers a check and says nothing before the first one', () => {
    expect(updateStatusLine(state({ status: 'idle' }), null)).toEqual({
      text: null,
      action: { kind: 'check', label: 'Check for updates' },
    });
  });

  it('says when it last checked', () => {
    expect(updateStatusLine(state({ status: 'upToDate' }), '10:42').text).toBe(
      'Up to date. Last checked 10:42.',
    );
  });

  it('disables the check while one runs or an update downloads', () => {
    expect(updateStatusLine(state({ status: 'checking' }), null).action?.disabled).toBe(true);
    const downloading = updateStatusLine(
      state({ status: 'downloading', version: '1.1.0', percent: 42 }),
      null,
    );
    expect(downloading.text).toBe('Downloading 1.1.0… 42%');
    expect(downloading.action?.disabled).toBe(true);
  });

  it('offers a restart once the update is ready', () => {
    expect(updateStatusLine(state({ status: 'ready', version: '1.1.0' }), null).action).toEqual({
      kind: 'install',
      label: 'Restart to update',
    });
  });

  it('sends a copy that doesn’t install its own to the download page', () => {
    const line = updateStatusLine(state({ status: 'available', version: '1.1.0' }, 'notify'), null);
    expect(line.action?.kind).toBe('download');
  });

  it('offers the download when an update couldn’t be installed, and a retry otherwise', () => {
    const failed = (reason: 'offline' | 'error', version: string | null) =>
      updateStatusLine(state({ status: 'failed', reason, version }), null).action?.kind;
    expect(failed('error', '1.1.0')).toBe('download');
    expect(failed('error', null)).toBe('check');
    expect(failed('offline', null)).toBe('check');
  });

  it('has no button in a development build', () => {
    expect(updateStatusLine(state({ status: 'idle' }, 'none'), null).action).toBeNull();
  });
});
