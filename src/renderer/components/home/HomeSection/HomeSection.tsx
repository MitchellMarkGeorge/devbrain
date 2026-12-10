import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { ArrowRight } from '../../ui/icons';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import styles from './HomeSection.module.css';

export interface HomeSectionProps extends Omit<ComponentPropsWithoutRef<'section'>, 'title'> {
  /** the section's name: "Meetings", "Tasks", "Recent notes", "Get started" */
  title: ReactNode;
  /** how many there are in all, after the name: today's meetings or tasks */
  count?: number;
  /** the ghost link at the end of the header, to the section's page: "Calendar", "All tasks" */
  link?: ReactNode;
  onLinkClick?: () => void;
  /** the line under the rows for what didn't fit: "3 more tasks today" */
  more?: ReactNode;
  /** the rows (at most three), or a row of three `NoteCard`s (`HomeCards`) */
  children: ReactNode;
}

/**
 * Home's one section: its name and count, a ghost link to its page at the end ("Calendar →"),
 * then its rows, which hang out to the column's edge as a list's do, so their text lines up with
 * the name, and an "N more …" line for the rest.
 */
export const HomeSection = forwardRef<HTMLElement, HomeSectionProps>(function HomeSection(
  { title, count, link, onLinkClick, more, className, children, ...props },
  ref,
) {
  return (
    <section ref={ref} className={cn(styles.section, className)} {...props}>
      <header className={styles.header}>
        <h2 className={styles.title}>{title}</h2>
        {count != null && <span className={styles.count}>{count}</span>}
        {link != null && (
          <Button
            variant="ghost"
            size="sm"
            trailingIcon={ArrowRight}
            className={styles.link}
            onClick={onLinkClick}
          >
            {link}
          </Button>
        )}
      </header>
      <div className={styles.rows}>{children}</div>
      {more != null && <p className={styles.more}>{more}</p>}
    </section>
  );
});

export type HomeCardsProps = ComponentPropsWithoutRef<'div'>;

/** The Notes page's `NoteCard`s three across, 12px apart, in line with the column: Recent notes. */
export const HomeCards = forwardRef<HTMLDivElement, HomeCardsProps>(function HomeCards(
  { className, ...props },
  ref,
) {
  return <div ref={ref} className={cn(styles.cards, className)} {...props} />;
});
