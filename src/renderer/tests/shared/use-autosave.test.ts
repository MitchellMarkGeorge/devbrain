// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type FocusEvent } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('@renderer/app/hooks/use-switching-workspace', () => ({
  useSwitchingWorkspace: () => false,
}));

const { useAutosave, flushPendingEdits } = await import('@renderer/shared/hooks/use-autosave');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A body saved as it is typed, and a title saved on blur, as a note's page has them
describe('flushPendingEdits', () => {
  let container: HTMLDivElement;
  let root: Root;
  let schedule: (value: string) => void;
  const saveBody = vi.fn<(value: string) => void>();
  const saveTitle = vi.fn<(value: string) => void>();

  function NotePage() {
    schedule = useAutosave(saveBody, 500).schedule;
    return createElement('h1', {
      contentEditable: true,
      suppressContentEditableWarning: true,
      'data-testid': 'title',
      onBlur: (event: FocusEvent<HTMLHeadingElement>) =>
        saveTitle(event.currentTarget.textContent ?? ''),
    });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    saveBody.mockClear();
    saveTitle.mockClear();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(createElement(NotePage)));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  it('saves an autosave still waiting for its delay at once, and only once', () => {
    act(() => schedule('typed just before quitting'));
    expect(saveBody).not.toHaveBeenCalled();

    act(() => flushPendingEdits());
    expect(saveBody).toHaveBeenCalledExactlyOnceWith('typed just before quitting');

    // the delay that was waiting saves nothing more
    act(() => vi.advanceTimersByTime(1000));
    expect(saveBody).toHaveBeenCalledOnce();
  });

  it('saves a title being edited, which saves on blur', () => {
    const title = container.querySelector<HTMLElement>('[data-testid="title"]')!;
    act(() => {
      title.focus();
      title.textContent = 'Renamed';
    });
    expect(document.activeElement).toBe(title);

    act(() => flushPendingEdits());
    expect(saveTitle).toHaveBeenCalledExactlyOnceWith('Renamed');
    expect(document.activeElement).not.toBe(title);
  });

  it('saves nothing when nothing is waiting', () => {
    act(() => flushPendingEdits());
    expect(saveBody).not.toHaveBeenCalled();
    expect(saveTitle).not.toHaveBeenCalled();
  });

  it('saves on pagehide (a reload), and stops flushing once unmounted', () => {
    act(() => schedule('before reload'));
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(saveBody).toHaveBeenCalledExactlyOnceWith('before reload');

    act(() => schedule('last'));
    act(() => root.unmount());
    // the unmount saved it
    expect(saveBody).toHaveBeenLastCalledWith('last');
    saveBody.mockClear();
    flushPendingEdits();
    expect(saveBody).not.toHaveBeenCalled();
    root = createRoot(container);
  });
});
