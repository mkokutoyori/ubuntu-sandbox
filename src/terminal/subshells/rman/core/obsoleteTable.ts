import type { BackupSet } from '../catalog/types';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import { formatOracleDate, rmanWall } from './pureUtils';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

export function obsoleteTableLines(obsolete: ReadonlyArray<BackupSet>, ctx: IRmanOracleContext): string[] {
  const lines = [
    'Type                 Key    Completion Time    Filename/Handle',
    '-------------------- ------ ------------------ --------------------',
  ];
  for (const s of [...obsolete].sort((a, b) => a.bsKey - b.bsKey)) {
    const ts = formatOracleDate(rmanWall(ctx, s.completionTime));
    lines.push(`${padToWidth('Backup Set', 20)} ${padToWidth(String(s.bsKey), 6)} ${padToWidth(ts, 18)}`);
    for (const p of s.pieces) {
      lines.push(`${padToWidth('  Backup Piece', 20)} ${padToWidth(String(s.bsKey), 6)} ${padToWidth(ts, 18)} ${p.path}`);
    }
  }
  return lines;
}
