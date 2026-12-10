import type { ReactNode } from 'react';
import { LazyMotion, MotionConfig, domMax } from 'motion/react';

/**
 * Motion's settings for everything under it, mounted once at the root (the app's window and
 * Storybook's preview). Motion is used only where docs/design-system/proposals/quiet/motion.md
 * ("Building it") says: layout moves, a shared thumb, exits after React has removed a thing,
 * and folds outside the virtualized lists. Everything else moves in CSS.
 *
 * - `reducedMotion="user"`: under `prefers-reduced-motion` Motion drops transforms and layout
 *   moves, as the stylesheet sets every duration to 0ms.
 * - `LazyMotion` with `domMax` (layout animations need it), loaded once; components draw `m.*`
 *   elements, not `motion.*`, so each page loads only the small `m` (`strict` enforces it).
 *
 * Durations and curves come from the tokens: `DURATION` and `EASE` in `styles/tokens.ts`.
 */
export function MotionProvider({
  reducedMotion = 'user',
  children,
}: {
  /** `always` forces reduced motion whatever the system says (Storybook's Motion toolbar) */
  reducedMotion?: 'user' | 'always';
  children: ReactNode;
}) {
  return (
    <MotionConfig reducedMotion={reducedMotion}>
      <LazyMotion features={domMax} strict>
        {children}
      </LazyMotion>
    </MotionConfig>
  );
}
