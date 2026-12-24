import type { BackupSet } from '../catalog/types';
import type { ArchivedLogRecord, IRmanOracleContext } from '../integration/IRmanOracleContext';
import { copyNumbersOf, piecesOfCopy } from './backupSetCopies';
import { formatOracleDate, rmanWall } from './pureUtils';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

export function obsoleteTableLines(obsolete: ReadonlyArray<BackupSet>, ctx: IRmanOracleContext, logs: ReadonlyArray<ArchivedLogRecord> = []): string[] {
  const lines = [
    'Type                 Key    Completion Time    Filename/Handle',
    '-------------------- ------ ------------------ --------------------',
  ];
  const rows = [
    ...obsolete.map(set => ({ at: set.completionTime, order: set.bsKey, set, log: undefined as ArchivedLogRecord | undefined })),
    ...logs.map(log => ({ at: log.nextTime ?? 0, order: log.recid ?? 0, set: undefined as BackupSet | undefined, log })),
  ].sort((a, b) => a.at - b.at || a.order - b.order);
  for (const row of rows) {
    if (row.log !== undefined) {
      const ts = formatOracleDate(rmanWall(ctx, row.at));
      lines.push(`${padToWidth('Archive Log', 20)} ${padToWidth(String(row.log.key ?? row.log.recid ?? 0), 6)} ${padToWidth(ts, 18)} ${row.log.path}`);
      continue;
    }
    const s = row.set as BackupSet;
    const ts = formatOracleDate(rmanWall(ctx, s.completionTime));
    if (s.type === 'DATAFILECOPY') {
      lines.push(`${padToWidth('Datafile Copy', 20)} ${padToWidth(String(s.bsKey), 6)} ${padToWidth(ts, 18)} ${s.pieces[0]?.path ?? ''}`);
      continue;
    }
    for (const copy of copyNumbersOf(s)) {
      lines.push(`${padToWidth('Backup Set', 20)} ${padToWidth(String(s.bsKey), 6)} ${padToWidth(ts, 18)}`);
      for (const p of piecesOfCopy(s, copy)) {
        lines.push(`${padToWidth('  Backup Piece', 20)} ${padToWidth(String(p.key.bpKey), 6)} ${padToWidth(ts, 18)} ${p.path}`);
      }
    }
  }
  return lines;
}
