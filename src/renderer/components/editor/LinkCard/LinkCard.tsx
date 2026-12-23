import { forwardRef, type ReactNode } from 'react';
import { Popover as BasePopover } from '@base-ui/react/popover';
import { Toolbar } from '@base-ui/react/toolbar';
import { Copy, Edit, LinkTo, Open, Unlink } from '../../ui/icons';
import { mergeClassName } from '../../lib/cn';
import { FormatToolbarButton, FormatToolbarSeparator } from '../FormatToolbar';
import { Icon } from '../../ui/Icon';
import styles from './LinkCard.module.css';

export interface LinkCardProps extends Omit<Toolbar.Root.Props, 'children'> {
  /** the link's address, shown in full up to the card's width, then cut with "…" */
  href: string;
  /** opens the link in the browser; left out, the card has no Open (nothing can open it) */
  onOpen?: () => void;
  /** copies the address */
  onCopy?: () => void;
  /** opens the `LinkToolbar` on the link; left out, the card has no Edit (a read-only text) */
  onEdit?: () => void;
  /** removes the link, keeping its text; left out, the card has no Remove (a read-only text) */
  onRemove?: () => void;
}

/**
 * What a link in the text points at, with what can be done with it: the address, then Open link,
 * Copy link, Edit link (⌘K) and Remove link. The same strip as the `FormatToolbar`, shown 4px
 * under a link the pointer rests on or the caret is in (`LinkCardPopup`). A read-only text's card
 * has no Edit or Remove.
 */
export const LinkCard = forwardRef<HTMLDivElement, LinkCardProps>(function LinkCard(
  { href, onOpen, onCopy, onEdit, onRemove, className, ...props },
  ref,
) {
  return (
    <Toolbar.Root
      ref={ref}
      aria-label="Link options"
      className={mergeClassName(styles.card, className)}
      {...props}
    >
      <span className={styles.address}>
        <Icon icon={LinkTo} size={16} className={styles.icon} />
        {/* its `title` gives the whole address where "…" cut it */}
        <span className={styles.href} title={href}>
          {href}
        </span>
      </span>
      <FormatToolbarSeparator />
      {onOpen && <FormatToolbarButton icon={Open} label="Open link" onClick={onOpen} />}
      <FormatToolbarButton icon={Copy} label="Copy link" onClick={onCopy} />
      {onEdit && <FormatToolbarButton icon={Edit} label="Edit link" keys="⌘K" onClick={onEdit} />}
      {onRemove && <FormatToolbarButton icon={Unlink} label="Remove link" onClick={onRemove} />}
    </Toolbar.Root>
  );
});

/** Where the link is: its box in the window, read each time the card is placed. */
export interface LinkCardAnchor {
  getBoundingClientRect: () => DOMRect;
  /** the element it sits in (the editor's), whose scrolling moves it */
  contextElement?: Element;
}

export interface LinkCardPopupProps {
  /** the link the card is for: the card opens 4px under its start, or above with no room */
  anchor: LinkCardAnchor;
  /** Escape, or a press outside the card (with its event): the editor closes it */
  onDismiss?: (reason: 'escape' | 'outside-press', event: Event) => void;
  /** the pointer reaching and leaving the card, which keeps a card opened by pointing open */
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  children: ReactNode;
}

/**
 * Holds a `LinkCard` on the page while it shows: a Base UI popover against `anchor`, in the body
 * at `--z-overlay`, so above a dialog or sheet the editor is in, and belonging to it (a press in
 * the card is not a press outside the dialog). It never takes focus: the caret stays in the text,
 * and a press on one of its buttons doesn't move it. The editor shows and removes it; it arrives
 * as the overlays do and leaves at once.
 */
export function LinkCardPopup({
  anchor,
  onDismiss,
  onMouseEnter,
  onMouseLeave,
  children,
}: LinkCardPopupProps) {
  return (
    <BasePopover.Root
      open
      modal={false}
      onOpenChange={(open, details) => {
        if (open) return;
        if (details.reason === 'escape-key') onDismiss?.('escape', details.event);
        if (details.reason === 'outside-press') onDismiss?.('outside-press', details.event);
      }}
    >
      <BasePopover.Portal>
        <BasePopover.Positioner
          anchor={anchor}
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          positionMethod="fixed"
          className={styles.positioner}
        >
          <BasePopover.Popup
            // the toolbar inside names itself; this is only where it is drawn
            role="presentation"
            initialFocus={false}
            finalFocus={false}
            className={styles.popup}
            // a press on the card leaves the caret, and the text's focus, where they are
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={onMouseEnter}
            onMouseLeave={onMouseLeave}
          >
            {children}
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
}
