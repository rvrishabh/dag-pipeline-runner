import { Check, CircleDashed, Clock, LoaderCircle, type LucideIcon, Minus, X } from 'lucide-react';
import type { ExecutionStatus, TaskStatus } from '../api/types';

type Status = ExecutionStatus | TaskStatus;

interface Style {
  label: string;
  icon: LucideIcon;
  text: string;
  bar: string;
  node: string;
}

const waiting = { text: 'text-waiting', bar: 'bg-waiting', node: 'border-line' };

export const STATUS: Record<Status, Style> = {
  queued: { label: 'Queued', icon: Clock, ...waiting },
  pending: {
    label: 'Waiting',
    icon: CircleDashed,
    text: 'text-muted',
    bar: 'bg-muted',
    node: 'border-line',
  },
  ready: { label: 'Ready', icon: Clock, ...waiting },
  running: {
    label: 'Running',
    icon: LoaderCircle,
    text: 'text-running',
    bar: 'bg-running',
    node: 'border-running bg-[#f1f5fe]',
  },
  succeeded: {
    label: 'Done',
    icon: Check,
    text: 'text-succeeded',
    bar: 'bg-succeeded',
    node: 'border-succeeded',
  },
  failed: {
    label: 'Failed',
    icon: X,
    text: 'text-failed',
    bar: 'bg-failed',
    node: 'border-failed bg-[#fdf3f3]',
  },
  skipped: {
    label: 'Skipped',
    icon: Minus,
    text: 'text-skipped',
    bar: 'bg-skipped',
    node: 'border-line border-dashed bg-mist',
  },
};

export function StatusIcon({ status, size = 16 }: { status: Status; size?: number }) {
  const { icon: Icon, text } = STATUS[status];
  return (
    <Icon
      size={size}
      strokeWidth={2.5}
      aria-hidden
      className={`shrink-0 ${text} ${status === 'running' ? 'animate-spin' : ''}`}
    />
  );
}

export function StatusLabel({ status }: { status: Status }) {
  const { label, text } = STATUS[status];
  return (
    <span className={`inline-flex items-center gap-1.5 font-semibold whitespace-nowrap ${text}`}>
      <StatusIcon status={status} />
      {label}
    </span>
  );
}
