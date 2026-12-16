import { readFileSync } from 'node:fs';
import { formatHex, interpolate } from 'culori';
import { describe, expect, it } from 'vitest';
import { clip, parseColour, resolveColour, toHex } from '../lib/colour.mts';

describe('toHex', () => {
  // Tailwind v4's published hex for each step: its oklch colour, clipped to sRGB
  it.each([
    ['oklch(98.5% 0 0)', '#fafafa'], // neutral-50
    ['oklch(14.5% 0 0)', '#0a0a0a'], // neutral-950
    ['oklch(63.7% 0.237 25.331)', '#fb2c36'], // red-500, outside sRGB
    ['oklch(57.7% 0.245 27.325)', '#e7000b'], // red-600, outside sRGB
    ['oklch(82.8% 0.189 84.429)', '#ffb900'], // amber-400: CSS Color 4's gamut mapping gives #ffba00
    ['oklch(76.9% 0.188 70.08)', '#fe9a00'], // amber-500: gamut mapping gives #fd9a00
    ['oklch(72.3% 0.219 149.579)', '#00c950'], // green-500: gamut mapping gives #00c951
    ['oklch(69.6% 0.17 162.48)', '#00bc7d'], // emerald-500
    ['oklch(62.3% 0.214 259.815)', '#2b7fff'], // blue-500, outside sRGB
    ['oklch(58.5% 0.233 277.117)', '#615fff'], // indigo-500
    ['oklch(49.1% 0.27 292.581)', '#7008e7'], // violet-700
    ['oklch(65.6% 0.241 354.308)', '#f6339a'], // pink-500
  ])('%s is %s', (oklch, hex) => {
    expect(toHex(oklch)).toBe(hex);
  });

  it('keeps hex as it is', () => {
    expect(toHex('#ffffff')).toBe('#ffffff');
    expect(toHex('#000000')).toBe('#000000');
  });

  it('refuses what is not a colour', () => {
    expect(() => toHex('var(--red-500)')).toThrow(/can't read/);
  });

  it('writes every palette step in tokens.json as a colour in sRGB', () => {
    const tokens = JSON.parse(readFileSync('docs/design-system/tokens.json', 'utf8')) as {
      color: { tokens: { name: string; value: unknown }[] };
    };
    const steps = tokens.color.tokens.filter(
      (t): t is { name: string; value: string } =>
        typeof t.value === 'string' && t.value.startsWith('oklch('),
    );
    expect(steps.length).toBeGreaterThan(100);
    for (const step of steps) expect(toHex(step.value), step.name).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('clip', () => {
  it('holds each channel to 0–1', () => {
    const red = clip(parseColour('oklch(63.7% 0.237 25.331)'));
    for (const channel of [red.r, red.g, red.b]) {
      expect(channel).toBeGreaterThanOrEqual(0);
      expect(channel).toBeLessThanOrEqual(1);
    }
  });
});

describe('resolveColour', () => {
  const vars = new Map([
    ['red-500', 'oklch(63.7% 0.237 25.331)'],
    ['white', '#ffffff'],
    ['black', '#000000'],
    ['danger', 'var(--red-500)'],
    ['tint', 'color-mix(in oklab, var(--danger) 10%, transparent)'],
    ['note', 'var(--white) /* a comment */'],
  ]);
  const hex = (value: string) => formatHex(clip(resolveColour(value, vars)));

  it('follows var() to the colour it ends at', () => {
    expect(hex('var(--danger)')).toBe('#fb2c36');
    expect(hex('var(--note)')).toBe('#ffffff');
  });

  it('reads a token at an opacity as the same colour at that alpha, in oklab or srgb', () => {
    for (const space of ['oklab', 'srgb']) {
      const colour = clip(
        resolveColour(`color-mix(in ${space}, var(--red-500) 12.5%, transparent)`, vars),
      );
      expect(formatHex(colour)).toBe('#fb2c36');
      expect(colour.alpha).toBeCloseTo(0.125);
    }
  });

  it('mixes two colours in oklab', () => {
    const expected = formatHex(interpolate(['#ffffff', '#000000'], 'oklab')(0.25));
    expect(hex('color-mix(in oklab, var(--white) 75%, var(--black))')).toBe(expected);
    expect(hex('color-mix(in oklab, var(--white) 75%, black)')).toBe(expected);
    // oklab's middle grey is darker than sRGB's
    expect(hex('color-mix(in oklab, white 50%, black)')).toBe('#636363');
    expect(hex('color-mix(in srgb, white 50%, black)')).toBe('#808080');
  });

  it('takes the percentage on either colour, or 50% each without one', () => {
    expect(hex('color-mix(in oklab, white, black 25%)')).toBe(
      hex('color-mix(in oklab, white 75%, black)'),
    );
    expect(hex('color-mix(in oklab, white, black)')).toBe('#636363');
  });

  it('mixes a translucent colour with premultiplied alpha', () => {
    const colour = resolveColour('color-mix(in oklab, var(--tint) 50%, transparent)', vars);
    expect(formatHex(clip(colour))).toBe('#fb2c36');
    expect(colour.alpha).toBeCloseTo(0.05);
  });

  it('reads a percentage held in a var()', () => {
    const withAmount = new Map([...vars, ['amount', '75%'], ['alias', 'var(--amount)']]);
    expect(
      formatHex(clip(resolveColour('color-mix(in oklab, white var(--alias), black)', withAmount))),
    ).toBe(hex('color-mix(in oklab, white 75%, black)'));
    expect(() => resolveColour('color-mix(in oklab, white var(--nope), black)', vars)).toThrow(
      /--nope is not defined/,
    );
  });

  it('reads a mix nested in a mix', () => {
    expect(
      hex('color-mix(in oklab, color-mix(in oklab, white 50%, black) 100%, transparent)'),
    ).toBe('#636363');
  });

  it('refuses an undefined token and a mix it cannot read', () => {
    expect(() => hex('var(--missing)')).toThrow(/--missing is not defined/);
    expect(() => hex('color-mix(in oklab, white 30%, black 30%)')).toThrow(/add up/);
    expect(() => hex('color-mix(in hsl, white 30%, black)')).toThrow(/can't read/);
  });
});
