import type { Execution, TaskRun } from '../../api/types';
import { STATUS, StatusLabel } from '../../components/status';
import { durationMs, formatClock, formatDuration } from '../../lib/time';

interface Props {
  execution: Execution;
  now: number;
  selectedKey?: string;
  onSelect: (key: string) => void;
}

/** Tasks as a table, with a lane per task that shows when it ran. */
export function TaskTable({ execution, now, selectedKey, onSelect }: Props) {
  const nameOf = new Map(execution.tasks.map(({ key, name }) => [key, name]));
  const start = execution.startedAt ? Date.parse(execution.startedAt) : now;
  const end = execution.finishedAt ? Date.parse(execution.finishedAt) : now;
  const total = Math.max(1, end - start);
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-b border-line text-left">
        <thead className="border-b border-line text-sm text-muted">
          <tr>
            <th className="py-2 pr-5 pl-2 font-semibold">Task</th>
            <th className="py-2 pr-5 font-semibold">State</th>
            <th className="py-2 pr-5 font-semibold">Started</th>
            <th className="py-2 pr-5 text-right font-semibold">Duration</th>
            <th className="hidden w-2/5 py-2 lg:table-cell">
              <span className="sr-only">When it ran</span>
              <span aria-hidden className="flex justify-between font-semibold">
                <span>0s</span>
                {execution.startedAt && <span>{formatDuration(end - start)}</span>}
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {execution.tasks.map((task) => {
            const duration = durationMs(task.startedAt, task.finishedAt, now);
            const isSelected = task.key === selectedKey;
            return (
              <tr
                key={task.key}
                onClick={() => onSelect(task.key)}
                className={`cursor-pointer align-top ${isSelected ? 'bg-mist' : 'hover:bg-mist/60'}`}
              >
                <td className="max-w-80 min-w-36 py-2.5 pr-5 pl-2">
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    className="text-left font-semibold wrap-anywhere"
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelect(task.key);
                    }}
                  >
                    {task.name}
                  </button>
                  <Reason task={task} nameOf={nameOf} />
                </td>
                <td className="py-2.5 pr-5">
                  <StatusLabel status={task.status} />
                </td>
                <td className="py-2.5 pr-5">
                  {task.startedAt ? formatClock(task.startedAt) : '–'}
                </td>
                <td className="py-2.5 pr-5 text-right">
                  {duration === null ? '–' : formatDuration(duration)}
                </td>
                <td className="hidden border-x border-line py-2.5 lg:table-cell">
                  {task.startedAt && duration !== null && (
                    <div aria-hidden className="relative h-6 overflow-hidden">
                      <div
                        className={`absolute inset-y-0.5 min-w-1 rounded-sm transition-[left,width] duration-1000 ease-linear ${STATUS[task.status].bar}`}
                        style={{
                          left: `min(100% - 4px, ${percent(Date.parse(task.startedAt) - start, total)}%)`,
                          width: `${percent(duration, total)}%`,
                        }}
                      />
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Reason({ task, nameOf }: { task: TaskRun; nameOf: Map<string, string> }) {
  if (task.errorMessage) {
    return <p className="line-clamp-2 text-sm text-failed wrap-anywhere">{task.errorMessage}</p>;
  }
  if (task.blockedByKey) {
    return <p className="text-sm text-muted">{nameOf.get(task.blockedByKey)} failed</p>;
  }
  if (task.attempt > 1) return <p className="text-sm text-muted">Attempt {task.attempt}</p>;
  return null;
}

function percent(part: number, total: number) {
  return Math.min(100, Math.max(0, (part / total) * 100));
}
