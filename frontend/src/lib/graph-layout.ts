export interface GraphItem {
  key: string;
  dependsOn: string[];
}

export interface Position {
  column: number;
  /** May be fractional: short columns are centred against the tallest one. */
  row: number;
}

/**
 * Puts each task one column after its latest dependency, so work flows left to
 * right. Within a column, tasks sit near their dependencies to limit crossings.
 */
export function layoutGraph(items: GraphItem[]): Map<string, Position> {
  const byKey = new Map(items.map((item) => [item.key, item]));
  const columnOf = new Map<string, number>();
  const findColumn = (key: string): number => {
    const known = columnOf.get(key);
    if (known !== undefined) return known;
    columnOf.set(key, 0); // Stops here if the graph has a cycle.
    const parents = (byKey.get(key)?.dependsOn ?? []).filter((parent) => byKey.has(parent));
    const column = Math.max(-1, ...parents.map(findColumn)) + 1;
    columnOf.set(key, column);
    return column;
  };

  const columns: GraphItem[][] = [];
  for (const item of items) (columns[findColumn(item.key)] ??= []).push(item);

  const tallest = Math.max(0, ...columns.map((column) => column.length));
  const positions = new Map<string, Position>();
  Array.from(columns, (column = []) => column).forEach((column, index) => {
    const parentRow = ({ dependsOn }: GraphItem) => {
      const rows = dependsOn.flatMap((key) => positions.get(key)?.row ?? []);
      return rows.length ? rows.reduce((sum, row) => sum + row, 0) / rows.length : 0;
    };
    const sorted = column
      .map((item) => ({ key: item.key, parentRow: parentRow(item) }))
      .sort((a, b) => a.parentRow - b.parentRow);
    sorted.forEach(({ key }, row) =>
      positions.set(key, { column: index, row: row + (tallest - sorted.length) / 2 }),
    );
  });
  return positions;
}
