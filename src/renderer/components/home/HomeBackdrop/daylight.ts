/** A swatch a light is drawn in. */
type LightColor = 'amber' | 'blue' | 'indigo' | 'pink' | 'red';

/** A point of the day: the sun's colour, strength (%) and width (%), and the sky's. */
interface DayPoint {
  hour: number;
  sun: LightColor;
  sunStrength: number;
  sunWidth: number;
  sky: LightColor;
  skyStrength: number;
}

/**
 * The day, as the points the light passes through: amber rising with a pink sky, a wide blue
 * overhead in the afternoon, red setting into indigo, and only a dim indigo sky at night. The
 * first and last are the same, so midnight has no cut.
 */
const DAY: readonly DayPoint[] = [
  { hour: 0, sun: 'indigo', sunStrength: 0, sunWidth: 50, sky: 'indigo', skyStrength: 10 },
  { hour: 5, sun: 'amber', sunStrength: 0, sunWidth: 50, sky: 'indigo', skyStrength: 10 },
  { hour: 7, sun: 'amber', sunStrength: 18, sunWidth: 50, sky: 'pink', skyStrength: 10 },
  { hour: 10, sun: 'amber', sunStrength: 16, sunWidth: 55, sky: 'pink', skyStrength: 8 },
  // the morning's light fades before the afternoon's comes up, so amber never turns into blue
  { hour: 11.5, sun: 'amber', sunStrength: 5, sunWidth: 65, sky: 'pink', skyStrength: 6 },
  { hour: 12.5, sun: 'blue', sunStrength: 6, sunWidth: 75, sky: 'blue', skyStrength: 5 },
  { hour: 13.5, sun: 'blue', sunStrength: 16, sunWidth: 75, sky: 'blue', skyStrength: 5 },
  { hour: 16, sun: 'blue', sunStrength: 16, sunWidth: 75, sky: 'blue', skyStrength: 5 },
  { hour: 19, sun: 'red', sunStrength: 16, sunWidth: 50, sky: 'indigo', skyStrength: 14 },
  { hour: 21, sun: 'red', sunStrength: 10, sunWidth: 50, sky: 'indigo', skyStrength: 14 },
  { hour: 22.5, sun: 'indigo', sunStrength: 0, sunWidth: 50, sky: 'indigo', skyStrength: 10 },
  { hour: 24, sun: 'indigo', sunStrength: 0, sunWidth: 50, sky: 'indigo', skyStrength: 10 },
];

/** The sun crosses the top of the page between these hours. */
const SUNRISE = 5;
const SUNSET = 22;

/** What `HomeBackdrop` draws at one time of day. */
export interface Daylight {
  /** how far the hour is from the point of the day before it to the one after, 0 to 1 */
  mix: number;
  /** the sun's centre across the page, in % of its width: 5 at sunrise, 95 at sunset */
  sunX: number;
  /** the sun's colour at the point before and the point after; drawn `mix` of the way between */
  sunFrom: LightColor;
  sunTo: LightColor;
  /** how much of the sun's colour is drawn, in % */
  sunStrength: number;
  /** the sun's radius across the page, in % of its width */
  sunWidth: number;
  skyFrom: LightColor;
  skyTo: LightColor;
  skyStrength: number;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** The light at an hour of the day: 0 to 24, with fractions (9.5 is 9:30 AM). */
export function daylightAt(hour: number): Daylight {
  const next = Math.max(
    1,
    DAY.findIndex((point) => point.hour > hour),
  );
  const from = DAY[next - 1];
  const to = DAY[next];
  const mix = clamp((hour - from.hour) / (to.hour - from.hour));
  const between = (a: number, b: number) => a + (b - a) * mix;
  return {
    mix,
    sunX: 5 + clamp((hour - SUNRISE) / (SUNSET - SUNRISE)) * 90,
    sunFrom: from.sun,
    sunTo: to.sun,
    sunStrength: between(from.sunStrength, to.sunStrength),
    sunWidth: between(from.sunWidth, to.sunWidth),
    skyFrom: from.sky,
    skyTo: to.sky,
    skyStrength: between(from.skyStrength, to.skyStrength),
  };
}

/** The hour of the day a time falls at, with its minutes and seconds as a fraction. */
export function hourOf(time: Date): number {
  return time.getHours() + time.getMinutes() / 60 + time.getSeconds() / 3600;
}
