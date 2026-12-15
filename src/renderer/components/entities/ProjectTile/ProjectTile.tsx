import { forwardRef, type CSSProperties } from 'react';
import { useRender } from '@base-ui/react/use-render';
import { mergeProps } from '@base-ui/react/merge-props';
import { Projects } from '../../ui/icons';
import { Icon } from '../../ui/Icon';
import { resolveColor, type Swatch } from '../../types';
import styles from './ProjectTile.module.css';

export interface ProjectTileProps extends Omit<useRender.ComponentProps<'span'>, 'color'> {
  /** the project's colour: a swatch name or its stored `#rrggbb`; blue when unset */
  color: Swatch | string | null;
}

/**
 * A project's identity tile: its folder in its colour on a 14% tint of it, 40px with 8px corners,
 * at the top of its page and of New project. A `span`; give it a `<button>` as `render` (a menu's
 * trigger, as the page's colour picker does) and it takes the hover tint and `shadow-focus`.
 */
export const ProjectTile = forwardRef<HTMLSpanElement, ProjectTileProps>(function ProjectTile(
  { color, render, ...props },
  ref,
) {
  return useRender({
    ref,
    defaultTagName: 'span',
    render,
    props: mergeProps<'span'>(
      {
        className: styles.tile,
        style: { '--tile': resolveColor(color, 'blue') } as CSSProperties,
        children: <Icon icon={Projects} size={20} />,
      },
      props,
    ),
  });
});
