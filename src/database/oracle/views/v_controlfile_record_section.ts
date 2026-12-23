/**
 * V$CONTROLFILE_RECORD_SECTION — record sections of the control file.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView, queryView } from './registry';
import type { ViewContext } from './types';

const RMAN_CONFIGURATION_SECTION = 'RMAN CONFIGURATION';

const SECTION_SIZES: ReadonlyArray<readonly [string, number, number]> = [
  ['DATABASE', 316, 1],
  ['CKPT PROGRESS', 8180, 11],
  ['REDO THREAD', 256, 8],
  ['REDO LOG', 72, 16],
  ['DATAFILE', 520, 100],
  ['FILENAME', 524, 2298],
  ['TABLESPACE', 180, 100],
  ['TEMPORARY FILENAME', 56, 100],
  ['RMAN CONFIGURATION', 1108, 50],
  ['LOG HISTORY', 56, 292],
  ['OFFLINE RANGE', 200, 163],
  ['ARCHIVED LOG', 584, 280],
  ['BACKUP SET', 96, 1700],
  ['BACKUP PIECE', 780, 2090],
  ['BACKUP DATAFILE', 200, 2450],
  ['BACKUP REDOLOG', 76, 2150],
  ['DATAFILE COPY', 736, 200],
  ['BACKUP CORRUPTION', 44, 371],
  ['COPY CORRUPTION', 40, 409],
  ['DELETED OBJECT', 20, 8180],
  ['PROXY COPY', 928, 246],
  ['BACKUP SPFILE', 124, 131],
  ['DATABASE INCARNATION', 56, 292],
  ['FLASHBACK LOG', 84, 2048],
  ['RECOVERY DESTINATION', 180, 1],
  ['INSTANCE SPACE RESERVATION', 28, 1055],
  ['REMOVABLE RECOVERY FILES', 32, 1000],
  ['RMAN STATUS', 116, 1410],
  ['THREAD INSTANCE NAME MAPPING', 80, 8],
  ['MTTR', 100, 8],
  ['DATAFILE HISTORY', 568, 57],
  ['STANDBY DATABASE MATRIX', 400, 128],
  ['GUARANTEED RESTORE POINT', 256, 2048],
  ['RESTORE POINT', 256, 2108],
  ['DATABASE BLOCK CORRUPTION', 80, 8384],
  ['ACM OPERATION', 104, 64],
  ['FOREIGN ARCHIVED LOG', 604, 1002],
  ['PDB RECORD', 780, 10],
  ['AUXILIARY DATAFILE COPY', 584, 128],
  ['MULTI INSTANCE REDO APPLY', 556, 1],
  ['PDBINC RECORD', 144, 113],
  ['TABLESPACE KEY HISTORY', 108, 151],
];

const REUSABLE_SECTIONS: ReadonlySet<string> = new Set([
  'LOG HISTORY', 'OFFLINE RANGE', 'ARCHIVED LOG', 'BACKUP SET', 'BACKUP PIECE', 'BACKUP DATAFILE',
  'BACKUP REDOLOG', 'DATAFILE COPY', 'BACKUP CORRUPTION', 'COPY CORRUPTION', 'DELETED OBJECT', 'PROXY COPY',
  'BACKUP SPFILE', 'DATABASE INCARNATION', 'RMAN STATUS', 'RESTORE POINT', 'DATABASE BLOCK CORRUPTION',
]);

const SECTION_RECORDS: Readonly<Record<string, readonly string[]>> = {
  'DATABASE': ['V$DATABASE'],
  'REDO THREAD': ['V$THREAD'],
  'REDO LOG': ['V$LOGFILE'],
  'DATAFILE': ['V$DATAFILE'],
  'FILENAME': ['V$DATAFILE', 'V$TEMPFILE', 'V$LOGFILE', 'V$CONTROLFILE'],
  'TABLESPACE': ['V$TABLESPACE'],
  'TEMPORARY FILENAME': ['V$TEMPFILE'],
  'LOG HISTORY': ['V$LOG_HISTORY'],
  'ARCHIVED LOG': ['V$ARCHIVED_LOG'],
  'BACKUP SET': ['V$BACKUP_SET'],
  'BACKUP PIECE': ['V$BACKUP_PIECE'],
  'BACKUP DATAFILE': ['V$BACKUP_DATAFILE'],
  'BACKUP REDOLOG': ['V$BACKUP_REDOLOG'],
  'DATAFILE COPY': ['V$DATAFILE_COPY'],
  'BACKUP CORRUPTION': ['V$BACKUP_CORRUPTION'],
  'COPY CORRUPTION': ['V$COPY_CORRUPTION'],
  'BACKUP SPFILE': ['V$BACKUP_SPFILE'],
  'DATABASE INCARNATION': ['V$DATABASE_INCARNATION'],
  'FLASHBACK LOG': ['V$FLASHBACK_DATABASE_LOGFILE'],
  'RMAN STATUS': ['V$RMAN_STATUS'],
  'RESTORE POINT': ['V$RESTORE_POINT'],
  'DATABASE BLOCK CORRUPTION': ['V$DATABASE_BLOCK_CORRUPTION'],
};

const SECTIONS_FILLED_AT_CREATION: Readonly<Record<string, number>> = {
  'INSTANCE SPACE RESERVATION': 1,
  'THREAD INSTANCE NAME MAPPING': 8,
  'MTTR': 1,
  'STANDBY DATABASE MATRIX': 128,
  'ACM OPERATION': 11,
};

function recordsUsed(section: string, ctx: ViewContext): number {
  if (section === 'RECOVERY DESTINATION') return (ctx.instance.getParameter('db_recovery_file_dest') ?? '') === '' ? 0 : 1;
  if (section === 'DELETED OBJECT') {
    return ctx.runtime.archivedLogs.filter(log => log.deleted === true).length + ctx.runtime.backups.filter(backup => backup.status === 'DELETED').length;
  }
  let used = SECTIONS_FILLED_AT_CREATION[section] ?? 0;
  for (const view of SECTION_RECORDS[section] ?? []) {
    used += queryView(view, ctx)?.rows.length ?? 0;
  }
  return used;
}

registerView({
  name: 'V$CONTROLFILE_RECORD_SECTION',
  comment: 'Control file record sections',
  query(ctx) {
    return queryResult(
      [
        col.str('TYPE', 28),
        col.num('RECORD_SIZE'),
        col.num('RECORDS_TOTAL'),
        col.num('RECORDS_USED'),
        col.num('FIRST_INDEX'),
        col.num('LAST_INDEX'),
        col.num('LAST_RECID'),
        col.num('CON_ID'),
      ],
      SECTION_SIZES.map(([type, size, total]) => {
        if (type === RMAN_CONFIGURATION_SECTION) {
          const section = ctx.instance.rmanConfiguration();
          return [type, size, total, Math.min(section.slotsUsed, total), 0, 0, section.lastRecid, 0];
        }
        const used = Math.min(recordsUsed(type, ctx), total);
        const circular = REUSABLE_SECTIONS.has(type);
        return [
          type, size, total, used,
          circular && used > 0 ? 1 : 0,
          circular ? used : 0,
          circular ? used : 0,
          0,
        ];
      }),
    );
  },
});
