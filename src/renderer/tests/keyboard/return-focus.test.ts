import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachReturnFocus } from '@renderer/keyboard/return-focus';

// The ring itself is the browser's, which e2e/flows/keyboard-focus.spec.ts checks. Here, `ring` is
// what the browser would say, and a quiet return is a focus call with `focusVisible: false`.

let ring = false;
let stop: () => void;
const quiet = vi.fn();

function button(parent: HTMLElement = document.body) {
  const element = document.createElement('button');
  const focus = element.focus.bind(element);
  vi.spyOn(element, 'matches').mockImplementation(
    (selector: string) => selector === ':focus-visible' && ring,
  );
  element.focus = (options) => {
    if (options?.focusVisible === false) {
      ring = false;
      quiet(element);
    }
    focus(options);
  };
  parent.append(element);
  return element;
}

function popup() {
  const portal = document.createElement('div');
  portal.setAttribute('data-base-ui-portal', '');
  document.body.append(portal);
  return button(portal);
}

const key = (name: string) =>
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));

/** `trigger` focused, then the popup, then closed by `by`: focus let go, and given back ringed */
function openAndClose(trigger: HTMLElement, inside: HTMLElement, by = 'Escape') {
  trigger.focus();
  inside.focus();
  key(by);
  ring = true;
  inside.blur();
  trigger.focus();
}

beforeEach(() => {
  ring = false;
  stop = attachReturnFocus(window);
});
afterEach(() => {
  stop();
  quiet.mockClear();
  document.body.replaceChildren();
});

describe('focus given back by a popup', () => {
  it('is quiet on an element that was clicked, and the page hears no focus of its own', () => {
    const trigger = button();
    const heard: string[] = [];
    trigger.addEventListener('blur', () => heard.push('blur'));
    openAndClose(trigger, popup());
    expect(quiet).toHaveBeenCalledExactlyOnceWith(trigger);
    expect(document.activeElement).toBe(trigger);
    // only its real one, as the popup took focus
    expect(heard).toEqual(['blur']);
  });

  it('keeps the ring of an element reached with the keyboard', () => {
    ring = true;
    openAndClose(button(), popup());
    expect(quiet).not.toHaveBeenCalled();
  });

  it('leaves Tab out of a popup, and a key that moves focus after it closed, their ring', () => {
    const trigger = button();
    openAndClose(trigger, popup(), 'Tab');
    expect(quiet).not.toHaveBeenCalled();

    ring = false;
    const inside = popup();
    trigger.blur();
    trigger.focus();
    inside.focus();
    inside.blur();
    key('j');
    ring = true;
    trigger.focus();
    expect(quiet).not.toHaveBeenCalled();
  });
});
