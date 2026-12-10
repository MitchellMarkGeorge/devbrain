import { forwardRef, useId, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import styles from './SettingsGroup.module.css';

export interface SettingsRowData {
  label: ReactNode;
  description?: ReactNode;
  /** the current value in words, before the control: "Monday", "112 events" */
  value?: ReactNode;
  /** a Switch, Select, ToggleGroup, Input or Button */
  control?: ReactNode;
  /** something before the label: a calendar's colour bar */
  leading?: ReactNode;
  /** the label in the danger colour, beside a danger button ("Delete workspace") */
  danger?: boolean;
  /** the control under the text, full width (the theme's three windows) */
  stacked?: boolean;
  /** a 44px row with a label alone (a calendar in a list of them); 56px otherwise */
  compact?: boolean;
}

export interface SettingsRowProps
  extends Omit<ComponentPropsWithoutRef<'div'>, 'children'>, SettingsRowData {}

/**
 * One setting: its label and the line on what it does, then its value and control at the end (or
 * under it, `stacked`). Rows after the first are parted by a hairline inset from the card's sides.
 */
export const SettingsRow = forwardRef<HTMLDivElement, SettingsRowProps>(function SettingsRow(
  { label, description, value, control, leading, danger, stacked, compact, className, ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      className={cn(
        styles.row,
        stacked && styles.stacked,
        compact && styles.compact,
        danger && styles.danger,
        className,
      )}
      {...props}
    >
      {leading != null && <span className={styles.leading}>{leading}</span>}
      <div className={styles.text}>
        <div className={styles.label}>{label}</div>
        {description != null && <div className={styles.description}>{description}</div>}
      </div>
      {value != null && (
        <span className={styles.value} title={typeof value === 'string' ? value : undefined}>
          {value}
        </span>
      )}
      {control != null && <div className={styles.control}>{control}</div>}
    </div>
  );
});

export interface SettingsGroupProps extends ComponentPropsWithoutRef<'div'> {
  /** the rows as data; or pass `SettingsRow` (or `IntegrationRow`, `AccountRow`) children */
  rows?: SettingsRowData[];
}

/**
 * A card of rows: the field's fill and the control's edge, 12px corners, its rows parted by inset
 * hairlines. Holds `SettingsRow`s, or the integrations' rows.
 */
export const SettingsGroup = forwardRef<HTMLDivElement, SettingsGroupProps>(function SettingsGroup(
  { rows, className, children, ...props },
  ref,
) {
  return (
    <div ref={ref} className={cn(styles.group, className)} {...props}>
      {rows?.map((row, i) => (
        <SettingsRow key={i} {...row} />
      ))}
      {children}
    </div>
  );
});

export interface SettingsSectionProps extends Omit<ComponentPropsWithoutRef<'section'>, 'title'> {
  /** the group's name above its card, in the secondary grey: "Appearance"; none for a page of one */
  title?: ReactNode;
  /** a line under the name, for a group that needs one */
  description?: ReactNode;
}

/** A group's name over its card (`SettingsGroup`), 8px apart. */
export const SettingsSection = forwardRef<HTMLElement, SettingsSectionProps>(
  function SettingsSection({ title, description, className, children, ...props }, ref) {
    const headingId = useId();
    const named = title != null;
    return (
      <section
        ref={ref}
        aria-labelledby={named ? headingId : undefined}
        className={cn(styles.section, className)}
        {...props}
      >
        {(named || description != null) && (
          <div className={styles.sectionHeader}>
            {named && (
              <h2 id={headingId} className={styles.sectionTitle}>
                {title}
              </h2>
            )}
            {description != null && <p className={styles.sectionDescription}>{description}</p>}
          </div>
        )}
        {children}
      </section>
    );
  },
);
