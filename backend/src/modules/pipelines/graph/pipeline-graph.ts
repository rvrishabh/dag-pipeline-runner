export interface GraphTask {
  key: string;
  dependsOn: string[];
}

export type GraphProblem =
  | { kind: 'duplicate-key'; key: string; index: number }
  | { kind: 'duplicate-dependency'; key: string; dependency: string; index: number }
  | { kind: 'unknown-dependency'; key: string; dependency: string }
  | { kind: 'cycle'; path: string[] };

/** Returns the first problem that would stop the graph from running, if any. */
export function findGraphProblem(tasks: GraphTask[]): GraphProblem | null {
  const byKey = new Map<string, GraphTask>();
  for (const [index, task] of tasks.entries()) {
    if (byKey.has(task.key)) return { kind: 'duplicate-key', key: task.key, index };
    byKey.set(task.key, task);
  }

  for (const [index, { key, dependsOn }] of tasks.entries()) {
    const seen = new Set<string>();
    for (const dependency of dependsOn) {
      if (!byKey.has(dependency)) return { kind: 'unknown-dependency', key, dependency };
      if (seen.has(dependency)) return { kind: 'duplicate-dependency', key, dependency, index };
      seen.add(dependency);
    }
  }

  const path = findCycle(byKey);
  return path ? { kind: 'cycle', path } : null;
}

/**
 * Depth-first search. Reaching a task that is still on the current path means
 * the path loops back on itself. Returned as `[a, b, a]`.
 */
function findCycle(byKey: Map<string, GraphTask>): string[] | null {
  const finished = new Set<string>();
  const path: string[] = [];

  const visit = (key: string): string[] | null => {
    if (finished.has(key)) return null;
    const start = path.indexOf(key);
    if (start !== -1) return [...path.slice(start), key];

    path.push(key);
    for (const dependency of byKey.get(key)?.dependsOn ?? []) {
      const cycle = visit(dependency);
      if (cycle) return cycle;
    }
    path.pop();
    finished.add(key);
    return null;
  };

  for (const key of byKey.keys()) {
    const cycle = visit(key);
    if (cycle) return cycle;
  }
  return null;
}
