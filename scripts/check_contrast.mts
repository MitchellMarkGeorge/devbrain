import { readFileSync } from 'node:fs';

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
 * `var()` and `color-mix(in srgb, X N%, transparent)` are resolved as the generator writes them. A
 * translucent surface (the hovered row) is drawn over the page, a translucent foreground over its
 * surface. Pairs that fail and have a planned fix are listed in KNOWN_FAILURES, each with the step
 * that fixes it: they are reported but don't fail the run, so it fails only on a new pair. A known
 * failure that now passes is reported too, so it can be taken off the list.
 */

type Theme = 'dark' | 'light';
type Rgba = [number, number, number, number];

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
 * implementation plan (docs/design-system/proposals/quiet/implementation-plan.md) that fixes it,
 * or `none yet`. Add to it only with a plan to fix the pair; remove a pair once it passes.
 */
const KNOWN_FAILURES: Record<string, string> = {
  // light's secondary text, neutral-500, is 4.3:1 on the neutral-100 surfaces (and the hovered
  // row, and the sidebar's current item): step 1.1
  'light muted-foreground on muted': '1.1',
  'light muted-foreground on secondary': '1.1',
  'light muted-foreground on accent': '1.1',
  'light muted-foreground on row-selected': '1.1',
  'light subtle-foreground on muted': '1.1',
  'light subtle-foreground on secondary': '1.1',
  'light subtle-foreground on accent': '1.1',
  'light subtle-foreground on row-selected': '1.1',
  'light sidebar-foreground on sidebar-accent': '1.1',
  // light's red, red-600, is 4.4:1 on the same surfaces: step 1.1
  'light destructive on muted': '1.1',
  'light destructive on secondary': '1.1',
  'light destructive on accent': '1.1',
  'light destructive on row-selected': '1.1',
  'light date-overdue on muted': '1.1',
  'light date-overdue on secondary': '1.1',
  'light date-overdue on accent': '1.1',
  'light date-overdue on row-selected': '1.1',
  // light's in-progress glyph, amber-600, is 2.9:1 on a hovered row: not planned yet (found Dec 2026)
  'light status-in-progress on row-selected': 'none yet',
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

const NAMED: Record<string, Rgba> = {
  black: [0, 0, 0, 1],
  white: [1, 1, 1, 1],
  transparent: [0, 0, 0, 0],
};

function resolve(value: string, vars: Map<string, string>): Rgba {
  const v = value.replace(/\/\*.*?\*\//g, '').trim();
  const ref = /^var\(--([\w-]+)\)$/.exec(v);
  if (ref) {
    const next = vars.get(ref[1]);
    if (next === undefined) throw new Error(`--${ref[1]} is not defined`);
    return resolve(next, vars);
  }
  const hex = /^#([0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
  }
  if (v in NAMED) return NAMED[v];
  const mix = /^color-mix\(in srgb, (.+) (\d+(?:\.\d+)?)%, transparent\)$/.exec(v);
  if (mix) {
    const [r, g, b, a] = resolve(mix[1], vars);
    return [r, g, b, (a * Number(mix[2])) / 100];
  }
  throw new Error(`can't resolve ${v}`);
}

/** `top` drawn over the opaque `under`. */
function over([r, g, b, a]: Rgba, under: Rgba): Rgba {
  return [r * a + under[0] * (1 - a), g * a + under[1] * (1 - a), b * a + under[2] * (1 - a), 1];
}

function luminance([r, g, b]: Rgba): number {
  const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function hexOf([r, g, b]: Rgba): string {
  return (
    '#' +
    [r, g, b]
      .map((c) =>
        Math.round(c * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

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
    if (c[3] === 1) return c;
    return over(c, name.startsWith('sidebar-') ? colour('sidebar') : page);
  };
  for (const { foreground, surfaces, min } of CHECKS) {
    for (const name of surfaces) {
      const ground = surface(name);
      const ink = colour(foreground);
      const shown = ink[3] === 1 ? ink : over(ink, ground);
      const ratio = contrast(shown, ground);
      checked++;
      if (ratio < min) {
        failures.push({
          key: `${theme} ${foreground} on ${name}`,
          theme,
          foreground,
          surface: name,
          colours: `${hexOf(shown)} on ${hexOf(ground)}`,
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
  table(known, (r) => {
    const step = KNOWN_FAILURES[r.key];
    return /^\d/.test(step) ? `step ${step}` : step;
  });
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
