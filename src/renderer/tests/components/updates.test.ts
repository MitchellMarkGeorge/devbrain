import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { UpdateRow, type UpdateState } from '@renderer/components/settings/UpdateRow';
import { SidebarFooter, SidebarUpdate } from '@renderer/components/shell/Sidebar';
import { MotionProvider } from '@renderer/components/lib/motion';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The update UI (docs/updates.md): each state of Settings' row offers the one thing to do about it,
// and the sidebar's card can't be pressed twice.

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (element: ReactElement) => act(() => root.render(element));
const button = (name: string) =>
  [...container.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  );
const press = (name: string) => act(() => button(name)!.click());

const version = '1.3.0';

describe('UpdateRow', () => {
  const handlers = {
    onCheck: vi.fn(),
    onDownload: vi.fn(),
    onRestart: vi.fn(),
    onOpenDownloadPage: vi.fn(),
    onOpenReleaseNotes: vi.fn(),
  };
  beforeEach(() => vi.clearAllMocks());
  const row = (state: UpdateState) =>
    render(createElement(UpdateRow, { currentVersion: '1.2.0', state, ...handlers }));

  it.each<[string, UpdateState, string, keyof typeof handlers]>([
    ['idle', { type: 'idle', checkedAt: null }, 'Check for updates', 'onCheck'],
    ['available', { type: 'available', version, install: 'app' }, 'Download', 'onDownload'],
    [
      'available in the browser',
      { type: 'available', version, install: 'browser' },
      'Get the update',
      'onOpenDownloadPage',
    ],
    ['ready', { type: 'ready', version }, 'Restart to update', 'onRestart'],
    ['a failed check', { type: 'failed', step: 'check' }, 'Try again', 'onCheck'],
    ['a failed download', { type: 'failed', step: 'download', version }, 'Try again', 'onDownload'],
    [
      'a failed install',
      { type: 'failed', step: 'install', version },
      'Get the update',
      'onOpenDownloadPage',
    ],
  ])('%s: its button does the next thing', (_name, state, label, handler) => {
    row(state);
    press(label);
    for (const [name, fn] of Object.entries(handlers))
      expect(fn, name).toHaveBeenCalledTimes(name === handler ? 1 : 0);
  });

  it('does nothing when pressed again while checking or restarting', () => {
    row({ type: 'checking' });
    press('Check for updates');
    row({ type: 'restarting', version });
    press('Restart to update');
    expect(handlers.onCheck).not.toHaveBeenCalled();
    expect(handlers.onRestart).not.toHaveBeenCalled();
  });

  it('opens the notes of the new version', () => {
    row({ type: 'ready', version });
    press('What’s new');
    expect(handlers.onOpenReleaseNotes).toHaveBeenCalledWith(version);
  });

  it('keeps the percentage out of what is announced', () => {
    row({ type: 'downloading', version, percent: 45.7 });
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      'Downloading version 1.3.0…',
    );
    expect(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe(
      '45.7',
    );
    expect(container.textContent).toContain('45%');
  });
});

describe('SidebarUpdate', () => {
  const onRestart = vi.fn();
  const onDismiss = vi.fn();
  beforeEach(() => vi.clearAllMocks());
  const card = (restarting: boolean) =>
    render(
      createElement(
        MotionProvider,
        null,
        createElement(SidebarFooter, {
          card: createElement(SidebarUpdate, {
            key: 'update',
            version,
            restarting,
            onRestart,
            onDismiss,
          }),
        }),
      ),
    );

  it('restarts, or is put away', () => {
    card(false);
    press('Restart');
    press('Dismiss');
    expect(onRestart).toHaveBeenCalledOnce();
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('can’t be pressed again, or put away, while restarting', () => {
    card(true);
    press('Restart');
    expect(onRestart).not.toHaveBeenCalled();
    expect(button('Dismiss')).toBeUndefined();
    expect(container.textContent).toContain('Restarting…');
  });
});
