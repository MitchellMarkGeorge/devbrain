import { forwardRef, type CSSProperties } from 'react';
import { useRender } from '@base-ui/react/use-render';
import { mergeProps } from '@base-ui/react/merge-props';
import { AMBIENT_ATTRIBUTE, MODAL_ATTRIBUTE, SCOPE_ATTRIBUTE, type Scope } from './scopes';

export interface KeyScopeProps extends useRender.ComponentProps<'div'> {
  name: Scope;
  /** blocks every scope outside it while mounted; on for `dialog` */
  modal?: boolean;
  /**
   * also active while focus is in no key scope at all (on nothing, in the sidebar, on a sheet's
   * buttons): a page's own keys, such as the calendar's, which should work wherever focus was left
   * on arriving, without a click into the page first
   */
  ambient?: boolean;
}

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
 */
export const KeyScope = forwardRef<HTMLDivElement, KeyScopeProps>(function KeyScope(
  { name, modal = name === 'dialog', ambient = false, render, ...props },
  ref,
) {
  return useRender({
    defaultTagName: 'div',
    render,
    ref,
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
