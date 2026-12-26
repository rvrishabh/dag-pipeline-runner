import { Plus } from 'lucide-react';
import { type FormEvent, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useCreatePipeline } from '../../api/queries';
import { PipelineGraph } from '../../components/pipeline-graph';
import { Button, ButtonLink, ErrorMessage, PageHeader } from '../../components/ui';
import {
  type Draft,
  addBeside,
  type DraftTask,
  type FieldErrors,
  MAX_TASKS,
  newTask,
  removeTask,
  toFieldErrors,
  toRequest,
  validate,
} from './draft';
import { Field } from './field';
import { TaskEditor } from './task-editor';

export function NewPipelinePage() {
  const navigate = useNavigate();
  const create = useCreatePipeline();
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState<Draft>(() => ({
    name: '',
    description: '',
    tasks: [newTask()],
  }));
  const [errors, setErrors] = useState<FieldErrors>({});

  const update = (changes: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...changes }));
    setErrors({});
  };
  const updateTask = (id: string, changes: Partial<DraftTask>) =>
    update({
      tasks: draft.tasks.map((task) => (task.id === id ? { ...task, ...changes } : task)),
    });

  /** Shows a new task in the list and moves there, ready to type its name. */
  const add = (tasks: DraftTask[], added: DraftTask) => {
    update({ tasks });
    // Wait for React to draw the task.
    setTimeout(() => document.getElementById(`task-${added.id}`)?.querySelector('input')?.focus());
  };

  const showErrors = (found: FieldErrors) => {
    setErrors(found);
    // Wait for React to mark the fields before moving to the first one.
    setTimeout(() => form.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus());
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (create.isPending) return;
    const found = validate(draft);
    if (Object.keys(found).length > 0) return showErrors(found);
    create.mutate(toRequest(draft), {
      onSuccess: ({ id }) => void navigate(`/pipelines/${id}`),
      onError: (error) => showErrors(toFieldErrors(error)),
    });
  };

  const preview = useMemo(
    () =>
      draft.tasks.map(({ id, name, dependsOn }, index) => ({
        key: id,
        name: name.trim() || `Task ${index + 1}`,
        dependsOn,
      })),
    [draft.tasks],
  );

  return (
    <form ref={form} onSubmit={submit} noValidate>
      <PageHeader title="New pipeline" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Pipeline name" error={errors.name}>
          {(props) => (
            <input
              {...props}
              value={draft.name}
              maxLength={100}
              onChange={(event) => update({ name: event.target.value })}
            />
          )}
        </Field>
        <Field label="Description (optional)" error={errors.description}>
          {(props) => (
            <input
              {...props}
              value={draft.description}
              maxLength={500}
              onChange={(event) => update({ description: event.target.value })}
            />
          )}
        </Field>
      </div>

      <h2 className="mt-10 text-xl font-bold">Order of tasks</h2>
      <p className="mt-1 mb-3 max-w-prose text-muted">
        Time runs from left to right. Tasks in the same column can run at the same time.
      </p>
      <PipelineGraph tasks={preview} />

      <h2 className="mt-10 text-xl font-bold">Tasks</h2>
      <p className="mt-1 mb-4 max-w-prose text-muted">
        Tasks are simulated: each one waits for the time you set, then succeeds or fails.
      </p>
      {draft.tasks.map((task, index) => (
        <TaskEditor
          key={task.id}
          tasks={draft.tasks}
          index={index}
          errors={errors}
          onChange={(changes) => updateTask(task.id, changes)}
          onAdd={(place) => {
            const { tasks, added } = addBeside(draft.tasks, task, place);
            add(tasks, added);
          }}
          onRemove={() => update({ tasks: removeTask(draft.tasks, task.id) })}
        />
      ))}
      <Button
        variant="secondary"
        disabled={draft.tasks.length >= MAX_TASKS}
        onClick={() => {
          const added = newTask();
          add([...draft.tasks, added], added);
        }}
      >
        <Plus size={16} aria-hidden />
        Add task
      </Button>

      <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-line pt-6">
        <Button type="submit" disabled={create.isPending}>
          Create pipeline
        </Button>
        <ButtonLink variant="secondary" to="/">
          Cancel
        </ButtonLink>
        {Object.keys(errors).length > 0 ? (
          <ErrorMessage>Fix the highlighted fields, then create the pipeline.</ErrorMessage>
        ) : (
          create.error && <ErrorMessage>{create.error.message}</ErrorMessage>
        )}
      </div>
    </form>
  );
}
