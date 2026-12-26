import type { CellValue, ClusterMeta, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';

function compareCells(left: CellValue, right: CellValue): number {
  if (left === right) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left < right ? -1 : left > right ? 1 : 0;
}

export function inClusterOrder(rows: StorageRow[], table: TableMeta, cluster: ClusterMeta | undefined): StorageRow[] {
  if (cluster === undefined || table.cluster === undefined || !cluster.columns.some(column => column.sort)) return rows;
  const placed = table.cluster.columns.map(name => table.columns.findIndex(column => column.name === name));
  const hashed = placed.filter((_, position) => !cluster.columns[position].sort);
  const sorted = placed.filter((_, position) => cluster.columns[position].sort);
  const byKey = new Map<string, StorageRow[]>();
  for (const row of rows) {
    const key = JSON.stringify(hashed.map(position => row[position]));
    const sharing = byKey.get(key);
    if (sharing === undefined) byKey.set(key, [row]); else sharing.push(row);
  }
  const compareRows = (left: StorageRow, right: StorageRow): number => sorted.reduce((order, position) => order || compareCells(left[position], right[position]), 0);
  return [...byKey.values()].flatMap(sharing => sharing.sort(compareRows));
}
