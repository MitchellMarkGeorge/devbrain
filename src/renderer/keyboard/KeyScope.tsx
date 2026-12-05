import { forwardRef, useRef, type CSSProperties } from 'react';
import { useRender } from '@base-ui/react/use-render';
import { mergeProps } from '@base-ui/react/merge-props';
import type { Command } from './commands';
import { useCommands } from './KeyboardProvider';
import { AMBIENT_ATTRIBUTE, MODAL_ATTRIBUTE, SCOPE_ATTRIBUTE, type Scope } from './scopes';

export interface KeyScopeProps extends useRender.ComponentProps<'div'> {
  name: Scope;
  /** blocks every scope outside it while mounted; on for `dialog` */
  modal?: boolean;
  /**
   * also active while focus is in no key scope at all (on nothing, in the sidebar, on a sheet's
   * buttons): a page's own keys, such as the calendar's or its main list's, which should work
   * wherever focus was left on arriving, without a click into the page first
   */
  ambient?: boolean;
  /**
   * the scope's own commands (a list's keys, `useListCommands`), registered while it is mounted and
   * bound to its element: they run while this scope is active, so each of several lists runs its
   * own, the one focus is in or else the ambient one
   */
  commands?: readonly Command[];
}

const NO_COMMANDS: readonly Command[] = [];

// without `render`, the scope's own element takes no part in layout
const CONTENTS: CSSProperties = { display: 'contents' };

/**
 * Makes its subtree a key scope, active while focus is inside it. Without `render` it draws a
 * `display: contents` div; with one, it marks that element instead:
 * `<KeyScope name="list" render={<div className={styles.list} />}>`.
 *
 * Its ref goes to that element, so a key scope can itself be a `render` target:
 * `<ContextMenuTrigger render={<KeyScope name="list" />}>`.
 *
 * Put a dialog's scope inside its popup (`DialogContent`), as the popup portals out of the page.
 *
 * A region's commands go in `commands`, which binds them to this element:
 * `<KeyScope name="list" ambient commands={useListCommands(list, actions)}>`.
 */
export const KeyScope = forwardRef<HTMLDivElement, KeyScopeProps>(function KeyScope(
  { name, modal = name === 'dialog', ambient = false, commands = NO_COMMANDS, render, ...props },
  ref,
) {
  const element = useRef<HTMLDivElement>(null);
  useCommands(commands, { element });
  return useRender({
    defaultTagName: 'div',
    render,
    ref: [ref, element],
    props: mergeProps<'div'>(
      {
        [SCOPE_ATTRIBUTE]: name,
        [MODAL_ATTRIBUTE]: modal ? '' : undefined,
        [AMBIENT_ATTRIBUTE]: ambient ? '' : undefined,
        style: render ? undefined : CONTENTS,
      } as Record<string, unknown>,
      props,
    ),
  });
});
