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

// the window's surfaces (`canvas` under the sidebar, `panel` the page, `overlay` the glass, drawn
// here over the page, and `dialog`), then the page's: `row-selected` is a tint over the page (a
// hovered or selected row)
const SURFACES = [
  'canvas',
  'panel',
  'overlay',
  'dialog',
  'card',
  'muted',
  'secondary',
  'item-hover',
  'row-selected',
];
// the glyphs and controls sit on the page, on cards and on a hovered row
const GLYPH_SURFACES = ['panel', 'card', 'row-selected'];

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
    'danger',
    'warning',
    'date-today',
    'date-overdue',
  ].map((foreground) => ({ foreground, surfaces: SURFACES, min: TEXT })),
  // each surface's own text
  { foreground: 'segment-foreground', surfaces: ['panel', 'muted', 'card'], min: TEXT },
  { foreground: 'row-selected-foreground', surfaces: ['row-selected'], min: TEXT },
  // the sidebar's labels on its hovered and current item
  { foreground: 'muted-foreground', surfaces: ['sidebar-accent'], min: TEXT },
  { foreground: 'foreground-strong', surfaces: ['sidebar-accent'], min: TEXT },
  // the sidebar's meeting card: its title and its countdown, amber, on the control surface's fill
  { foreground: 'foreground-strong', surfaces: ['control-fill-hover'], min: TEXT },
  { foreground: 'date-today', surfaces: ['control-fill-hover'], min: TEXT },
  { foreground: 'on-primary', surfaces: ['primary'], min: TEXT },
  // the accent as text (a link, a live figure) on the window's surfaces
  { foreground: 'accent', surfaces: ['canvas', 'panel', 'dialog'], min: TEXT },
  // focus and control state
  { foreground: 'ring', surfaces: ['panel', 'card', 'dialog'], min: NON_TEXT },
  { foreground: 'focus-ring', surfaces: ['canvas', 'panel', 'card', 'dialog'], min: NON_TEXT },
  // a checkbox's edge when it is there to be found (hover, focus): its rest is subdued on purpose
  {
    foreground: 'check-edge-hover',
    surfaces: ['panel', 'card', 'dialog', 'row-selected'],
    min: NON_TEXT,
  },
  { foreground: 'primary', surfaces: ['panel', 'card', 'dialog'], min: NON_TEXT },
  // a checked checkbox or chosen radio: the accent box on its surfaces, its mark on the accent
  { foreground: 'accent', surfaces: ['card', 'row-selected'], min: NON_TEXT },
  { foreground: 'on-accent', surfaces: ['accent'], min: NON_TEXT },
  // a placeholder stands for text not yet written, a step quieter than the muted tier: it must
  // still read (3:1) on the surfaces fields and editors sit on
  {
    foreground: 'placeholder-foreground',
    surfaces: ['panel', 'card', 'dialog', 'muted'],
    min: NON_TEXT,
  },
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
const KNOWN_FAILURES: Record<string, string> = {};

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
  const page = colour('panel');
  // a translucent surface is drawn on the page; the sidebar's active item on the canvas
  const surface = (name: string) => {
    const c = colour(name);
    if (opaque(c)) return c;
    return over(c, name.startsWith('sidebar-') ? colour('canvas') : page);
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
