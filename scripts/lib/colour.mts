import { clampRgb, converter, formatHex, parse, type Color, type Rgb } from 'culori';

/**
 * The colour maths the token scripts share: reading a token's CSS colour, mixing it as
 * `color-mix()` does, and clipping it to sRGB, as an sRGB screen shows it.
 *
 * The palette is Tailwind's oklch values, some of them outside sRGB. Clipping each channel to
 * 0–1 gives the hex Tailwind publishes for every step (the CSS Color 4 gamut mapping, which keeps
 * the lightness and lowers the chroma, differs from it by a level on amber-400, amber-500 and
 * green-500), and it is the conservative case for contrast: what an sRGB screen shows.
 */

const toRgb = converter('rgb');
const toOklab = converter('oklab');

/** A CSS colour (`oklch(…)`, `#rrggbb`, a keyword), as culori reads it. */
export function parseColour(css: string): Color {
  const value = css.trim();
  // culori reads it too, but as its own mode; this is the colour CSS mixes it as
  if (value === 'transparent') return { mode: 'rgb', r: 0, g: 0, b: 0, alpha: 0 };
  const colour = parse(value);
  if (!colour) throw new Error(`can't read the colour ${css}`);
  return colour;
}

/** A colour clipped to sRGB: each channel held to 0–1. */
export function clip(colour: Color): Rgb {
  return clampRgb(toRgb(colour));
}

/** A CSS colour as `#rrggbb`, clipped to sRGB. */
export function toHex(css: string): string {
  return formatHex(clip(parseColour(css)));
}

type Space = 'oklab' | 'srgb';

/**
 * `color-mix(in <space>, a p%, b)`: `a` takes p% and `b` the rest, with premultiplied alpha, as
 * CSS Color 5 mixes. Mixing with `transparent` keeps `a`'s colour at p% of its alpha, in any space.
 */
export function mix(space: Space, a: Color, b: Color, percent: number): Color {
  const p = percent / 100;
  const alphaA = a.alpha ?? 1;
  const alphaB = b.alpha ?? 1;
  const alpha = alphaA * p + alphaB * (1 - p);
  const blend = (x: number, y: number) =>
    alpha === 0 ? 0 : (x * alphaA * p + y * alphaB * (1 - p)) / alpha;
  if (space === 'oklab') {
    const [x, y] = [toOklab(a), toOklab(b)];
    return {
      mode: 'oklab',
      l: blend(x.l, y.l),
      a: blend(x.a, y.a),
      b: blend(x.b, y.b),
      alpha,
    };
  }
  const [x, y] = [toRgb(a), toRgb(b)];
  return {
    mode: 'rgb',
    r: blend(x.r, y.r),
    g: blend(x.g, y.g),
    b: blend(x.b, y.b),
    alpha,
  };
}

/**
 * A token's colour, unclipped: `var(--name)` is followed through `vars`, `color-mix(in oklab, X
 * N%, Y)` (or `in srgb`, as an older tokens.css wrote it) is mixed, its percentage written as `N%`
 * or as a `var()` holding one (`event-tint-amount`), and anything else is read as a CSS colour. Clip the result (`clip`) to measure it.
 */
export function resolveColour(value: string, vars: ReadonlyMap<string, string>): Color {
  const v = value.replace(/\/\*.*?\*\//g, '').trim();
  const ref = /^var\(--([\w-]+)\)$/.exec(v);
  if (ref) {
    const next = vars.get(ref[1]);
    if (next === undefined) throw new Error(`--${ref[1]} is not defined`);
    return resolveColour(next, vars);
  }
  const colourMix = /^color-mix\(\s*in (oklab|srgb),\s*([\s\S]+)\)$/.exec(v);
  if (colourMix) {
    const [, space, args] = colourMix;
    const parts = splitArguments(args);
    if (parts.length !== 2) throw new Error(`can't read ${v}: it mixes ${parts.length} colours`);
    const [first, second] = parts.map((part): { colour: string; percent?: number } => {
      const amount = /^([\s\S]+?)\s+(\d+(?:\.\d+)?%|var\(--[\w-]+\))$/.exec(part);
      return amount
        ? { colour: amount[1], percent: percentage(amount[2], vars) }
        : { colour: part };
    });
    if (second.percent !== undefined && first.percent === undefined) {
      first.percent = 100 - second.percent;
    }
    if (first.percent === undefined) first.percent = 50;
    if (second.percent !== undefined && first.percent + second.percent !== 100) {
      throw new Error(`can't read ${v}: its percentages don't add up to 100%`);
    }
    return mix(
      space as Space,
      resolveColour(first.colour, vars),
      resolveColour(second.colour, vars),
      first.percent,
    );
  }
  return parseColour(v);
}

/** A mix's percentage, written as `N%` or as a `var()` holding one (`event-tint-amount`). */
function percentage(value: string, vars: ReadonlyMap<string, string>): number {
  const ref = /^var\(--([\w-]+)\)$/.exec(value);
  if (ref) {
    const next = vars.get(ref[1]);
    if (next === undefined) throw new Error(`--${ref[1]} is not defined`);
    return percentage(next.replace(/\/\*.*?\*\//g, '').trim(), vars);
  }
  const amount = /^(\d+(?:\.\d+)?)%$/.exec(value);
  if (!amount) throw new Error(`can't read the percentage ${value}`);
  return Number(amount[1]);
}

/** The top-level, comma-separated arguments of a CSS function's body. */
function splitArguments(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '(') depth++;
    else if (body[i] === ')') depth--;
    else if (body[i] === ',' && depth === 0) {
      parts.push(body.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(body.slice(start).trim());
  return parts;
}
