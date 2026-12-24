import { type CSSProperties } from 'react';
import type { TaskRowTree } from './tree';
import styles from './TaskRow.module.css';

/**
 * The lines joining a nested row to its parents: one per cell of its prefix (`tree.cells`), at that
 * level's line (the centre of the status icon of the ancestor at that level), and a stem down from
 * its own status icon when its subtasks are drawn under it. The lines never overlap: the border
 * colour is translucent, so an overlap would draw darker.
 */
export function TreeGuides({ tree }: { tree: TaskRowTree }) {
  const at = (level: number) => ({ ['--level' as string]: level }) as CSSProperties;
  return (
    <span className={styles.guides} aria-hidden>
      {tree.cells.map((cell, level) =>
        cell === 'none' ? null : <span key={level} className={styles[cell]} style={at(level)} />,
      )}
      {tree.open && <span className={styles.stem} style={at(tree.depth)} />}
    </span>
  );
}
