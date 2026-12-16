import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Heading } from '../../layout/Heading';
import { Text } from '../../layout/Text';
import { storyDate } from '../../lib/story-dates';
import { HomeBackdrop } from './HomeBackdrop';

/** A time on the story's day at an hour with a fraction: 9.5 is 9:30 AM. */
function atHour(hour: number): Date {
  return storyDate(0, Math.floor(hour), Math.round((hour % 1) * 60));
}

function clock(time: Date) {
  return time.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** The backdrop at the size of Home's page in the default window, with the time it is drawn for. */
function Sample({ now }: { now: Date }) {
  return (
    <div
      style={{
        display: 'flex',
        width: 960,
        height: 640,
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-lg)',
        background: 'var(--panel)',
      }}
    >
      <HomeBackdrop now={now} style={{ alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <Heading level={1}>{clock(now)}</Heading>
        <Text tone="muted">The light behind Home at this time of day.</Text>
      </HomeBackdrop>
    </div>
  );
}

const meta = {
  title: 'Home/HomeBackdrop',
  component: HomeBackdrop,
  args: { now: atHour(9) },
  render: ({ now }) => <Sample now={now} />,
} satisfies Meta<typeof HomeBackdrop>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 9 AM: amber at the left, under a pink sky. */
export const Morning: Story = {};

/** 2:30 PM: a wide blue overhead. */
export const Afternoon: Story = { args: { now: atHour(14.5) } };

/** 7:30 PM: red at the right, into indigo. */
export const Evening: Story = { args: { now: atHour(19.5) } };

/** 1 AM: no sun, only a dim indigo sky. */
export const Night: Story = { args: { now: atHour(1) } };

/** Noon: the quiet point, between the morning's light fading and the afternoon's coming up. */
export const Noon: Story = { args: { now: atHour(12) } };

/** The light theme draws the same light at 2.25 times the strength. */
export const Light: Story = { globals: { theme: 'light' }, args: { now: atHour(19.5) } };

/** Drag **hour** in Controls through the day. */
export const ThroughTheDay: StoryObj<{ hour: number }> = {
  args: { hour: 9 },
  argTypes: { hour: { control: { type: 'range', min: 0, max: 23.75, step: 0.25 } } },
  render: ({ hour }) => <Sample now={atHour(hour)} />,
};

/** How long a playing day takes. */
const DAY_MS = 30_000;

function PlayingDay() {
  const [hour, setHour] = useState(4);
  useEffect(() => {
    const started = performance.now();
    let frame = requestAnimationFrame(function tick(time) {
      setHour((4 + ((time - started) / DAY_MS) * 24) % 24);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  // to the second here, so the day plays smoothly; the app moves it once a minute
  const now = storyDate(0, 0, 0);
  now.setSeconds(Math.floor(hour * 3600));
  return <Sample now={now} />;
}

/** A whole day in 30 seconds, from 4 AM. */
export const Playing: Story = { render: () => <PlayingDay /> };

/**
 * Reduced motion (the `motion: reduce` toolbar global, as `prefers-reduced-motion`): the lights
 * stand still at their resting strength, where the time of day puts them.
 */
export const ReducedMotion: Story = {
  name: 'Reduced motion',
  globals: { motion: 'reduce' },
};
