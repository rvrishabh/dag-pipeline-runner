import { ApiError } from '../../api/client';
import type { NewPipeline } from '../../api/types';

export interface DraftTask {
  /** Identifies the task while editing. Its real key comes from its name. */
  id: string;
  name: string;
  seconds: string;
  outcome: 'succeed' | 'fail';
  errorMessage: string;
  dependsOn: string[];
}

export interface Draft {
  name: string;
  description: string;
  tasks: DraftTask[];
}

/** Messages by field path, in the API's format: `tasks.0.name`. */
export type FieldErrors = Record<string, string>;

export const MAX_TASKS = 50;

export function newTask(dependsOn: string[] = []): DraftTask {
  const id = Math.random().toString(36).slice(2);
  return { id, name: '', seconds: '3', outcome: 'succeed', errorMessage: '', dependsOn };
}

/** Adds a task that starts together with this one, or right after it. */
export function addBeside(tasks: DraftTask[], task: DraftTask, place: 'parallel' | 'after') {
  const added = newTask(place === 'parallel' ? [...task.dependsOn] : [task.id]);
  return { added, tasks: tasks.flatMap((other) => (other === task ? [other, added] : [other])) };
}

/** The other tasks that wait for exactly the same tasks, so they start at the same moment. */
export function startsWith(tasks: DraftTask[], task: DraftTask): DraftTask[] {
  const waitsFor = new Set(task.dependsOn);
  return tasks.filter(
    ({ id, dependsOn }) =>
      id !== task.id &&
      dependsOn.length === waitsFor.size &&
      dependsOn.every((parent) => waitsFor.has(parent)),
  );
}

/** Turns names into unique keys: "Count genes" becomes "count-genes". */
export function toKeys(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name, index) => {
    const slug = name
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 40)
      .replace(/^-|-$/g, '');
    const base = slug || `task-${index + 1}`;
    let key = base;
    for (let suffix = 2; used.has(key); suffix++) key = `${base}-${suffix}`;
    used.add(key);
    return key;
  });
}

/** True if `task` runs after `other`, directly or through other tasks. */
export function runsAfter(tasks: DraftTask[], taskId: string, otherId: string): boolean {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const seen = new Set<string>();
  const visit = (id: string): boolean => {
    if (seen.has(id)) return false;
    seen.add(id);
    return (byId.get(id)?.dependsOn ?? []).some((parent) => parent === otherId || visit(parent));
  };
  return visit(taskId);
}

export function removeTask(tasks: DraftTask[], id: string): DraftTask[] {
  return tasks
    .filter((task) => task.id !== id)
    .map((task) => ({ ...task, dependsOn: task.dependsOn.filter((parent) => parent !== id) }));
}

export function validate(draft: Draft): FieldErrors {
  const errors: FieldErrors = {};
  if (!draft.name.trim()) errors.name = 'Give the pipeline a name';
  draft.tasks.forEach((task, index) => {
    const path = `tasks.${index}`;
    if (!task.name.trim()) errors[`${path}.name`] = 'Give the task a name';
    const seconds = Number(task.seconds);
    if (!task.seconds.trim() || !(seconds >= 0 && seconds <= 300)) {
      errors[`${path}.config.durationMs`] = 'Enter 0 to 300 seconds';
    }
    if (task.outcome === 'fail' && !task.errorMessage.trim()) {
      errors[`${path}.config.errorMessage`] = 'Enter the error to report';
    }
  });
  return errors;
}

export function toRequest(draft: Draft): NewPipeline {
  const keys = toKeys(draft.tasks.map((task) => task.name));
  const keyOf = new Map(draft.tasks.map((task, index) => [task.id, keys[index]!]));
  return {
    name: draft.name.trim(),
    description: draft.description.trim(),
    tasks: draft.tasks.map(({ id, name, seconds, outcome, errorMessage, dependsOn }) => ({
      key: keyOf.get(id)!,
      name: name.trim(),
      config: {
        durationMs: Math.round(Number(seconds) * 1000),
        outcome,
        ...(outcome === 'fail' ? { errorMessage: errorMessage.trim() } : {}),
      },
      dependsOn: dependsOn.map((parent) => keyOf.get(parent)!),
    })),
  };
}

/** Matches the server's errors to form fields. Empty if none belongs to a field. */
export function toFieldErrors(error: unknown): FieldErrors {
  if (!(error instanceof ApiError)) return {};
  if (error.code === 'PIPELINE_NAME_TAKEN') return { name: error.message };
  const fields = (error.details as { fields?: { field: string; message: string }[] } | undefined)
    ?.fields;
  return Object.fromEntries((fields ?? []).map(({ field, message }) => [field, message]));
}
