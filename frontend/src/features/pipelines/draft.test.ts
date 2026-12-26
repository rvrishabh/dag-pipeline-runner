import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import {
  addBeside,
  type DraftTask,
  newTask,
  removeTask,
  runsAfter,
  startsWith,
  toFieldErrors,
  toKeys,
  toRequest,
  validate,
} from './draft';

const task = (id: string, dependsOn: string[] = [], rest: Partial<DraftTask> = {}): DraftTask => ({
  ...newTask(),
  id,
  name: id,
  dependsOn,
  ...rest,
});

describe('toKeys', () => {
  it('makes readable, unique keys that the API accepts', () => {
    const names = [
      'Count genes',
      'count  GENES!',
      'Résumé',
      'जाँच',
      '---',
      'x'.repeat(100),
      'a-2',
      'a',
      'a',
    ];
    const keys = toKeys(names);
    expect(keys.slice(0, 5)).toEqual([
      'count-genes',
      'count-genes-2',
      'resume',
      'task-4',
      'task-5',
    ]);
    expect(new Set(keys).size).toBe(names.length);
    for (const key of keys) {
      expect(key).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(key.length).toBeLessThanOrEqual(50);
    }
  });
});

it('finds direct and indirect order, so the form can prevent loops', () => {
  const tasks = [task('a'), task('b', ['a']), task('c', ['b']), task('d')];
  expect(runsAfter(tasks, 'c', 'a')).toBe(true);
  expect(runsAfter(tasks, 'a', 'c')).toBe(false);
  expect(runsAfter(tasks, 'd', 'a')).toBe(false);
});

it('adds a parallel task with the same dependencies, or a next task after it', () => {
  const tasks = [task('a'), task('b', ['a']), task('c', ['b'])];
  const parallel = addBeside(tasks, tasks[1]!, 'parallel');
  expect(parallel.added.dependsOn).toEqual(['a']);
  expect(parallel.tasks.map(({ id }) => id)).toEqual(['a', 'b', parallel.added.id, 'c']);
  expect(startsWith(parallel.tasks, tasks[1]!)).toEqual([parallel.added]);
  expect(addBeside(tasks, tasks[1]!, 'after').added.dependsOn).toEqual(['b']);
});

it('finds the tasks that start at the same moment', () => {
  const tasks = [
    task('a'),
    task('b'),
    task('c', ['a', 'b']),
    task('d', ['b', 'a']),
    task('e', ['a']),
  ];
  const together = tasks.map((one) => startsWith(tasks, one).map(({ id }) => id));
  expect(together).toEqual([['b'], ['a'], ['d'], ['c'], []]);
});

it('removes a task from the tasks that waited for it', () => {
  expect(removeTask([task('a'), task('b', ['a'])], 'a')).toEqual([
    expect.objectContaining({ id: 'b', dependsOn: [] }),
  ]);
});

it('reports each invalid field', () => {
  const tasks = [
    task('a', [], { name: ' ' }),
    task('b', [], { seconds: '' }),
    task('c', [], { seconds: '301' }),
    task('d', [], { outcome: 'fail' }),
    task('e', [], { seconds: '0.5' }),
  ];
  expect(Object.keys(validate({ name: ' ', description: '', tasks }))).toEqual([
    'name',
    'tasks.0.name',
    'tasks.1.config.durationMs',
    'tasks.2.config.durationMs',
    'tasks.3.config.errorMessage',
  ]);
});

it('builds the API request', () => {
  const tasks = [
    task('1', [], { name: 'Trim ', seconds: '1.5' }),
    task('2', ['1'], { name: 'Align', outcome: 'fail', errorMessage: ' No disk ' }),
  ];
  expect(toRequest({ name: ' P ', description: '', tasks })).toEqual({
    name: 'P',
    description: '',
    tasks: [
      {
        key: 'trim',
        name: 'Trim',
        config: { durationMs: 1500, outcome: 'succeed' },
        dependsOn: [],
      },
      {
        key: 'align',
        name: 'Align',
        config: { durationMs: 3000, outcome: 'fail', errorMessage: 'No disk' },
        dependsOn: ['trim'],
      },
    ],
  });
});

it('matches server errors to fields', () => {
  expect(toFieldErrors(new ApiError('Taken', 409, 'PIPELINE_NAME_TAKEN'))).toEqual({
    name: 'Taken',
  });
  const details = { fields: [{ field: 'tasks.0.name', message: 'Too long' }] };
  expect(toFieldErrors(new ApiError('Bad', 400, 'VALIDATION_FAILED', details))).toEqual({
    'tasks.0.name': 'Too long',
  });
  expect(toFieldErrors(new Error('Offline'))).toEqual({});
});
