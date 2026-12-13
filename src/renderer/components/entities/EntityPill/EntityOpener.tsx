import { createContext, useContext, type ReactNode } from 'react';
import type { OpenableEntity } from './EntityPill';

/** Opens an entity where it lives, given the summary a pill or row draws. */
export type EntityOpener = (entity: OpenableEntity) => void;

const EntityOpenerContext = createContext<EntityOpener | undefined>(undefined);

/**
 * How the components under it open an entity: a row's or card's pills (its project, its link, a
 * subtask's parent, its scheduled time) and a "Mentioned in" row. The app provides one at the
 * window's root (its `useOpenEntity()`: a page, or the calendar on an event's day); a part of a
 * page may give its own for what is under it (`MentionsPill` closes its popover first). Without
 * one, those pills are not buttons and the rows open nothing.
 */
export function EntityOpenerProvider({
  open,
  children,
}: {
  open: EntityOpener | undefined;
  children?: ReactNode;
}) {
  return <EntityOpenerContext.Provider value={open}>{children}</EntityOpenerContext.Provider>;
}

/** The nearest EntityOpenerProvider's opener, or undefined outside one. */
export function useEntityOpener(): EntityOpener | undefined {
  return useContext(EntityOpenerContext);
}
