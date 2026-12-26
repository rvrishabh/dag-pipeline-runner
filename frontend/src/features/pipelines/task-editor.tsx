import { Trash2 } from 'lucide-react';
import { type DraftTask, type FieldErrors, runsAfter } from './draft';
import { Field } from './field';

interface Props {
  tasks: DraftTask[];
  index: number;
  errors: FieldErrors;
  onChange: (changes: Partial<DraftTask>) => void;
  onRemove: () => void;
}

export function TaskEditor({ tasks, index, errors, onChange, onRemove }: Props) {
  const task = tasks[index]!;
  const path = `tasks.${index}`;
  const label = task.name.trim() || `Task ${index + 1}`;
  return (
    <fieldset className="border-t border-line py-6">
      <legend className="sr-only">{label}</legend>
      <div className="grid items-start gap-4 sm:grid-cols-[1fr_7rem_9rem_auto]">
        <Field label="Task name" error={errors[`${path}.name`]}>
          {(props) => (
            <input
              {...props}
              value={task.name}
              maxLength={100}
              onChange={(event) => onChange({ name: event.target.value })}
            />
          )}
        </Field>
        <Field label="Seconds" error={errors[`${path}.config.durationMs`]}>
          {(props) => (
            <input
              {...props}
              type="number"
              min={0}
              max={300}
              step="any"
              value={task.seconds}
              onChange={(event) => onChange({ seconds: event.target.value })}
            />
          )}
        </Field>
        <Field label="Result">
          {(props) => (
            <select
              {...props}
              value={task.outcome}
              onChange={(event) => onChange({ outcome: event.target.value as 'succeed' | 'fail' })}
            >
              <option value="succeed">Succeeds</option>
              <option value="fail">Fails</option>
            </select>
          )}
        </Field>
        <button
          type="button"
          onClick={onRemove}
          disabled={tasks.length === 1}
          aria-label={`Remove ${label}`}
          className="inline-flex h-10 items-center gap-2 rounded px-2 text-muted hover:text-failed disabled:opacity-40 sm:mt-7"
        >
          <Trash2 size={18} aria-hidden />
        </button>
      </div>

      {task.outcome === 'fail' && (
        <div className="mt-4">
          <Field label="Error to report" error={errors[`${path}.config.errorMessage`]}>
            {(props) => (
              <input
                {...props}
                value={task.errorMessage}
                maxLength={500}
                onChange={(event) => onChange({ errorMessage: event.target.value })}
              />
            )}
          </Field>
        </div>
      )}

      {tasks.length > 1 && (
        <Dependencies
          tasks={tasks}
          task={task}
          error={errors[`${path}.dependsOn`]}
          onChange={onChange}
        />
      )}
    </fieldset>
  );
}

function Dependencies({
  tasks,
  task,
  error,
  onChange,
}: Pick<Props, 'tasks' | 'onChange'> & { task: DraftTask; error?: string }) {
  const toggle = (id: string) =>
    onChange({
      dependsOn: task.dependsOn.includes(id)
        ? task.dependsOn.filter((parent) => parent !== id)
        : [...task.dependsOn, id],
    });
  return (
    <fieldset className="mt-4">
      <legend className="mb-2 text-sm font-semibold">Starts after</legend>
      <div className="flex flex-wrap gap-2">
        {tasks.map((other, index) => {
          if (other.id === task.id) return null;
          // Choosing a task that already waits for this one would make a loop.
          const wouldLoop = runsAfter(tasks, other.id, task.id);
          return (
            <label
              key={other.id}
              title={wouldLoop ? 'This task already runs later' : undefined}
              className="inline-flex max-w-full items-center gap-2 rounded border border-line px-3 py-1.5 has-checked:border-pine has-checked:bg-mist has-focus-visible:outline-2 has-focus-visible:outline-running has-disabled:border-dashed has-disabled:text-muted"
            >
              <input
                type="checkbox"
                className="accent-pine"
                checked={task.dependsOn.includes(other.id)}
                disabled={wouldLoop}
                onChange={() => toggle(other.id)}
              />
              <span className="truncate">{other.name.trim() || `Task ${index + 1}`}</span>
              {wouldLoop && <span className="text-sm">(runs later)</span>}
            </label>
          );
        })}
      </div>
      {error && <p className="mt-1 text-sm font-semibold text-failed">{error}</p>}
    </fieldset>
  );
}
