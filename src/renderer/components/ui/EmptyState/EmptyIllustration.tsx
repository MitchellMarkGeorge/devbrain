import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { cn } from '../../lib/cn';
import styles from './EmptyIllustration.module.css';

/** The drawings, named by the object drawn: a page picks the one for what it lists. */
export type EmptyIllustrationName =
  | 'checklist'
  | 'focus'
  | 'pages'
  | 'box'
  | 'calendar'
  | 'bin'
  | 'search'
  | 'filter'
  | 'broken-page'
  | 'warning';

export interface EmptyIllustrationProps extends Omit<ComponentPropsWithoutRef<'svg'>, 'name'> {
  /** `checklist` for tasks, `focus` for Focus, `pages` for notes, `box` for projects, `bin` for the trash */
  name: EmptyIllustrationName;
  /** `default`: 80 x 64, on a page; `sm`: 64 x 52, in a dialog (⌘K with nothing found) */
  size?: 'default' | 'sm';
}

const SIZES = { default: [80, 64], sm: [64, 52] } as const;

const CX = 40;
const COS = 0.866;

/** Where the point (x, y) of the ground plane, raised by z, lands on the 80 x 64 canvas. */
function point(x: number, y: number, z: number, cy: number): string {
  return `${round(CX + COS * (x - y))} ${round(cy + 0.5 * (x + y) - z)}`;
}
function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Draws its children flat on the ground plane, z above a centre at `cy`. */
function Plane({ z = 0, cy, children }: { z?: number; cy: number; children: ReactNode }) {
  return <g transform={`matrix(${COS} 0.5 ${-COS} 0.5 ${CX} ${cy - z})`}>{children}</g>;
}

interface PlateProps {
  w: number;
  h: number;
  z?: number;
  cy: number;
  faint?: boolean;
  dashed?: boolean;
  children?: ReactNode;
}

/** A rounded sheet lying on the plane, which hides what is under it. */
function Plate({ w, h, z, cy, faint, dashed, children }: PlateProps) {
  return (
    <Plane z={z} cy={cy}>
      <rect
        x={-w / 2}
        y={-h / 2}
        width={w}
        height={h}
        rx={4}
        className={cn(styles.surface, faint && styles.faint, dashed && styles.dashed)}
      />
      {children}
    </Plane>
  );
}

function Checklist() {
  const cy = 38;
  return (
    <>
      <Plate w={36} h={36} cy={cy} faint />
      <Plate w={36} h={36} z={5} cy={cy} faint />
      <Plate w={36} h={36} z={10} cy={cy}>
        <circle cx={-10} cy={-9} r={3} className={styles.solid} />
        <path d="M-3 -9H6" className={styles.faint} />
        <circle cx={-10} cy={0} r={3} />
        <path d="M-3 0H11" />
        <circle cx={-10} cy={9} r={3} />
        <path d="M-3 9H9" />
      </Plate>
    </>
  );
}

/**
 * Focus's target (the sidebar's Focus icon) lying on the stack of sheets: its ring, the four
 * ticks of a sight, and the bullseye dashed, as nothing is in it.
 */
function Focus() {
  const cy = 38;
  return (
    <>
      <Plate w={36} h={36} cy={cy} faint />
      <Plate w={36} h={36} z={5} cy={cy} faint />
      <Plate w={36} h={36} z={10} cy={cy}>
        <circle r={11} />
        <circle r={5} className={cn(styles.faint, styles.dashed)} />
        <path d="M0 -16V-12.5M0 12.5V16M-16 0H-12.5M12.5 0H16" />
      </Plate>
    </>
  );
}

const PAGE = 'M-12 -19H8L15 -12V16a3 3 0 0 1 -3 3H-12a3 3 0 0 1 -3 -3V-16a3 3 0 0 1 3 -3Z';

function Pages() {
  const cy = 36;
  return (
    <>
      <Plate w={30} h={38} cy={cy} faint />
      <Plate w={30} h={38} z={4} cy={cy} faint />
      <Plane z={8} cy={cy}>
        <path d={PAGE} className={styles.surface} />
        <path d="M8 -19V-14a2 2 0 0 0 2 2H15" />
        <path d="M-9 -8H3M-9 -2H9M-9 4H9M-9 10H1" className={styles.faint} />
      </Plane>
    </>
  );
}

function Box() {
  const cy = 46;
  const a = 13;
  const h = 14;
  const p = (x: number, y: number, z: number) => point(x, y, z, cy);
  return (
    <>
      {/* the rim, then the floor's two edges seen over the front walls */}
      <path
        d={`M${p(-a, -a, h)}L${p(a, -a, h)}L${p(a, a, h)}L${p(-a, a, h)}Z`}
        className={styles.surface}
      />
      <path
        d={`M${p(-a, a - h, 0)}L${p(-a, -a, 0)}L${p(a - h, -a, 0)}M${p(-a, -a, 0)}L${p(-a, -a, h)}`}
        className={styles.faint}
      />
      <path
        d={`M${p(-a, a, h)}L${p(a, a, h)}L${p(a, -a, h)}L${p(a, -a, 0)}L${p(a, a, 0)}L${p(-a, a, 0)}Z`}
        className={styles.surface}
      />
      <path d={`M${p(a, a, h)}L${p(a, a, 0)}`} />
      <Plate w={13} h={13} z={31} cy={cy}>
        <path d="M-2.5 0H2.5" className={styles.faint} />
      </Plate>
    </>
  );
}

function CalendarSheet() {
  const cy = 36;
  const z = 6;
  const days = [-12, -4, 4, 12];
  const weeks = [-2, 5, 12];
  return (
    <>
      <Plate w={38} h={38} cy={cy} faint />
      <Plate w={38} h={38} z={z} cy={cy}>
        <path d="M-19 -9H19" />
        {weeks.map((y) =>
          days.map((x) => (
            <circle
              key={`${x} ${y}`}
              cx={x}
              cy={y}
              r={1}
              className={cn(styles.solid, styles.faint)}
            />
          )),
        )}
      </Plate>
      {[-9, 9].map((x) => (
        <path key={x} d={`M${point(x, -16, z - 1, cy)}L${point(x, -16, z + 5, cy)}`} />
      ))}
    </>
  );
}

function Bin() {
  return (
    <>
      <path d="M23 19L27 50A13 5.5 0 0 0 53 50L57 19" className={styles.surface} />
      <path d="M33 26.5L34.5 54.5M40 27.5V55.5M47 26.5L45.5 54.5" className={styles.faint} />
      <ellipse cx={40} cy={19} rx={17} ry={7} className={styles.surface} />
    </>
  );
}

function Search() {
  return (
    <>
      <Plate w={36} h={36} cy={42} dashed faint />
      <path d="M46.5 31.5L55 40" />
      <circle cx={39} cy={24} r={10.5} className={styles.surface} />
    </>
  );
}

function Filter() {
  const cy = 43;
  return (
    <>
      <Plate w={36} h={36} cy={cy} faint />
      <Plate w={36} h={36} z={5} cy={cy}>
        <path d="M-11 -2H11M-11 5H11M-11 12H11" className={cn(styles.faint, styles.dashed)} />
      </Plate>
      <path d="M29 9H51L43.5 19V28L36.5 25V19Z" className={styles.surface} />
    </>
  );
}

function BrokenPage() {
  const cy = 34;
  return (
    <>
      <Plate w={30} h={38} cy={cy} faint dashed />
      <Plane z={7} cy={cy}>
        <path
          d="M-12 -19H12a3 3 0 0 1 3 3V-3L9 1L3 -4L-3 1L-9 -4L-15 0V-16a3 3 0 0 1 3 -3Z"
          className={styles.surface}
        />
        <path d="M-9 -12H3" className={styles.faint} />
      </Plane>
      <Plane z={7} cy={cy + 5}>
        <path
          d="M-15 0L-9 -4L-3 1L3 -4L9 1L15 -3V16a3 3 0 0 1 -3 3H-12a3 3 0 0 1 -3 -3Z"
          className={styles.surface}
        />
        <path d="M-9 7H9M-9 13H1" className={styles.faint} />
      </Plane>
    </>
  );
}

/**
 * A warning sign standing over the stack of sheets, their rows dashed: what was there couldn't be
 * read. Drawn as `Filter` is, the sign upright over the sheets.
 */
function Warning() {
  const cy = 43;
  return (
    <>
      <Plate w={36} h={36} cy={cy} faint />
      <Plate w={36} h={36} z={5} cy={cy}>
        <path d="M-11 -2H11M-11 5H11M-11 12H11" className={cn(styles.faint, styles.dashed)} />
      </Plate>
      <path d="M40 6L52.5 28H27.5Z" className={styles.surface} />
      <path d="M40 13.5V20" />
      <circle cx={40} cy={24} r={1} className={styles.solid} />
    </>
  );
}

const DRAWINGS: Record<EmptyIllustrationName, () => ReactNode> = {
  checklist: Checklist,
  focus: Focus,
  pages: Pages,
  box: Box,
  calendar: CalendarSheet,
  bin: Bin,
  search: Search,
  filter: Filter,
  'broken-page': BrokenPage,
  warning: Warning,
};

/**
 * The drawing of an `EmptyState`: one object in outline, 80 x 64 (64 x 52 at `sm`), in
 * `muted-foreground`, its lines 1.5px at either size. It is
 * decoration (hidden from assistive technology); the title beside it says what is empty.
 */
export function EmptyIllustration({
  name,
  size = 'default',
  className,
  ...props
}: EmptyIllustrationProps) {
  const Drawing = DRAWINGS[name];
  const [width, height] = SIZES[size];
  return (
    <svg
      viewBox="0 0 80 64"
      width={width}
      height={height}
      aria-hidden
      className={cn(styles.illustration, className)}
      {...props}
    >
      <Drawing />
    </svg>
  );
}
