import { expect, it } from 'vitest';
import { durationMs, formatAgo, formatDuration } from './time';

it.each([
  [0, '0.0s'],
  [3_040, '3.0s'],
  [59_949, '59.9s'],
  [59_960, '1m 00s'],
  [125_000, '2m 05s'],
  [3_599_900, '1h 00m'],
  [3_720_000, '1h 02m'],
])('formats %i ms as %s', (ms, expected) => expect(formatDuration(ms)).toBe(expected));

it('never shows negative times when clocks differ', () => {
  const later = new Date(10_000).toISOString();
  expect(durationMs(later, null, 5_000)).toBe(0);
  expect(formatAgo(later, 5_000)).toBe('just now');
  expect(durationMs(null, null, 5_000)).toBeNull();
});
