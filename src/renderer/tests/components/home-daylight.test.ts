import { describe, expect, it } from 'vitest';
import { daylightAt, hourOf } from '@renderer/components/home/HomeBackdrop/daylight';

/** A light's colour as how much of each swatch is in it, so two mixes can be compared. */
function parts(from: string, to: string, mix: number): Record<string, number> {
  const colours: Record<string, number> = {};
  colours[from] = (colours[from] ?? 0) + (1 - mix);
  colours[to] = (colours[to] ?? 0) + mix;
  return colours;
}

/** How far apart two lights are: their strengths, and their colours weighted by strength. */
function distance(a: number, b: number): number {
  const before = daylightAt(a);
  const after = daylightAt(b);
  // where the sun is and how wide only show while it is lit
  const lit = Math.max(before.sunStrength, after.sunStrength) > 0;
  const sun =
    Math.abs(before.sunStrength - after.sunStrength) +
    (lit ? Math.abs(before.sunWidth - after.sunWidth) + Math.abs(before.sunX - after.sunX) : 0);
  const sky = Math.abs(before.skyStrength - after.skyStrength);
  const sunBefore = parts(before.sunFrom, before.sunTo, before.mix);
  const sunAfter = parts(after.sunFrom, after.sunTo, after.mix);
  const skyBefore = parts(before.skyFrom, before.skyTo, before.mix);
  const skyAfter = parts(after.skyFrom, after.skyTo, after.mix);
  const shift = (x: Record<string, number>, y: Record<string, number>, strength: number) =>
    [...new Set([...Object.keys(x), ...Object.keys(y)])].reduce(
      (sum, colour) => sum + Math.abs((x[colour] ?? 0) - (y[colour] ?? 0)) * strength,
      0,
    );
  return (
    sun +
    sky +
    shift(sunBefore, sunAfter, Math.max(before.sunStrength, after.sunStrength)) +
    shift(skyBefore, skyAfter, Math.max(before.skyStrength, after.skyStrength))
  );
}

describe('daylightAt', () => {
  it('draws the morning in amber at the left, under a pink sky', () => {
    const light = daylightAt(8);
    expect([light.sunFrom, light.sunTo]).toEqual(['amber', 'amber']);
    expect([light.skyFrom, light.skyTo]).toEqual(['pink', 'pink']);
    expect(light.sunX).toBeLessThan(30);
    expect(light.sunStrength).toBeGreaterThan(15);
  });

  it('draws the afternoon in a wide blue near the middle', () => {
    const light = daylightAt(14.5);
    expect([light.sunFrom, light.sunTo]).toEqual(['blue', 'blue']);
    expect(light.sunWidth).toBe(75);
    expect(light.sunX).toBeGreaterThan(40);
    expect(light.sunX).toBeLessThan(60);
  });

  it('draws the evening in red at the right, under an indigo sky', () => {
    const light = daylightAt(20);
    expect([light.sunFrom, light.sunTo]).toEqual(['red', 'red']);
    expect([light.skyFrom, light.skyTo]).toEqual(['indigo', 'indigo']);
    expect(light.sunX).toBeGreaterThan(80);
  });

  it('has no sun at night, only the indigo sky', () => {
    for (const hour of [23, 0, 2, 4.9]) {
      const light = daylightAt(hour);
      expect(light.sunStrength).toBe(0);
      expect([light.skyFrom, light.skyTo]).toEqual(['indigo', 'indigo']);
      expect(light.skyStrength).toBe(10);
    }
  });

  it('never jumps from one minute to the next, through noon, 6 PM and midnight', () => {
    const minute = 1 / 60;
    for (let hour = 0; hour < 24; hour += minute) {
      expect(distance(hour, hour + minute)).toBeLessThan(1);
    }
    // the last minute of the day is drawn as the first
    expect(distance(24 - minute, 0)).toBeLessThan(1);
  });

  it('keeps the sun on the page', () => {
    for (let hour = 0; hour < 24; hour += 0.25) {
      const { sunX, mix } = daylightAt(hour);
      expect(sunX).toBeGreaterThanOrEqual(5);
      expect(sunX).toBeLessThanOrEqual(95);
      expect(mix).toBeGreaterThanOrEqual(0);
      expect(mix).toBeLessThanOrEqual(1);
    }
  });
});

describe('hourOf', () => {
  it('reads the hour with its minutes as a fraction', () => {
    expect(hourOf(new Date(2026, 5, 22, 9, 30))).toBe(9.5);
    expect(hourOf(new Date(2026, 5, 22, 0, 0))).toBe(0);
    expect(hourOf(new Date(2026, 5, 22, 23, 45))).toBe(23.75);
  });
});
