import { useEffect, useState } from 'react';

/** The current time, updated every second while `isActive`. */
export function useNow(isActive = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!isActive) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [isActive]);
  return now;
}

export function durationMs(start: string | null, end: string | null, now: number) {
  if (!start) return null;
  // The server's clock may be slightly ahead of this one.
  return Math.max(0, (end ? Date.parse(end) : now) - Date.parse(start));
}

export function formatDuration(ms: number) {
  if (ms < 59_950) return `${(ms / 1000).toFixed(1)}s`;
  const seconds = Math.round(ms / 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${pad(seconds % 60)}s`;
  return `${Math.floor(minutes / 60)}h ${pad(minutes % 60)}m`;
}

export function formatAgo(time: string, now: number) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(time)) / 1000));
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3_600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3_600)}h ago`;
  return new Date(time).toLocaleDateString(undefined, { dateStyle: 'medium' });
}

export function formatClock(time: string) {
  return new Date(time).toLocaleTimeString(undefined, { hourCycle: 'h23' });
}

export function formatDateTime(time: string) {
  return new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
}
