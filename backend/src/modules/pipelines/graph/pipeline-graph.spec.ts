import { findGraphProblem, GraphTask } from './pipeline-graph';

const graph = (edges: Record<string, string[]>): GraphTask[] =>
  Object.entries(edges).map(([key, dependsOn]) => ({ key, dependsOn }));

describe('findGraphProblem', () => {
  it('accepts a single task, a diamond and separate graphs', () => {
    expect(findGraphProblem(graph({ a: [] }))).toBeNull();
    expect(findGraphProblem(graph({ a: [], b: ['a'], c: ['a'], d: ['b', 'c'] }))).toBeNull();
    expect(findGraphProblem(graph({ a: [], b: [], c: ['b'] }))).toBeNull();
  });

  it('accepts tasks listed before their dependencies', () => {
    expect(findGraphProblem(graph({ c: ['b'], b: ['a'], a: [] }))).toBeNull();
  });

  it('reports the path of a cycle, without the tasks leading into it', () => {
    expect(findGraphProblem(graph({ start: ['a'], a: ['b'], b: ['c'], c: ['a'] }))).toEqual({
      kind: 'cycle',
      path: ['a', 'b', 'c', 'a'],
    });
  });

  it('treats depending on itself as a cycle', () => {
    expect(findGraphProblem(graph({ a: ['a'] }))).toEqual({ kind: 'cycle', path: ['a', 'a'] });
  });

  it('finds a cycle that is separate from the rest of the graph', () => {
    expect(findGraphProblem(graph({ a: [], b: ['c'], c: ['b'] }))).toMatchObject({ kind: 'cycle' });
  });

  it('reports unknown and repeated dependencies, and repeated keys', () => {
    expect(findGraphProblem(graph({ a: ['ghost'] }))).toMatchObject({
      kind: 'unknown-dependency',
      dependency: 'ghost',
    });
    expect(findGraphProblem(graph({ a: [], b: ['a', 'a'] }))).toMatchObject({
      kind: 'duplicate-dependency',
      index: 1,
    });
    expect(
      findGraphProblem([
        { key: 'a', dependsOn: [] },
        { key: 'a', dependsOn: [] },
      ]),
    ).toMatchObject({ kind: 'duplicate-key', index: 1 });
  });

  it('is not confused by keys that match object properties', () => {
    expect(findGraphProblem(graph({ a: ['constructor'] }))).toMatchObject({
      kind: 'unknown-dependency',
    });
  });

  it('handles a dense 50-task graph quickly', () => {
    const keys = Array.from({ length: 50 }, (_, i) => `t${i}`);
    const dense = keys.map((key, i) => ({ key, dependsOn: keys.slice(0, i) }));
    const start = performance.now();
    expect(findGraphProblem(dense)).toBeNull();
    expect(performance.now() - start).toBeLessThan(200);
  });
});
