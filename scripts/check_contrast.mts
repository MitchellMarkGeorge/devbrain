import { readFileSync } from 'node:fs';
import { blend, converter, formatHex, wcagContrast, type Rgb } from 'culori';
import { clip, resolveColour } from './lib/colour.mts';

const toRgb = converter('rgb');

/**
 * Checks the WCAG 2 contrast of the theme's colours, in both themes, from the generated
 * src/renderer/styles/tokens.css (so run `npm run tokens` first). Run with `npm run contrast`.
 *
 * Each check is a foreground token on a surface token it is drawn on:
 * - text (4.5:1, WCAG 1.4.3): the text tiers on every surface, and each surface's own foreground.
 *   No text token is kept for large text only, so none is held to the 3:1 that large text needs.
 * - non-text (3:1, WCAG 1.4.11): what marks a control's state or focus (`ring`, `primary`) and the
 *   small glyphs that carry a status (`status-*`, `priority-high`, `health-*`).
 *
 * `var()`, `oklch()` and `color-mix(in oklab, …)` are resolved as the generator writes them
 * (scripts/lib/colour.mts), and each colour is measured clipped to sRGB: what an sRGB screen shows,
 * and the conservative case for a wide-gamut one, which shows the palette's few out-of-sRGB steps
 * with more chroma. culori blends and measures the colours (its `wcagContrast` is WCAG 2's ratio). A
 * translucent surface (the hovered row) is drawn over the page, a translucent foreground over its
 * surface. Pairs that fail and have a planned fix are listed in KNOWN_FAILURES, each with the step
 * that fixes it: they are reported but don't fail the run, so it fails only on a new pair. A known
 * failure that now passes is reported too, so it can be taken off the list.
 */

type Theme = 'dark' | 'light';

// another tokens.css can be checked by passing its path: `npm run contrast -- old-tokens.css`
const SOURCE = process.argv[2] ?? 'src/renderer/styles/tokens.css';
const TEXT = 4.5;
const NON_TEXT = 3;

// the window's surfaces (`canvas` under the sidebar, `panel` the page, `overlay` the glass, drawn
// here over the page, and `dialog`), then the page's: `hover` is a pointed-at row, `accent-tint` a
// selected one, `board-card` a card's
const SURFACES = [
  'canvas',
  'panel',
  'overlay',
  'dialog',
  'card',
  'muted',
  'secondary',
  'item-hover',
  'hover',
  'accent-tint',
  'board-card',
];
// the glyphs and controls sit on the page, on cards and on a hovered or selected row
const GLYPH_SURFACES = ['panel', 'card', 'board-card', 'hover', 'accent-tint'];

// the control surface (buttons, pills, fields, the segmented control's thumb), on the page and in
// a dialog: `a@b` is `a` drawn over `b`
const CONTROL_SURFACES = [
  'control-fill',
  'control-fill-hover',
  'control-fill-pressed',
  'field-fill',
  'segment-thumb@segment-track',
  'control-fill@dialog',
  'control-fill-hover@dialog',
];
// what is lifted off the page: a board card (at rest and lifted, `shadow-lift`), a card in an
// overlay, the sidebar's current item on the canvas
const LIFTED_SURFACES = [
  'board-card',
  'board-card-hover',
  'board-card@board-lane',
  'overlay-card@overlay',
  'overlay-card-hover@overlay',
  'nav-current@canvas',
];
const SWATCHES = ['red', 'amber', 'green', 'blue', 'indigo', 'pink'];
// an event block: its calendar's colour mixed into the panel (`event-tint-amount`), and deeper
// when pointed at or its card is open (`event-tint-amount-hover`)
const EVENT_SURFACES = SWATCHES.flatMap((s) => [`event-${s}`, `event-${s}-hover`]);
// a synced Google event is tinted the same way from Google's own colour (`EVENT_COLORS`), read
// out of the provider's schema as its text, as the script runs outside the app's module paths
const GOOGLE_EVENT_COLOURS = Object.fromEntries(
  [
    ...(
      /EVENT_COLORS[^{]*\{([^}]*)\}/.exec(
        readFileSync('src/main/core/integrations/providers/google-calendar/schema.ts', 'utf8'),
      )?.[1] ?? ''
    ).matchAll(/'(\d+)':\s*'(#[0-9a-f]{6})'/gi),
  ].map(([, id, hex]) => [`google-${id}`, hex]),
);
if (Object.keys(GOOGLE_EVENT_COLOURS).length === 0)
  throw new Error("Google's event colours not found");
const GOOGLE_EVENT_SURFACES = Object.keys(GOOGLE_EVENT_COLOURS).flatMap((g) => [
  `event-${g}`,
  `event-${g}-hover`,
]);

/**
 * Surfaces the stylesheets draw from tokens rather than name as one, written as the stylesheet
 * writes them and resolved in each theme.
 */
const DERIVED: Record<string, string> = {
  ...Object.fromEntries(
    SWATCHES.flatMap((s) => [
      [
        `event-${s}`,
        `color-mix(in oklab, var(--swatch-${s}) var(--event-tint-amount), var(--panel))`,
      ],
      [
        `event-${s}-hover`,
        `color-mix(in oklab, var(--swatch-${s}) var(--event-tint-amount-hover), var(--panel))`,
      ],
    ]),
  ),
  ...Object.fromEntries(
    Object.entries(GOOGLE_EVENT_COLOURS).flatMap(([g, hex]) => [
      [`event-${g}`, `color-mix(in oklab, ${hex} var(--event-tint-amount), var(--panel))`],
      [
        `event-${g}-hover`,
        `color-mix(in oklab, ${hex} var(--event-tint-amount-hover), var(--panel))`,
      ],
    ]),
  ),
  // a glyph in a user's colour (a project's folder, a callout's icon): `glyphColor`
  ...Object.fromEntries(
    SWATCHES.map((s) => [
      `glyph-${s}`,
      `color-mix(in oklab, var(--swatch-${s}) var(--entity-glyph-amount), black)`,
    ]),
  ),
  // IntegrationNotice: the tone at 9% (amber, what needs you); `info` is the field's fill
  'notice-warning': 'color-mix(in oklab, var(--warning) 9%, transparent)',
  'notice-danger': 'color-mix(in oklab, var(--danger) 9%, transparent)',
  // a pill on a filled row steps up (ListRow: `control-fill-hover` at 70%)
  'row-pill': 'color-mix(in oklab, var(--control-fill-hover) 70%, transparent)',
};

interface Check {
  /** The part of 4.2 the check belongs to, for the report. */
  group: string;
  foreground: string;
  surfaces: string[];
  min: number;
}

const TEXT_TIERS = ['foreground-strong', 'foreground', 'muted-foreground'];

// Dark's muted text is kept quieter than AA on purpose (a deliberate exception, recorded in the
// README's text tiers): `neutral-500`, held to QUIET_TEXT, the 3:1 of large text and of the
// placeholder, on every surface. `segment-foreground` is the same colour.
const QUIET_TEXT = 3;
const QUIET_IN_DARK = new Set(['muted-foreground', 'segment-foreground']);
// In progress is yellow (`yellow-500` in both themes). On light's surfaces that is under the 3:1 a
// glyph needs, on purpose (a deliberate exception, recorded in the README's colour rules): a yellow
// that holds 3:1 on white is a brown, and the glyph's shape says in progress. Held to YELLOW_GLYPH,
// so it still can't fade into a selected row
const YELLOW_GLYPH = 1.5;
const YELLOW_IN_LIGHT = new Set(['status-in-progress']);
const needs = (theme: Theme, foreground: string, min: number): number => {
  if (theme === 'dark' && QUIET_IN_DARK.has(foreground)) return Math.min(min, QUIET_TEXT);
  if (theme === 'light' && YELLOW_IN_LIGHT.has(foreground)) return Math.min(min, YELLOW_GLYPH);
  return min;
};

const CHECKS: Check[] = [
  // the text tiers, which go on any surface
  ...[...TEXT_TIERS, 'danger', 'warning', 'date-today', 'date-overdue'].map((foreground) => ({
    group: 'text',
    foreground,
    surfaces: SURFACES,
    min: TEXT,
  })),
  // each surface's own text
  {
    group: 'text',
    foreground: 'segment-foreground',
    surfaces: ['panel', 'muted', 'card', 'segment-track'],
    min: TEXT,
  },
  // a pill's label on its fill, and on a filled row's
  {
    group: 'text',
    foreground: 'badge-foreground',
    surfaces: ['control-fill', 'control-fill-pressed', 'control-fill@dialog', 'row-pill'],
    min: TEXT,
  },
  // the sidebar's labels on its hovered and current item
  { group: 'text', foreground: 'muted-foreground', surfaces: ['sidebar-accent'], min: TEXT },
  { group: 'text', foreground: 'foreground-strong', surfaces: ['sidebar-accent'], min: TEXT },
  // the sidebar's meeting card: its title and its countdown, amber, on the control surface's fill
  { group: 'text', foreground: 'foreground-strong', surfaces: ['control-fill-hover'], min: TEXT },
  { group: 'text', foreground: 'date-today', surfaces: ['control-fill-hover'], min: TEXT },
  { group: 'text', foreground: 'on-primary', surfaces: ['primary'], min: TEXT },
  // a placeholder stands for text not yet written. WCAG 1.4.3 holds it to the text minimum, but
  // the system keeps it at 3:1 on purpose, a step under the muted tier so an empty field never
  // reads as filled: a deliberate exception, decided in phase 4's review (C4) and recorded in the
  // README's text tiers. It covers placeholders only; a label in this grey is a failure (C5)
  {
    group: 'text',
    foreground: 'placeholder-foreground',
    surfaces: ['panel', 'card', 'dialog', 'muted', 'field-fill'],
    min: NON_TEXT,
  },
  // the accent, red, amber and green as text (a link, a live figure, a destructive item, an
  // overdue or today date, "on track")
  {
    group: 'colour',
    foreground: 'accent',
    surfaces: ['canvas', 'panel', 'overlay', 'dialog', 'card', 'hover'],
    min: TEXT,
  },
  {
    group: 'colour',
    foreground: 'danger',
    surfaces: ['danger-tint@overlay', 'danger-tint', 'control-fill'],
    min: TEXT,
  },
  {
    group: 'colour',
    foreground: 'health-on-track',
    surfaces: ['panel', 'card', 'dialog', 'hover'],
    min: TEXT,
  },
  // today in a date picker: a white number on the red chip, inside a range's band too
  { group: 'colour', foreground: 'white', surfaces: ['now-indicator'], min: TEXT },
  // focus and control state
  {
    group: 'controls',
    foreground: 'focus-ring',
    surfaces: ['canvas', 'panel', 'card', 'dialog', 'overlay', 'hover', 'accent-tint'],
    min: NON_TEXT,
  },
  // a focused row (TaskRow, ListRow and the compact rows): its inset 1px ring on the row's hover
  // fill, on the page and in a sheet or popover (the accent at 70% fell just under 3:1)
  {
    group: 'controls',
    foreground: 'focus-ring',
    surfaces: ['hover', 'hover@dialog', 'item-hover@overlay'],
    min: NON_TEXT,
  },
  // a checkbox's edge when it is there to be found (hover, focus): its rest is subdued on purpose
  {
    group: 'controls',
    foreground: 'check-edge-hover',
    surfaces: ['panel', 'card', 'dialog', 'overlay', 'hover', 'accent-tint'],
    min: NON_TEXT,
  },
  {
    group: 'controls',
    foreground: 'primary',
    surfaces: ['panel', 'card', 'dialog'],
    min: NON_TEXT,
  },
  // a checked checkbox or chosen radio, a switch that is on: the accent on its surfaces, the mark
  // on the accent
  {
    group: 'controls',
    foreground: 'accent',
    surfaces: ['panel', 'card', 'dialog', 'hover', 'accent-tint'],
    min: NON_TEXT,
  },
  { group: 'controls', foreground: 'on-accent', surfaces: ['accent'], min: NON_TEXT },
  // a switch that is off is not measured: its track (about 1.4:1) has no edge and light's white
  // thumb is about 1.4:1 on it, under WCAG 1.4.11's 3:1 on purpose. A deliberate exception for the
  // Quiet proposal's look, recorded in the Switch guide; on, it is the accent, checked above
  // status glyphs
  ...[
    'status-in-progress',
    'status-completed',
    'status-overdue',
    'priority-high',
    'health-on-track',
    'health-at-risk',
    'health-off-track',
    'health-completed',
    'now-indicator',
  ].map((foreground) => ({
    group: 'glyphs',
    foreground,
    surfaces: GLYPH_SURFACES,
    min: NON_TEXT,
  })),
  // a glyph in a user's colour (`glyphColor`): a project's folder in rows, cards, pills, the
  // sidebar and search, a callout's icon
  ...SWATCHES.map((s) => ({
    group: 'glyphs',
    foreground: `glyph-${s}`,
    surfaces: [
      ...GLYPH_SURFACES,
      'canvas',
      'sidebar-accent',
      'nav-current@canvas',
      'overlay',
      'item-hover',
      'dialog',
      'control-fill',
      'board-card',
    ],
    min: NON_TEXT,
  })),
  // the control surface: text on buttons, pills, fields and the segmented control's thumb
  ...TEXT_TIERS.map((foreground) => ({
    group: 'surfaces',
    foreground,
    surfaces: [...CONTROL_SURFACES, 'row-pill@hover', 'row-pill@accent-tint'],
    min: TEXT,
  })),
  // what is lifted: a board card, an overlay's card, the sidebar's current item
  ...TEXT_TIERS.map((foreground) => ({
    group: 'surfaces',
    foreground,
    surfaces: LIFTED_SURFACES,
    min: TEXT,
  })),
  // the calendar's event tints: the title (`foreground-strong`) and the time under it
  // (`foreground`: the secondary grey fell under 4.5:1 on the deeper dark tints)
  ...['foreground-strong', 'foreground'].map((foreground) => ({
    group: 'surfaces',
    foreground,
    surfaces: [...EVENT_SURFACES, ...GOOGLE_EVENT_SURFACES],
    min: TEXT,
  })),
  // notices: the text on the amber and neutral (`field-fill`) notices, and the amber glyph
  ...['foreground', 'foreground-strong'].map((foreground) => ({
    group: 'surfaces',
    foreground,
    surfaces: ['notice-warning', 'notice-danger', 'field-fill'],
    min: TEXT,
  })),
  { group: 'surfaces', foreground: 'warning', surfaces: ['notice-warning'], min: NON_TEXT },
  { group: 'surfaces', foreground: 'muted-foreground', surfaces: ['field-fill'], min: NON_TEXT },
];

/**
 * Boundaries that WCAG 1.4.11 asks to reach 3:1 only where the boundary is what tells you a
 * control is there (a text field's edge; a button is found by its label). The Quiet system draws
 * these as hairlines on purpose, so they are reported, never failed: the review decides.
 */
const BOUNDARIES: Check[] = [
  {
    group: 'boundaries',
    foreground: 'control-edge',
    surfaces: ['panel', 'card', 'dialog'],
    min: NON_TEXT,
  },
  {
    group: 'boundaries',
    foreground: 'check-edge',
    surfaces: ['panel', 'card', 'dialog', 'hover', 'accent-tint'],
    min: NON_TEXT,
  },
];

/**
 * Pairs that fail today, as `theme foreground on surface`, each with the step of the Quiet
 * implementation plan (docs/design-system/proposals/quiet/implementation-plan.md) that fixes it. Add to it only with a plan to fix the pair; remove a pair once it passes.
 */
const KNOWN_FAILURES: Record<string, string> = {
  // phase 4's review (docs/design-system/proposals/quiet/review-4.2-4.4.md), fixed after triage
};

const opaque = (colour: Rgb) => (colour.alpha ?? 1) === 1;

/** The custom properties of each `:root…{}` block in tokens.css, in order. */
function blocks(css: string): { selector: string; vars: Map<string, string> }[] {
  return [...css.matchAll(/(:root[^{]*)\{([^}]*)\}/g)].map(([, selector, body]) => ({
    selector: selector.trim(),
    vars: new Map(
      [...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]),
    ),
  }));
}

/** Each theme's tokens: the palette, then the dark theme, then light's overrides on it. */
function themes(css: string): Record<Theme, Map<string, string>> {
  const all = blocks(css);
  const [palette, dark] = all;
  const light = all.find((b) => b.selector.includes("data-theme='light'"));
  if (!palette || !dark || !light) throw new Error(`${SOURCE}: theme blocks not found`);
  return {
    dark: new Map([...palette.vars, ...dark.vars]),
    light: new Map([...palette.vars, ...dark.vars, ...light.vars]),
  };
}

/** A token's colour as an sRGB screen shows it: resolved, then clipped to sRGB. */
const resolve = (value: string, vars: Map<string, string>): Rgb => clip(resolveColour(value, vars));

/** `top` drawn over the opaque `under`. */
const over = (top: Rgb, under: Rgb): Rgb => toRgb(blend([under, top]));

interface Result {
  key: string;
  group: string;
  theme: Theme;
  foreground: string;
  surface: string;
  colours: string;
  ratio: number;
  min: number;
}

const tokens = themes(readFileSync(SOURCE, 'utf8'));
const failures: Result[] = [];
const boundaries: Result[] = [];
let checked = 0;

for (const theme of ['dark', 'light'] as const) {
  const vars = new Map([...tokens[theme], ...Object.entries(DERIVED)]);
  const colour = (name: string) => {
    const value = vars.get(name);
    if (value === undefined) throw new Error(`--${name} is not defined in the ${theme} theme`);
    return resolve(value, vars);
  };
  const page = colour('panel');
  // a translucent surface is drawn on the page (the sidebar's on the canvas), or on what follows
  // its `@`
  const surface = (name: string): Rgb => {
    const [top, under] = name.split('@');
    const c = colour(top);
    if (opaque(c)) return c;
    if (under) return over(c, surface(under));
    return over(c, top.startsWith('sidebar-') ? colour('canvas') : page);
  };
  const measure = (checks: Check[], into: Result[], all: boolean) => {
    for (const check of checks) {
      const { group, foreground, surfaces } = check;
      for (const name of surfaces) {
        const min = needs(theme, foreground, check.min);
        const ground = surface(name);
        const ink = colour(foreground);
        const shown = opaque(ink) ? ink : over(ink, ground);
        const ratio = wcagContrast(shown, ground);
        checked++;
        if (all || ratio < min) {
          into.push({
            key: `${theme} ${foreground} on ${name}`,
            group,
            theme,
            foreground,
            surface: name,
            colours: `${formatHex(shown)} on ${formatHex(ground)}`,
            ratio,
            min,
          });
        }
      }
    }
  };
  measure(CHECKS, failures, false);
  measure(BOUNDARIES, boundaries, true);
}

const failed = new Set(failures.map((f) => f.key));
const unexpected = failures.filter((f) => !(f.key in KNOWN_FAILURES));
const known = failures.filter((f) => f.key in KNOWN_FAILURES);
const fixed = Object.keys(KNOWN_FAILURES).filter((key) => !failed.has(key));

function table(rows: Result[], note: (r: Result) => string) {
  const head = ['theme', 'foreground', 'surface', 'colours', 'ratio', 'needs', ''];
  const body = rows.map((r) => [
    r.theme,
    r.foreground,
    r.surface,
    r.colours,
    `${r.ratio.toFixed(2)}:1`,
    `${r.min}:1`,
    note(r),
  ]);
  const widths = head.map((_, i) => Math.max(...[head, ...body].map((row) => row[i].length)));
  for (const row of [head, ...body]) {
    console.log(
      '  ' +
        row
          .map((cell, i) => cell.padEnd(widths[i]))
          .join('  ')
          .trimEnd(),
    );
  }
}

console.log(`Checked ${checked} pairs in ${SOURCE}.`);
console.log(
  '\nBoundaries (reported, not failed: 1.4.11 asks 3:1 where the edge is how a control is found):',
);
table(boundaries, (r) => (r.ratio < r.min ? 'under 3:1' : ''));
if (known.length > 0) {
  console.log(`\n${known.length} known failures, each with the step that fixes it:`);
  table(known, (r) => KNOWN_FAILURES[r.key]);
}
if (fixed.length > 0) {
  console.log(`\nThese known failures now pass; take them off KNOWN_FAILURES:`);
  for (const key of fixed) console.log(`  ${key}`);
}
if (unexpected.length > 0) {
  console.log(`\n${unexpected.length} pairs fail:`);
  table(unexpected, () => '');
  process.exitCode = 1;
} else {
  console.log('\nNo new failures.');
}
