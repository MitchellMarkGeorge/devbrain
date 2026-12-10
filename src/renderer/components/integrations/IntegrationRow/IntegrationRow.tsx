import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { useRender } from '@base-ui/react/use-render';
import { mergeProps } from '@base-ui/react/merge-props';
import { cva } from 'class-variance-authority';
import { ChevronRight } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { Icon } from '../../ui/Icon';
import { ProviderTile, type IntegrationProvider } from '../../entities/ProviderTile';
import styles from './IntegrationRow.module.css';

/**
 * Where an integration stands: `connected` (its line says whose it is, its status how it's doing),
 * `available` (not connected: its line says what it brings, and "Connect" stands in for a status),
 * `later` (not built yet: "Coming later", and the row opens nothing).
 */
export type IntegrationRowState = 'connected' | 'available' | 'later';

export const integrationRowVariants = cva(styles.row, {
  variants: {
    state: { connected: styles.opens, available: styles.opens, later: undefined },
  },
  defaultVariants: { state: 'connected' },
});

export interface IntegrationRowProps extends Omit<ComponentPropsWithoutRef<'div'>, 'title'> {
  /** the provider's name: "Google Calendar" */
  name: string;
  /** a provider DevBrain draws a tile for; without one, the name's initial on a quiet tile */
  provider?: IntegrationProvider;
  /** one line: whose it is once connected ("2 accounts · Acme, Personal"), what it brings before */
  description?: ReactNode;
  state?: IntegrationRowState;
  /** how it's doing, a `Status`; drawn for a connected integration */
  status?: ReactNode;
  /** the one button a row carries when it needs you: Reconnect (the page's primary) */
  action?: ReactNode;
  /**
   * the element that opens the integration's page, stretched over the row (a router link, given
   * with `render`); a `<button>` by default, with `onOpen` as its click
   */
  render?: useRender.RenderProp;
  onOpen?: () => void;
  /** draw a state without the pointer or keyboard, for static pictures */
  appearance?: 'hover' | 'focus';
}

/** The name's initial on the control surface, for a provider without a tile of its own. */
function LetterTile({ name }: { name: string }) {
  return (
    <span className={styles.letter} aria-hidden>
      {name.slice(0, 1)}
    </span>
  );
}

/**
 * An integration on the Integrations index, 60px: its tile, its name and one line, then how it's
 * doing (a `Status`, or "Connect" in the accent before it's connected) and a chevron, as every row
 * opens the integration's page; one that needs you carries its fix (Reconnect). One still to come
 * says "Coming later" and opens nothing. Sits in a `SettingsGroup`.
 */
export const IntegrationRow = forwardRef<HTMLDivElement, IntegrationRowProps>(
  function IntegrationRow(
    {
      name,
      provider,
      description,
      state = 'connected',
      status,
      action,
      render,
      onOpen,
      appearance,
      className,
      ...props
    },
    ref,
  ) {
    const opens = state !== 'later';
    const opener = useRender({
      defaultTagName: 'button',
      render,
      props: mergeProps<'button'>(
        { className: styles.opener, onClick: onOpen, children: name },
        render ? {} : { type: 'button' },
      ),
    });
    return (
      <div
        ref={ref}
        data-state={appearance}
        className={cn(integrationRowVariants({ state }), className)}
        {...props}
      >
        {provider ? <ProviderTile provider={provider} size={32} /> : <LetterTile name={name} />}
        <span className={styles.text}>
          <span className={styles.name}>{opens ? opener : name}</span>
          {description != null && <span className={styles.description}>{description}</span>}
        </span>
        {state === 'connected' && status}
        {state === 'available' && <span className={styles.connect}>Connect</span>}
        {state === 'later' && <span className={styles.later}>Coming later</span>}
        {action != null && <span className={styles.action}>{action}</span>}
        {opens && <Icon icon={ChevronRight} size={16} className={styles.chevron} />}
      </div>
    );
  },
);
