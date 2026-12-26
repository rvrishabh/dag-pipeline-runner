import type { ExecutionEvent } from '../../api/types';
import { formatClock } from '../../lib/time';

const COLORS: Record<string, string> = {
  failed: 'bg-failed',
  succeeded: 'bg-succeeded',
  started: 'bg-running',
  requeued: 'bg-waiting',
};

export function Timeline({ events }: { events: ExecutionEvent[] }) {
  if (events.length === 0) return <p className="text-muted">Nothing has happened yet.</p>;
  return (
    <ol>
      {events.map(({ id, type, message, createdAt }) => {
        const isLog = type === 'task.log';
        return (
          <li key={id} className="grid grid-cols-[4.75rem_1rem_1fr] items-baseline gap-2 py-1">
            <time dateTime={createdAt} className="text-muted">
              {formatClock(createdAt)}
            </time>
            <span
              aria-hidden
              className={`size-2 self-center justify-self-center rounded-full ${isLog ? '' : (COLORS[type.split('.')[1] ?? ''] ?? 'bg-line')}`}
            />
            <span className={`wrap-anywhere ${isLog ? 'pl-4 text-muted' : ''}`}>{message}</span>
          </li>
        );
      })}
    </ol>
  );
}
