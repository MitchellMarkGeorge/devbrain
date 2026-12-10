import type { CSSProperties, ReactNode } from 'react';
import { MotionConfig } from 'motion/react';

// the motion tokens as `prefers-reduced-motion: reduce` sets them (tokens.css's last block)
const REDUCED = {
  '--duration-instant': '0ms',
  '--duration-fast': '0ms',
  '--duration-normal': '0ms',
  '--duration-medium': '0ms',
  '--duration-slow': '0ms',
} as CSSProperties;

/**
 * For stories only: draws its children as under `prefers-reduced-motion: reduce`, which Storybook
 * can't switch on its own. It sets the duration tokens to 0ms, as tokens.css does for the media
 * query, and tells Motion to reduce. A component's "Reduced motion" story wraps its moving parts
 * in it, to check that the end state is the same with nothing moving.
 */
export function ReducedMotion({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="always">
      <div style={{ display: 'contents', ...REDUCED }}>{children}</div>
    </MotionConfig>
  );
}
