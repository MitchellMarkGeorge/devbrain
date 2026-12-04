import { useEffect, useState, type CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { HomeScreen } from './HomeScreens';
import styles from './HomeBackground.module.css';

/**
 * An exploration, not a designed screen: Home with a gradient behind its column, its lights
 * drifting and breathing slowly (still under reduced motion). Nothing here is in the app or in
 * Figma.
 */
const meta = {
  title: 'Screens/Home/Background gradient',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** A soft light from the top of the page in the workspace's colour (SurveyMonkey's green). */
export const Glow: Story = { render: () => <HomeScreen contentClassName={styles.glow} /> };

/** Indigo, blue and pink meeting behind the header. */
export const Aurora: Story = { render: () => <HomeScreen contentClassName={styles.aurora} /> };

/** No colour: the page a little lighter at the top. */
export const Wash: Story = { render: () => <HomeScreen contentClassName={styles.wash} /> };

/** The time of day: a morning's pink and amber in opposite corners. */
export const Dawn: Story = { render: () => <HomeScreen contentClassName={styles.dawn} /> };

/** Glow in the light theme. */
export const GlowLight: Story = {
  globals: { theme: 'light' },
  render: () => <HomeScreen contentClassName={styles.glow} />,
};

/** Aurora in the light theme. */
export const AuroraLight: Story = {
  globals: { theme: 'light' },
  render: () => <HomeScreen contentClassName={styles.aurora} />,
};

/** Glow at the app's default window, 1200 × 800. */
export const GlowDefaultWindow: Story = {
  render: () => <HomeScreen width={1200} height={800} contentClassName={styles.glow} />,
};

/*
 * ---------- the time of day ----------
 * The gradient follows the greeting: one light crossing the top of the page through the day.
 */

/** 5 AM to noon: amber rising at the left, into pink. */
export const Morning: Story = {
  render: () => <HomeScreen contentClassName={styles.morning} />,
};

/** Noon to 6 PM: a blue sky overhead. */
export const Afternoon: Story = {
  render: () => <HomeScreen greeting="Good afternoon" contentClassName={styles.afternoon} />,
};

/** 6 PM to 10 PM: red setting at the right, into indigo. */
export const Evening: Story = {
  render: () => <HomeScreen greeting="Good evening" contentClassName={styles.evening} />,
};

/** 10 PM to 5 AM: no light, only a dim indigo. The greeting stays "Good evening". */
export const Night: Story = {
  render: () => <HomeScreen greeting="Good evening" contentClassName={styles.night} />,
};

/** Morning in the light theme. */
export const MorningLight: Story = {
  globals: { theme: 'light' },
  render: () => <HomeScreen contentClassName={styles.morning} />,
};

/** Evening in the light theme. */
export const EveningLight: Story = {
  globals: { theme: 'light' },
  render: () => <HomeScreen greeting="Good evening" contentClassName={styles.evening} />,
};

/*
 * ---------- through the day ----------
 * The four periods as one gradient worked out from the hour, so nothing cuts at noon or 6 PM: a
 * sun crossing the top of the page from 5 AM to 10 PM, and a wider sky behind it.
 */

/** A point of the day: the sun's colour, strength (%) and width (%), and the sky's. */
interface DayPoint {
  hour: number;
  sun: string;
  sunStrength: number;
  sunWidth: number;
  sky: string;
  skyStrength: number;
}

const DAY: DayPoint[] = [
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

const SUNRISE = 5;
const SUNSET = 22;

/** The properties `.daylight` draws from, for an hour of the day (0 to 24, fractions allowed). */
function daylight(hour: number): CSSProperties {
  const next = Math.max(
    1,
    DAY.findIndex((point) => point.hour > hour),
  );
  const from = DAY[next - 1];
  const to = DAY[next];
  const t = Math.min(1, Math.max(0, (hour - from.hour) / (to.hour - from.hour)));
  const between = (a: number, b: number) => a + (b - a) * t;
  const crossed = Math.min(1, Math.max(0, (hour - SUNRISE) / (SUNSET - SUNRISE)));
  return {
    '--day-mix': `${t * 100}%`,
    '--sun-x': `${5 + crossed * 90}%`,
    '--sun-from': `var(--swatch-${from.sun})`,
    '--sun-to': `var(--swatch-${to.sun})`,
    '--sun-strength': `${between(from.sunStrength, to.sunStrength)}%`,
    '--sun-width': `${between(from.sunWidth, to.sunWidth)}%`,
    '--sky-from': `var(--swatch-${from.sky})`,
    '--sky-to': `var(--swatch-${to.sky})`,
    '--sky-strength': `${between(from.skyStrength, to.skyStrength)}%`,
  } as CSSProperties;
}

/** The app's greeting hours (`greetingAt`). */
function greetingAt(hour: number) {
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function clock(hour: number) {
  const minutes = Math.floor((hour % 24) * 60);
  const h = Math.floor(minutes / 60);
  return `${h % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function DaylightScreen({ hour }: { hour: number }) {
  return (
    // the properties are inherited, so the page's scroller reads them from here
    <div style={daylight(hour)}>
      <HomeScreen greeting={greetingAt(hour)} contentClassName={styles.daylight} />
    </div>
  );
}

/** Drag **hour** in Controls through the day: the sun rises at 5 AM and is gone by 10:30 PM. */
export const ThroughTheDay: StoryObj<{ hour: number }> = {
  args: { hour: 9 },
  argTypes: { hour: { control: { type: 'range', min: 0, max: 24, step: 0.25 } } },
  render: ({ hour }) => <DaylightScreen hour={hour} />,
};

/** How long a playing day takes. */
const DAY_MS = 30_000;

function PlayingDay() {
  const [hour, setHour] = useState(4);
  useEffect(() => {
    const started = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      setHour((4 + ((now - started) / DAY_MS) * 24) % 24);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div style={{ position: 'relative', width: 1440 }}>
      <DaylightScreen hour={hour} />
      <span className={styles.clock}>{clock(hour)}</span>
    </div>
  );
}

/** A whole day in 30 seconds, from 4 AM, with the hour it has reached under the footer. */
export const ThroughTheDayPlaying: Story = { render: () => <PlayingDay /> };
