import type { ClusterMeta, ColumnMeta } from '../../engine/storage/BaseStorage';

export const CLUSTER_SIZE_LIMIT = 32768;
export const MAXIMUM_CLUSTER_KEY_LENGTH = 6396;
const SMALLEST_HASH_KEYS = 3;
export const MAXIMUM_HASH_KEYS_PER_BLOCK = 256;
const HASH_BLOCK_PAYLOAD_BYTES = 8082;

export function hashKeysPerBlock(size: number): number {
  return Math.floor(HASH_BLOCK_PAYLOAD_BYTES / size);
}

function isPrime(candidate: number): boolean {
  for (let divisor = 2; divisor * divisor <= candidate; divisor++) if (candidate % divisor === 0) return false;
  return true;
}

export function allocatedHashKeys(requested: number): number {
  let keys = Math.max(SMALLEST_HASH_KEYS, Math.ceil(requested));
  while (!isPrime(keys)) keys++;
  return keys;
}

export function sameColumnType(left: ColumnMeta['dataType'], right: ColumnMeta['dataType']): boolean {
  const written = (type: ColumnMeta['dataType']): string => [type.name.toUpperCase(), type.precision ?? '', type.scale ?? ''].join('|');
  return written(left) === written(right);
}

export function isPlainInteger(type: ColumnMeta['dataType']): boolean {
  return /^(?:NUMBER|INTEGER|INT|SMALLINT)$/i.test(type.name) && (type.scale === 0 || (type.scale === undefined && type.precision !== undefined));
}

export function hashFunctionOf(cluster: ClusterMeta): string | null {
  if (cluster.hashKeys === undefined) return null;
  if (cluster.hashExpression === undefined) return 'DEFAULT2';
  return cluster.columns.length === 1 && cluster.columns[0].name === cluster.hashExpression.trim().toUpperCase() ? 'COLUMN' : 'HASH EXPRESSION';
}

export function hashBlocksOf(cluster: ClusterMeta): number {
  if (cluster.hashKeys === undefined) return 0;
  const keysPerBlock = cluster.size ? Math.max(1, hashKeysPerBlock(cluster.size)) : 1;
  return Math.ceil(cluster.hashKeys / keysPerBlock);
}
