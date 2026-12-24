import type { PSObject } from '../PSPipeline';
import { renderTable, type TableColumn } from '../../shells/cli/TextTable';

export const BITLOCKER_VOLUME_TYPE = 'Microsoft.BitLocker.Structures.BitLockerVolume';

type CellRenderer = (value: unknown) => string;

const COLUMNS: ReadonlyArray<readonly [superHeader: string, header: string, property: string, width: number]> = [
  ['VolumeType', '', 'VolumeType', 15],
  ['Mount', 'Point', 'MountPoint', 5],
  ['CapacityGB', '', 'CapacityGB', 10],
  ['VolumeStatus', '', 'VolumeStatus', 22],
  ['Encryption', 'Percentage', 'EncryptionPercentage', 10],
  ['KeyProtector', '', 'KeyProtector', 25],
  ['AutoUnlock', 'Enabled', 'AutoUnlockEnabled', 10],
  ['Protection', 'Status', 'ProtectionStatus', 10],
];

export function bitLockerVolumeView(rows: PSObject[], render: CellRenderer): string | null {
  if (rows.length === 0 || !rows.every(row => (row as Record<string, unknown>).__type === BITLOCKER_VOLUME_TYPE)) return null;
  const columns: Array<TableColumn<PSObject>> = COLUMNS.map(([superHeader, header, property, width]) => ({
    superHeader, header, width, overflow: 'ellipsis',
    align: property === 'CapacityGB' ? 'right' : 'left',
    ruleWidth: Math.max(superHeader.length, header.length),
    value: row => (property === 'CapacityGB' ? Number(row[property]).toFixed(2) : render(row[property])),
  }));
  return ['', ...renderTable(rows, columns, { gap: 1, rule: true, ruleFitsHeader: true, padTrailing: false }), ''].join('\n');
}
