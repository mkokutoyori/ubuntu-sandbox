import type { DatafileEntry, TablespaceMeta } from '../OracleStorage';
import type { OracleInstance } from '../OracleInstance';

type DatafileOwner = Pick<TablespaceMeta, 'name' | 'status'>;

function isOffline(owner: DatafileOwner, file: DatafileEntry): boolean {
  return owner.status === 'OFFLINE' || file.offline === true;
}

export function datafileStatus(owner: DatafileOwner, file: DatafileEntry): string {
  const offline = isOffline(owner, file);
  if (owner.name === 'SYSTEM') return offline ? 'SYSOFF' : 'SYSTEM';
  if (!offline) return 'ONLINE';
  return file.needsRecovery === true && file.stopScn !== undefined ? 'RECOVER' : 'OFFLINE';
}

export function datafileLastChange(owner: DatafileOwner, file: DatafileEntry, instance: OracleInstance): number | null {
  if (isOffline(owner, file) && file.stopScn !== undefined) return file.stopScn;
  return file.frozenCheckpoint?.scn ?? instance.normalCloseCheckpointScn() ?? null;
}
