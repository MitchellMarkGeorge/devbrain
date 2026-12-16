/**
 * Proposal, for stories only: one detail view per item, laid out by its own width.
 *
 * Today a task's page and its sheet are two assemblies of the same parts (`TaskRail` or
 * `TaskProperties` on the page, `TaskPropertyList` in the sheet; two titles; the trash and restore
 * handlers written twice). Here there is one `ItemDetail`, and where it is drawn decides the rest:
 *
 * - `compact` (a sheet): the 20px title, the properties as one plain list, parts 20px apart;
 * - `column` (a page too narrow for the rail): the 28px title, the same list two across;
 * - `rail` (a page 940px and up): the same properties as the rail's card beside the content.
 *
 * A host says only its `density` (a sheet is always compact); the view measures its own width for
 * the rest, so a docked sheet, a narrow window and a resized column need no flag each.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { DetailSection } from '../../detail/DetailSection';
import {
  PropertyAddMenu,
  PropertyField,
  PropertyGroup,
  PropertyList,
  PropertyRail,
  type PropertyRowAddItem,
} from '../../detail/PropertyRow';
import { EditorTitle } from '../../editor/EditorContent';
import { SheetDivider, SheetItemHead, SheetItemTitle } from '../../ui/Sheet';
import { cssColor, type Swatch } from '../../types';
import styles from './SheetsOneView.module.css';

export type DetailLayout = 'compact' | 'column' | 'rail';
export type DetailDensity = 'compact' | 'page';

/** a page this wide (its own width, not the window's) has room for the rail */
export const RAIL_MIN_WIDTH = 940;
/** with no host saying so, a view narrower than this reads as a sheet's */
export const COMPACT_MAX_WIDTH = 560;

export interface DetailProperty {
  label: string;
  value: ReactNode;
  tone?: 'today' | 'overdue';
}

export interface DetailSectionData {
  title: string;
  count?: ReactNode;
  glyph?: ReactNode;
  children: ReactNode;
}

/** What a kind gives the view: its parts, in the order every kind draws them. */
export interface DetailItem {
  title: string;
  /** an event's calendar colour, a bar before its title */
  barColor?: Swatch;
  /** at most one quiet line under the title: a subtask's parent, "Edited 2h ago", a countdown */
  line?: ReactNode;
  /** the properties, in the rail's groups; a list draws them as one, without the labels */
  groups?: { label: string; properties: DetailProperty[] }[];
  /** what "+ Add" offers: the properties still unset */
  addItems?: PropertyRowAddItem[];
  /** a note's pills, where another kind has properties */
  pills?: ReactNode;
  description?: string[];
  sections?: DetailSectionData[];
  /** a section of its own drawing, after the others (Mentioned in) */
  after?: ReactNode;
}

export function layoutOf(width: number, density?: DetailDensity, rail = true): DetailLayout {
  const compact = density ? density === 'compact' : width < COMPACT_MAX_WIDTH;
  if (compact) return 'compact';
  return rail && width >= RAIL_MIN_WIDTH ? 'rail' : 'column';
}

export interface ItemDetailProps {
  item: DetailItem;
  /** what the host is: a sheet is `compact` at any width, a page `page`. Left out, by width. */
  density?: DetailDensity;
  /** tells the host which layout was drawn (the bench's readout) */
  onLayoutChange?: (layout: DetailLayout, width: number) => void;
}

export function ItemDetail({ item, density, onLayoutChange }: ItemDetailProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWidth(element.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const hasProperties = (item.groups?.length ?? 0) > 0;
  const layout = layoutOf(width, density, hasProperties);
  useLayoutEffect(() => {
    if (width > 0) onLayoutChange?.(layout, Math.round(width));
  }, [layout, width, onLayoutChange]);

  const compact = layout === 'compact';
  const add = item.addItems && item.addItems.length > 0 && (
    <div>
      <PropertyAddMenu items={item.addItems} />
    </div>
  );

  return (
    <div ref={ref} className={styles.view} data-layout={layout}>
      <div className={styles.content}>
        {compact ? (
          <SheetItemHead>
            <SheetItemTitle barColor={item.barColor}>{item.title}</SheetItemTitle>
            {item.line}
          </SheetItemHead>
        ) : (
          <div className={styles.head}>
            <div className={styles.pageTitle}>
              {item.barColor && (
                <span
                  className={styles.pageTitleBar}
                  style={{ background: cssColor(item.barColor) }}
                  aria-hidden
                />
              )}
              <EditorTitle size="page">{item.title}</EditorTitle>
            </div>
            {item.line}
          </div>
        )}
        {/* no room for the rail: the same properties as one plain list, with no group labels */}
        {hasProperties && layout !== 'rail' && (
          <div className={styles.properties}>
            <PropertyList>
              {item.groups!.flatMap((group) =>
                group.properties.map((property) => (
                  <PropertyField key={property.label} label={property.label} tone={property.tone}>
                    {property.value}
                  </PropertyField>
                )),
              )}
            </PropertyList>
            {add}
          </div>
        )}
        {item.pills}
        {compact && item.description && <SheetDivider />}
        {item.description && (
          <div className={styles.description}>
            {item.description.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
        )}
        {item.sections?.map((section) => (
          <DetailSection
            key={section.title}
            spacing="page"
            tone="quiet"
            title={section.title}
            count={section.count}
            glyph={section.glyph}
            headingLevel={compact ? 3 : 2}
          >
            {section.children}
          </DetailSection>
        ))}
        {item.after}
      </div>
      {layout === 'rail' && (
        <aside className={styles.rail} aria-label="Details">
          <PropertyRail>
            {item.groups!.map((group, index) => (
              <PropertyGroup key={group.label} label={group.label} heading={false}>
                <PropertyList layout="stacked">
                  {group.properties.map((property) => (
                    <PropertyField key={property.label} label={property.label} tone={property.tone}>
                      {property.value}
                    </PropertyField>
                  ))}
                </PropertyList>
                {index === 0 && add && <div style={{ display: 'flex' }}>{add}</div>}
              </PropertyGroup>
            ))}
          </PropertyRail>
        </aside>
      )}
    </div>
  );
}
