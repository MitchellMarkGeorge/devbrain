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
