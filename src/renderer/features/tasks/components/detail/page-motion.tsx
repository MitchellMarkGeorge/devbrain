import type { ReactNode } from 'react';
import { m, useReducedMotionConfig, type Transition } from 'motion/react';
import { DURATION, EASE, SIZE, SPACING } from '@renderer/styles/tokens';

/*
 * How the task page moves between its two layouts (docs/design-system/proposals/quiet/motion.md,
 * "The task page's rail and pills"): the rail beside the content while the page is wide, its
 * properties as pills under the title while it is narrow. The page changes between them when a
 * sheet docks beside it, so it is an event: it happens once, as the sheet starts to move
 * (WorkspaceShell sizes the page by where its panel is heading), and in the sheet's own time.
 *
 * - The rail's column closes up as the sheet's opens (`duration-slow`, `ease-surface`) while the
 *   rail fades out (`duration-fast`), so the content never jumps to a new centre. It opens again
 *   as the sheet closes, in the column's quicker closing time (`duration-medium`).
 * - The properties fade in among the pills under the title (`duration-normal`).
 * - The pills that are under the title in both layouts ("Task note", "2 mentions") are one element
 *   to Motion (`layoutId`), so they slide to their new place in the row rather than jump.
 *
 * Under reduced motion nothing moves: the layouts swap at once, as they did.
 */

const MOVE = { duration: DURATION['duration-slow'], ease: EASE['ease-surface'] } as const;
const RETURN = { duration: DURATION['duration-medium'], ease: EASE['ease-surface'] } as const;
const AT_ONCE: Transition = { duration: 0 };

const RAIL_SHOWN = {
  width: SIZE['detail-rail-width'],
  marginLeft: SPACING['space-12'],
  opacity: 1,
} as const;
const RAIL_HIDDEN = { width: 0, marginLeft: 0, opacity: 0 } as const;

/**
 * The rail's column on the task page: the rail's width and the 48px before it, closing to nothing
 * as the page narrows and opening as it widens. Draw it inside an `AnimatePresence` (with
 * `initial={false}`, so a page that loads wide draws its rail at once).
 */
export function RailColumn({ className, children }: { className?: string; children: ReactNode }) {
  const reduced = useReducedMotionConfig() ?? false;
  return (
    <m.div
      className={className}
      initial={RAIL_HIDDEN}
      animate={{
        ...RAIL_SHOWN,
        transition: reduced
          ? AT_ONCE
          : {
              ...RETURN,
              opacity: { duration: DURATION['duration-normal'], ease: 'linear' },
            },
      }}
      exit={{
        ...RAIL_HIDDEN,
        transition: reduced
          ? AT_ONCE
          : { ...MOVE, opacity: { duration: DURATION['duration-fast'], ease: 'linear' } },
      }}
    >
      {children}
    </m.div>
  );
}

/**
 * A pill the task page draws under its title in both layouts: one element to Motion (`id`), so
 * when the page swaps layouts it slides from where it was to where it is now.
 */
export function SharedPill({ id, children }: { id: string; children: ReactNode }) {
  return (
    <m.span layoutId={id} transition={MOVE} style={{ display: 'inline-flex', minWidth: 0 }}>
      {children}
    </m.span>
  );
}

/** A pill arriving among those under the title as the page narrows: it fades in. */
export function ArrivingPill({ children }: { children: ReactNode }) {
  return (
    <m.span
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: DURATION['duration-normal'], ease: 'linear', delay: 0.05 }}
      style={{ display: 'inline-flex', minWidth: 0 }}
    >
      {children}
    </m.span>
  );
}
