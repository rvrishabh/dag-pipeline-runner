import { Trash2 } from 'lucide-react';
import { Button } from '../../components/ui';
import { type DraftTask, type FieldErrors, MAX_TASKS, runsAfter, startsWith } from './draft';
import { Field } from './field';

interface Props {
  tasks: DraftTask[];
  index: number;
  errors: FieldErrors;
  onChange: (changes: Partial<DraftTask>) => void;
  onAdd: (place: 'parallel' | 'after') => void;
  onRemove: () => void;
}

function listNames(tasks: DraftTask[], chosen: DraftTask[]) {
  const names = chosen.map((task) => task.name.trim() || `Task ${tasks.indexOf(task) + 1}`);
  const shown = names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names;
  return new Intl.ListFormat('en').format(shown);
}

function describeStart(tasks: DraftTask[], task: DraftTask) {
  const parents = tasks.filter(({ id }) => task.dependsOn.includes(id));
  const together = startsWith(tasks, task);
  const start = parents.length
    ? `Starts when ${listNames(tasks, parents)} ${parents.length > 1 ? 'have' : 'has'} finished`
    : 'Starts right away';
  return together.length
    ? `${start}, at the same time as ${listNames(tasks, together)}.`
    : `${start}.`;
}

export function TaskEditor({ tasks, index, errors, onChange, onAdd, onRemove }: Props) {
  const task = tasks[index]!;
  const path = `tasks.${index}`;
  const label = task.name.trim() || `Task ${index + 1}`;
  return (
    <fieldset id={`task-${task.id}`} className="border-t border-line py-6">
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

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          disabled={tasks.length >= MAX_TASKS}
          aria-label={`Add parallel task beside ${label}`}
          onClick={() => onAdd('parallel')}
        >
          Add parallel task
        </Button>
        <Button
          variant="secondary"
          disabled={tasks.length >= MAX_TASKS}
          aria-label={`Add next task after ${label}`}
          onClick={() => onAdd('after')}
        >
          Add next task
        </Button>
        <p className="text-muted wrap-anywhere">{describeStart(tasks, task)}</p>
      </div>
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
