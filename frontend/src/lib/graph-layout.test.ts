import { describe, expect, it } from 'vitest';
import { layoutGraph } from './graph-layout';

const layout = (edges: Record<string, string[]>) =>
  Object.fromEntries(
    layoutGraph(Object.entries(edges).map(([key, dependsOn]) => ({ key, dependsOn }))),
  );

describe('layoutGraph', () => {
  it('places each task after its latest dependency', () => {
    const result = layout({ d: ['a', 'c'], a: [], b: ['a'], c: ['b'] });
    expect(Object.values(result).map((p) => p.column)).toHaveLength(4);
    expect([result.a, result.b, result.c, result.d].map((p) => p?.column)).toEqual([0, 1, 2, 3]);
  });

  it('gives every task its own place and centres short columns', () => {
    const result = layout({ a: [], b: ['a'], c: ['a'], d: ['a'], e: ['b', 'c', 'd'] });
    const places = Object.values(result).map(({ column, row }) => `${column},${row}`);
    expect(new Set(places).size).toBe(5);
    expect(result.a?.row).toBe(1);
  });

  it('keeps tasks level with their dependencies', () => {
    const result = layout({ top: [], bottom: [], x: ['bottom'], y: ['top'] });
    expect(result.y!.row).toBeLessThan(result.x!.row);
  });

  it('copes with no tasks, unknown dependencies and cycles', () => {
    expect(layout({})).toEqual({});
    expect(layout({ a: ['ghost'] }).a?.column).toBe(0);
    expect(Object.keys(layout({ a: ['b'], b: ['a'] }))).toHaveLength(2);
  });
});
