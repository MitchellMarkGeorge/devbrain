import { readFileSync } from 'node:fs';
import { blend, converter, formatHex, wcagContrast, type Rgb } from 'culori';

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
 * `var()` and `color-mix(in srgb, X N%, transparent)` are resolved as the generator writes them;
 * culori parses, blends and measures the colours (its `wcagContrast` is WCAG 2's ratio). A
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

// the page's surfaces; `row-selected` is a tint over the page (a hovered or selected row)
const SURFACES = ['background', 'card', 'popover', 'muted', 'secondary', 'accent', 'row-selected'];
// the glyphs and controls sit on the page, on cards and on a hovered row
const GLYPH_SURFACES = ['background', 'card', 'row-selected'];

interface Check {
  foreground: string;
  surfaces: string[];
  min: number;
}

const CHECKS: Check[] = [
  // the text tiers, which go on any surface
  ...[
    'foreground-strong',
    'foreground',
    'muted-foreground',
    'subtle-foreground',
    'destructive',
    'warning',
    'date-today',
    'date-overdue',
  ].map((foreground) => ({ foreground, surfaces: SURFACES, min: TEXT })),
  // each surface's own text
  { foreground: 'card-foreground', surfaces: ['card'], min: TEXT },
  { foreground: 'popover-foreground', surfaces: ['popover', 'accent'], min: TEXT },
  { foreground: 'secondary-foreground', surfaces: ['secondary'], min: TEXT },
  { foreground: 'accent-foreground', surfaces: ['accent'], min: TEXT },
  { foreground: 'primary-foreground', surfaces: ['primary'], min: TEXT },
  { foreground: 'segment-foreground', surfaces: ['background', 'muted', 'card'], min: TEXT },
  { foreground: 'row-selected-foreground', surfaces: ['row-selected'], min: TEXT },
  { foreground: 'sidebar-foreground', surfaces: ['sidebar', 'sidebar-accent'], min: TEXT },
  { foreground: 'sidebar-accent-foreground', surfaces: ['sidebar-accent'], min: TEXT },
  // focus and control state
  { foreground: 'ring', surfaces: ['background', 'card', 'popover'], min: NON_TEXT },
  { foreground: 'primary', surfaces: ['background', 'card', 'popover'], min: NON_TEXT },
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
  ].map((foreground) => ({ foreground, surfaces: GLYPH_SURFACES, min: NON_TEXT })),
];

/**
 * Pairs that fail today, as `theme foreground on surface`, each with the step of the Quiet
 * implementation plan (docs/design-system/proposals/quiet/implementation-plan.md) that fixes it. Add to it only with a plan to fix the pair; remove a pair once it passes.
 */
const KNOWN_FAILURES: Record<string, string> = {
  // light's secondary text, neutral-500, is 4.3:1 on the neutral-100 surfaces (and the hovered
  // row, and the sidebar's current item): step 1.1 makes it neutral-600
  'light muted-foreground on muted': '1.1',
  'light muted-foreground on secondary': '1.1',
  'light muted-foreground on accent': '1.1',
  'light muted-foreground on row-selected': '1.1',
  'light subtle-foreground on muted': '1.1',
  'light subtle-foreground on secondary': '1.1',
  'light subtle-foreground on accent': '1.1',
  'light subtle-foreground on row-selected': '1.1',
  'light sidebar-foreground on sidebar-accent': '1.1',
  // light's red text, red-600, is 4.4:1 on the same surfaces: step 1.2 makes it red-700
  'light destructive on muted': '1.2',
  'light destructive on secondary': '1.2',
  'light destructive on accent': '1.2',
  'light destructive on row-selected': '1.2',
  'light date-overdue on muted': '1.2',
  'light date-overdue on secondary': '1.2',
  'light date-overdue on accent': '1.2',
  'light date-overdue on row-selected': '1.2',
  // light's in-progress glyph, amber-600, is 2.9:1 on a hovered row: step 1.2 makes it amber-700
  'light status-in-progress on row-selected': '1.2',
};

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

/**
 * A token's colour: `var()` is followed to its value, `color-mix(in srgb, X N%, transparent)` is X
 * at N% of its alpha (as the generator writes `{token} / N%`), and anything else is parsed by culori.
 */
function resolve(value: string, vars: Map<string, string>): Rgb {
  const v = value.replace(/\/\*.*?\*\//g, '').trim();
  const ref = /^var\(--([\w-]+)\)$/.exec(v);
  if (ref) {
    const next = vars.get(ref[1]);
    if (next === undefined) throw new Error(`--${ref[1]} is not defined`);
    return resolve(next, vars);
  }
  const mix = /^color-mix\(in srgb, (.+) (\d+(?:\.\d+)?)%, transparent\)$/.exec(v);
  if (mix) {
    const colour = resolve(mix[1], vars);
    return { ...colour, alpha: ((colour.alpha ?? 1) * Number(mix[2])) / 100 };
  }
  const colour = toRgb(v);
  if (!colour) throw new Error(`can't resolve ${v}`);
  return colour;
}

const opaque = (colour: Rgb) => (colour.alpha ?? 1) === 1;

/** `top` drawn over the opaque `under`. */
const over = (top: Rgb, under: Rgb): Rgb => toRgb(blend([under, top]));

interface Result {
  key: string;
  theme: Theme;
  foreground: string;
  surface: string;
  colours: string;
  ratio: number;
  min: number;
}

const tokens = themes(readFileSync(SOURCE, 'utf8'));
const failures: Result[] = [];
let checked = 0;

for (const theme of ['dark', 'light'] as const) {
  const vars = tokens[theme];
  const colour = (name: string) => {
    const value = vars.get(name);
    if (value === undefined) throw new Error(`--${name} is not defined in the ${theme} theme`);
    return resolve(value, vars);
  };
  const page = colour('background');
  // a translucent surface is drawn on the page; the sidebar's active item on the sidebar
  const surface = (name: string) => {
    const c = colour(name);
    if (opaque(c)) return c;
    return over(c, name.startsWith('sidebar-') ? colour('sidebar') : page);
  };
  for (const { foreground, surfaces, min } of CHECKS) {
    for (const name of surfaces) {
      const ground = surface(name);
      const ink = colour(foreground);
      const shown = opaque(ink) ? ink : over(ink, ground);
      const ratio = wcagContrast(shown, ground);
      checked++;
      if (ratio < min) {
        failures.push({
          key: `${theme} ${foreground} on ${name}`,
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
if (known.length > 0) {
  console.log(`\n${known.length} known failures, each with the step that fixes it:`);
  table(known, (r) => `step ${KNOWN_FAILURES[r.key]}`);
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
