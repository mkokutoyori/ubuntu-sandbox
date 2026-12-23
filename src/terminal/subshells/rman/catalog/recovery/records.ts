export type CatalogValue = string | number | null;
export type CatalogRow = Readonly<Record<string, CatalogValue>>;

export interface ColumnShape {
  readonly name: string;
  readonly type: 'NUMBER' | 'DATE' | `VARCHAR2(${number})`;
}

export type RowReader = (view: string, shape: string) => readonly CatalogRow[];

export interface ParentReference {
  readonly column: string;
  readonly table: string;
  readonly locate: (row: CatalogRow) => string | null;
}

export interface MirroredRecord {
  readonly table: string;
  readonly view: string;
  readonly key?: string;
  readonly source: string;
  readonly reads?: string;
  readonly keeps?: (row: CatalogRow) => boolean;
  readonly shape: string;
  readonly hidden?: string;
  readonly derive?: (row: CatalogRow, read: RowReader) => CatalogRow;
  readonly derived?: string;
  readonly identity: readonly string[];
  readonly parents?: readonly ParentReference[];
  readonly lifecycle: 'record' | 'schema' | 'current';
  readonly gone?: (row: CatalogRow) => boolean;
  readonly structural?: boolean;
}

export const SESSION_COLUMNS: ReadonlySet<string> = new Set(['DB_KEY', 'DBINC_KEY', 'SITE_KEY', 'PDB_KEY', 'PDBINC_KEY']);

export const JOINED_COLUMNS: Readonly<Record<string, string>> = { DB_NAME: 'i.DB_NAME', DB_ID: 'd.DB_ID', REG_DB_UNIQUE_NAME: 'd.REG_DB_UNIQUE_NAME' };

export function shapeOf(text: string): ColumnShape[] {
  return text.trim().split(/\s+/).filter(Boolean).map(token => {
    const [name, kind] = token.split(':');
    if (kind === undefined) return { name, type: 'NUMBER' };
    return { name, type: kind === 'd' ? 'DATE' : `VARCHAR2(${Number(kind)})` };
  });
}

export function identityOf(row: CatalogRow, columns: readonly string[]): string {
  return columns.map(column => String(row[column] ?? '')).join('|');
}

const RECORD_IDENTITY = ['RECID', 'STAMP'] as const;
const TABLESPACE_READ = 'TS# NAME:30 INCLUDED_IN_DATABASE_BACKUP:3 BIGFILE:3 ENCRYPT_IN_BACKUP:3';
const DATAFILE_READ = 'TS# FILE# CREATION_CHANGE# CREATION_TIME:d';
const BACKUP_SET_READ = 'RECID STAMP SET_STAMP SET_COUNT BACKUP_TYPE:1 INCREMENTAL_LEVEL PIECES COMPLETION_TIME:d';
const BACKUP_PIECE_READ = 'SET_STAMP SET_COUNT STATUS:1 HANDLE:1024';
const DATABASE_READ = 'DBID NAME:8 CREATED:d RESETLOGS_CHANGE# RESETLOGS_TIME:d DB_UNIQUE_NAME:30 DATABASE_ROLE:16 CONTROLFILE_CREATED:d CONTROLFILE_SEQUENCE# CONTROLFILE_CHANGE# CONTROLFILE_TIME:d OPEN_MODE:20 CHECKPOINT_CHANGE# CURRENT_SCN';

export const DATABASE_SHAPE = DATABASE_READ;
export const INCARNATION_SHAPE = 'INCARNATION# RESETLOGS_CHANGE# RESETLOGS_TIME:d PRIOR_RESETLOGS_CHANGE# PRIOR_RESETLOGS_TIME:d STATUS:8 PRIOR_INCARNATION#';

const sameSet = (row: CatalogRow) => (other: CatalogRow): boolean => other.SET_STAMP === row.SET_STAMP && other.SET_COUNT === row.SET_COUNT;

function setStatus(row: CatalogRow, read: RowReader): string {
  const statuses = read('V$BACKUP_PIECE', BACKUP_PIECE_READ).filter(sameSet(row)).map(piece => piece.STATUS);
  if (statuses.length === 0 || statuses.every(status => status === 'D')) return 'D';
  return statuses.every(status => status === 'A') ? 'A' : 'O';
}

function backupSetOf(row: CatalogRow, read: RowReader): CatalogRow {
  return read('V$BACKUP_SET', BACKUP_SET_READ).find(sameSet(row)) ?? {};
}

function fromBackupSet(row: CatalogRow, read: RowReader): CatalogRow {
  const set = backupSetOf(row, read);
  return {
    BACKUP_TYPE: set.BACKUP_TYPE ?? null, BS_RECID: set.RECID ?? null, BS_STAMP: set.STAMP ?? null, BS_LEVEL: set.INCREMENTAL_LEVEL ?? null,
    PIECES: set.PIECES ?? null, STATUS: setStatus(row, read),
  };
}

function autobackupOf(row: CatalogRow, read: RowReader): CatalogRow {
  const handle = read('V$BACKUP_PIECE', BACKUP_PIECE_READ).find(sameSet(row))?.HANDLE ?? '';
  const named = /c-\d+-(\d{4})(\d{2})(\d{2})-([0-9a-f]{2})$/i.exec(String(handle));
  return named === null
    ? { AUTOBACKUP_DATE: null, AUTOBACKUP_SEQUENCE: null }
    : { AUTOBACKUP_DATE: `${named[1]}-${named[2]}-${named[3]} 00:00:00`, AUTOBACKUP_SEQUENCE: parseInt(named[4], 16) };
}

function tablespaceCreation(ts: CatalogValue, read: RowReader): CatalogRow {
  const files = [...read('V$DATAFILE', DATAFILE_READ), ...read('V$TEMPFILE', DATAFILE_READ)].filter(file => file['TS#'] === ts)
    .sort((a, b) => Number(a['CREATION_CHANGE#'] ?? 0) - Number(b['CREATION_CHANGE#'] ?? 0));
  return { 'CREATION_CHANGE#': files[0]?.['CREATION_CHANGE#'] ?? 0, CREATION_TIME: files[0]?.CREATION_TIME ?? null };
}

function tablespaceOf(ts: CatalogValue, read: RowReader): CatalogRow {
  return read('V$TABLESPACE', TABLESPACE_READ).find(row => row['TS#'] === ts) ?? {};
}

const inSet: ParentReference = { column: 'BS_KEY', table: 'BS', locate: row => `${row.SET_STAMP}|${row.SET_COUNT}` };

const runBy: ParentReference = {
  column: 'RSR_KEY', table: 'RSR', locate: row => (row.RMAN_STATUS_RECID === null ? null : `${row.RMAN_STATUS_RECID}|${row.RMAN_STATUS_STAMP}`),
};

const ownerSession: ParentReference = {
  column: 'SESSION_KEY', table: 'RSR', locate: row => (row.SESSION_RECID === null ? null : `${row.SESSION_RECID}|${row.SESSION_STAMP}`),
};

const setIsGone = (row: CatalogRow): boolean => row.STATUS === 'D';

export const MIRRORED_RECORDS: readonly MirroredRecord[] = [
  {
    table: 'TS', view: 'RC_TABLESPACE', key: 'TS_KEY', source: 'V$TABLESPACE', lifecycle: 'schema', structural: true,
    shape: 'DB_KEY DBINC_KEY DB_NAME:8 CON_ID PDB_NAME:128 PDB_KEY PDBINC_KEY TS# NAME:30 CREATION_CHANGE# CREATION_TIME:d DROP_CHANGE# DROP_TIME:d INCLUDED_IN_DATABASE_BACKUP:3 BIGFILE:3 TEMPORARY:3 ENCRYPT_IN_BACKUP:3 PLUGIN_CHANGE#',
    hidden: 'RBS_COUNT', derived: 'PDB_NAME CREATION_CHANGE# CREATION_TIME DROP_CHANGE# DROP_TIME TEMPORARY PLUGIN_CHANGE# RBS_COUNT',
    identity: ['TS#', 'CREATION_CHANGE#'],
    derive: (row, read) => ({
      ...tablespaceCreation(row['TS#'], read), PDB_NAME: null, 'DROP_CHANGE#': null, DROP_TIME: null, 'PLUGIN_CHANGE#': 0,
      TEMPORARY: read('V$TEMPFILE', DATAFILE_READ).some(file => file['TS#'] === row['TS#']) ? 'YES' : 'NO',
      RBS_COUNT: read('DBA_ROLLBACK_SEGS', 'TABLESPACE_NAME:30').filter(segment => segment.TABLESPACE_NAME === row.NAME).length,
    }),
  },
  {
    table: 'DF', view: 'RC_DATAFILE', key: 'DF_KEY', source: 'V$DATAFILE', lifecycle: 'schema', structural: true,
    shape: 'DB_KEY DBINC_KEY DB_NAME:8 CON_ID PDB_NAME:128 PDB_KEY PDBINC_KEY TS# TABLESPACE_NAME:30 FILE# CREATION_CHANGE# CREATION_TIME:d DROP_CHANGE# DROP_TIME:d BYTES BLOCKS BLOCK_SIZE NAME:1024 STOP_CHANGE# STOP_TIME:d READ_ONLY RFILE# INCLUDED_IN_DATABASE_BACKUP:3 AUX_NAME:1024 ENCRYPT_IN_BACKUP:3 SITE_KEY DB_UNIQUE_NAME:512 FOREIGN_DBID FOREIGN_CREATION_CHANGE# FOREIGN_CREATION_TIME:d PLUGGED_READONLY:3 PLUGIN_CHANGE# PLUGIN_RESETLOGS_CHANGE# PLUGIN_RESETLOGS_TIME:d CREATION_THREAD CREATION_SIZE',
    reads: 'ENABLED:10 LAST_CHANGE# LAST_TIME:d CREATE_BYTES',
    derived: 'PDB_NAME TABLESPACE_NAME DROP_CHANGE# DROP_TIME STOP_CHANGE# STOP_TIME READ_ONLY INCLUDED_IN_DATABASE_BACKUP ENCRYPT_IN_BACKUP DB_UNIQUE_NAME CREATION_THREAD CREATION_SIZE',
    identity: ['FILE#', 'CREATION_CHANGE#'],
    derive: (row, read) => {
      const tablespace = tablespaceOf(row['TS#'], read);
      return {
        PDB_NAME: null, TABLESPACE_NAME: tablespace.NAME ?? null, 'DROP_CHANGE#': null, DROP_TIME: null, 'STOP_CHANGE#': row['LAST_CHANGE#'], STOP_TIME: row.LAST_TIME,
        READ_ONLY: row.ENABLED === 'READ ONLY' ? 1 : 0, INCLUDED_IN_DATABASE_BACKUP: tablespace.INCLUDED_IN_DATABASE_BACKUP ?? null, ENCRYPT_IN_BACKUP: null,
        DB_UNIQUE_NAME: read('V$DATABASE', DATABASE_READ)[0]?.DB_UNIQUE_NAME ?? null,
        CREATION_THREAD: row.CREATE_BYTES === null ? 0 : 1, CREATION_SIZE: row.CREATE_BYTES === null ? 0 : Number(row.CREATE_BYTES) / Number(row.BLOCK_SIZE),
      };
    },
  },
  {
    table: 'TF', view: 'RC_TEMPFILE', source: 'V$TEMPFILE', lifecycle: 'schema', structural: true,
    shape: 'DB_KEY DBINC_KEY DB_NAME:8 CON_ID PDB_NAME:128 PDB_KEY TS# TABLESPACE_NAME:30 FILE# CREATION_CHANGE# CREATION_TIME:d DROP_CHANGE# DROP_TIME:d BYTES BLOCKS BLOCK_SIZE NAME:1024 RFILE# AUTOEXTEND:3 MAXSIZE NEXTSIZE BIGFILE:3 SITE_KEY DB_UNIQUE_NAME:512 TABLESPACE_CREATION_CHANGE# TABLESPACE_CREATION_TIME:d TABLESPACE_DROP_CHANGE# TABLESPACE_DROP_TIME:d',
    derived: 'PDB_NAME TABLESPACE_NAME DROP_CHANGE# DROP_TIME AUTOEXTEND MAXSIZE NEXTSIZE BIGFILE DB_UNIQUE_NAME TABLESPACE_CREATION_CHANGE# TABLESPACE_CREATION_TIME TABLESPACE_DROP_CHANGE# TABLESPACE_DROP_TIME',
    identity: ['FILE#', 'CREATION_CHANGE#'],
    derive: (row, read) => {
      const tablespace = tablespaceOf(row['TS#'], read);
      const created = tablespaceCreation(row['TS#'], read);
      const file = read('DBA_TEMP_FILES', 'FILE_ID AUTOEXTENSIBLE:3 MAXBLOCKS INCREMENT_BY').find(entry => entry.FILE_ID === row['FILE#']) ?? {};
      return {
        PDB_NAME: null, TABLESPACE_NAME: tablespace.NAME ?? null, 'DROP_CHANGE#': null, DROP_TIME: null, AUTOEXTEND: file.AUTOEXTENSIBLE === 'YES' ? 'ON' : 'OFF',
        MAXSIZE: file.MAXBLOCKS ?? null, NEXTSIZE: file.INCREMENT_BY ?? null, BIGFILE: tablespace.BIGFILE ?? null,
        DB_UNIQUE_NAME: read('V$DATABASE', DATABASE_READ)[0]?.DB_UNIQUE_NAME ?? null,
        'TABLESPACE_CREATION_CHANGE#': created['CREATION_CHANGE#'], TABLESPACE_CREATION_TIME: created.CREATION_TIME, 'TABLESPACE_DROP_CHANGE#': null, TABLESPACE_DROP_TIME: null,
      };
    },
  },
  {
    table: 'ORL', view: 'RC_REDO_LOG', source: 'V$LOGFILE', lifecycle: 'current', structural: true,
    shape: 'DB_KEY DBINC_KEY DB_NAME:8 THREAD# GROUP# NAME:1024 SITE_KEY BYTES TYPE:7', reads: 'MEMBER:1024', derived: 'THREAD# NAME BYTES', identity: ['NAME'],
    derive: (row, read) => {
      const group = read('V$LOG', 'GROUP# THREAD# BYTES').find(entry => entry['GROUP#'] === row['GROUP#']) ?? {};
      return { 'THREAD#': group['THREAD#'] ?? 1, NAME: row.MEMBER, BYTES: group.BYTES ?? null };
    },
  },
  {
    table: 'RT', view: 'RC_REDO_THREAD', source: 'V$THREAD', lifecycle: 'current',
    shape: 'DB_KEY DBINC_KEY DB_NAME:8 THREAD# STATUS:1 SEQUENCE# ENABLE_CHANGE# ENABLE_TIME:d DISABLE_CHANGE# DISABLE_TIME:d', reads: 'ENABLED:8',
    derived: 'STATUS ENABLE_CHANGE# ENABLE_TIME DISABLE_CHANGE# DISABLE_TIME', identity: ['THREAD#'],
    derive: (row, read) => {
      const database = read('V$DATABASE', DATABASE_READ)[0] ?? {};
      return { STATUS: row.ENABLED === 'DISABLED' ? 'D' : 'E', 'ENABLE_CHANGE#': database['RESETLOGS_CHANGE#'] ?? null, ENABLE_TIME: database.RESETLOGS_TIME ?? null, 'DISABLE_CHANGE#': 0, DISABLE_TIME: null };
    },
  },
  {
    table: 'CONF', view: 'RC_RMAN_CONFIGURATION', source: 'V$RMAN_CONFIGURATION', lifecycle: 'current', structural: true,
    shape: 'DB_KEY CONF# NAME:65 VALUE:1025 DB_UNIQUE_NAME:512 SITE_KEY', derived: 'DB_UNIQUE_NAME', identity: ['CONF#'],
    derive: (_row, read) => ({ DB_UNIQUE_NAME: read('V$DATABASE', DATABASE_READ)[0]?.DB_UNIQUE_NAME ?? null }),
  },
  {
    table: 'NRSP', view: 'RC_RESTORE_POINT', source: 'V$RESTORE_POINT', lifecycle: 'current',
    shape: 'DBINC_KEY RECID STAMP SITE_KEY NAME:128 RESTORE_POINT_TIME:d CREATION_TIME:d SCN LONG_TERM:3 PRESERVED:3 GUARANTEE_FLASHBACK_DATABASE:3 PDB_KEY CLEAN:3',
    hidden: 'DB_KEY', reads: 'TIME:d', derived: 'RECID STAMP CREATION_TIME LONG_TERM CLEAN', identity: ['NAME'],
    derive: row => ({ RECID: null, STAMP: null, CREATION_TIME: row.TIME, LONG_TERM: 'NO', CLEAN: 'NO' }),
  },
  {
    table: 'BCR', view: 'RC_DATABASE_BLOCK_CORRUPTION', source: 'V$DATABASE_BLOCK_CORRUPTION', lifecycle: 'current',
    shape: 'DB_KEY DBINC_KEY FILE# BLOCK# BLOCKS CORRUPTION_CHANGE# CORRUPTION_TYPE:9', identity: ['FILE#', 'BLOCK#'],
  },
  {
    table: 'RLH', view: 'RC_LOG_HISTORY', source: 'V$LOG_HISTORY', lifecycle: 'record',
    shape: 'DB_KEY DBINC_KEY DB_NAME:8 RECID STAMP THREAD# SEQUENCE# FIRST_CHANGE# FIRST_TIME:d NEXT_CHANGE# CLEARED:3',
    reads: 'RESETLOGS_CHANGE# RESETLOGS_TIME:d', derived: 'CLEARED', identity: RECORD_IDENTITY, derive: () => ({ CLEARED: null }),
  },
  {
    table: 'RSR', view: 'RC_RMAN_STATUS', key: 'RSR_KEY', source: 'V$RMAN_STATUS', lifecycle: 'record',
    shape: 'DB_KEY DBINC_KEY DB_NAME:8 RECID STAMP RSR_KEY PARENT_KEY SESSION_KEY ROW_TYPE:33 ROW_LEVEL OPERATION:33 STATUS:33 COMMAND_ID:33 MBYTES_PROCESSED START_TIME:d END_TIME:d JOB_KEY INPUT_BYTES OUTPUT_BYTES OPTIMIZED:3 OBJECT_TYPE:80 SESSION_RECID SESSION_STAMP OUTPUT_DEVICE_TYPE:17 SITE_KEY OSB_ALLOCATED:3',
    reads: 'PARENT_RECID PARENT_STAMP', identity: RECORD_IDENTITY, keeps: row => row.ROW_TYPE === 'SESSION' || !String(row.STATUS).startsWith('RUNNING'),
    parents: [
      { column: 'PARENT_KEY', table: 'RSR', locate: row => (row.PARENT_RECID === null ? 'SELF' : `${row.PARENT_RECID}|${row.PARENT_STAMP}`) },
      { column: 'SESSION_KEY', table: 'RSR', locate: row => (row.SESSION_RECID === null ? 'SELF' : `${row.SESSION_RECID}|${row.SESSION_STAMP}`) },
      { column: 'JOB_KEY', table: 'RSR', locate: row => (row.SESSION_RECID === null ? 'SELF' : `${row.SESSION_RECID}|${row.SESSION_STAMP}`) },
    ],
  },
  {
    table: 'RSRJ', view: 'RC_RMAN_BACKUP_JOB_DETAILS', source: 'V$RMAN_BACKUP_JOB_DETAILS', lifecycle: 'record',
    shape: 'DB_KEY DB_NAME:8 SESSION_KEY SESSION_RECID SESSION_STAMP COMMAND_ID:33 START_TIME:d END_TIME:d INPUT_BYTES OUTPUT_BYTES STATUS_WEIGHT OPTIMIZED_WEIGHT INPUT_TYPE_WEIGHT OUTPUT_DEVICE_TYPE:17 AUTOBACKUP_COUNT BACKED_BY_OSB:3 AUTOBACKUP_DONE:3 STATUS:23 INPUT_TYPE:13 OPTIMIZED:3 ELAPSED_SECONDS COMPRESSION_RATIO INPUT_BYTES_PER_SEC OUTPUT_BYTES_PER_SEC INPUT_BYTES_DISPLAY:4000 OUTPUT_BYTES_DISPLAY:4000 INPUT_BYTES_PER_SEC_DISPLAY:4000 OUTPUT_BYTES_PER_SEC_DISPLAY:4000 TIME_TAKEN_DISPLAY:4000',
    derived: 'INPUT_TYPE_WEIGHT', derive: () => ({ INPUT_TYPE_WEIGHT: null }), identity: ['SESSION_RECID', 'SESSION_STAMP'], parents: [ownerSession],
  },
  {
    table: 'ROUT', view: 'RC_RMAN_OUTPUT', source: 'V$RMAN_OUTPUT', lifecycle: 'record',
    shape: 'DB_KEY RSR_KEY SITE_KEY SESSION_KEY RECID STAMP OUTPUT:130', reads: 'RMAN_STATUS_RECID RMAN_STATUS_STAMP SESSION_RECID SESSION_STAMP', identity: RECORD_IDENTITY, parents: [runBy, ownerSession],
  },
  {
    table: 'AL', view: 'RC_ARCHIVED_LOG', key: 'AL_KEY', source: 'V$ARCHIVED_LOG', lifecycle: 'record', gone: row => row.DELETED === 'YES' || row.STATUS === 'D',
    shape: 'DB_KEY DBINC_KEY DB_NAME:8 AL_KEY RECID STAMP NAME:1024 THREAD# SEQUENCE# RESETLOGS_CHANGE# RESETLOGS_TIME:d FIRST_CHANGE# FIRST_TIME:d NEXT_CHANGE# NEXT_TIME:d BLOCKS BLOCK_SIZE COMPLETION_TIME:d ARCHIVED:3 STATUS:1 IS_STANDBY:3 DICTIONARY_BEGIN:3 DICTIONARY_END:3 IS_RECOVERY_DEST_FILE:3 COMPRESSED:3 CREATOR:7 TERMINAL:3 SITE_KEY',
    reads: 'STANDBY_DEST:3 DELETED:3', derived: 'IS_STANDBY TERMINAL', derive: row => ({ IS_STANDBY: row.STANDBY_DEST, TERMINAL: 'NO' }), identity: RECORD_IDENTITY,
  },
  {
    table: 'BS', view: 'RC_BACKUP_SET', key: 'BS_KEY', source: 'V$BACKUP_SET', lifecycle: 'record', gone: setIsGone,
    shape: 'DB_KEY DB_ID PDB_KEY BS_KEY RECID STAMP SET_STAMP SET_COUNT BACKUP_TYPE:1 INCREMENTAL_LEVEL PIECES START_TIME:d COMPLETION_TIME:d ELAPSED_SECONDS STATUS:1 CONTROLFILE_INCLUDED:7 INPUT_FILE_SCAN_ONLY:3 KEEP:3 KEEP_UNTIL:d KEEP_OPTIONS:11 BLOCK_SIZE SITE_KEY MULTI_SECTION:3',
    derived: 'STATUS', derive: (row, read) => ({ STATUS: setStatus(row, read) }), identity: ['SET_STAMP', 'SET_COUNT'],
  },
  {
    table: 'BP', view: 'RC_BACKUP_PIECE', key: 'BP_KEY', source: 'V$BACKUP_PIECE', lifecycle: 'record', gone: row => row.STATUS === 'D', parents: [inSet, runBy],
    shape: 'DB_KEY DB_ID PDB_KEY BP_KEY RECID STAMP BS_KEY SET_STAMP SET_COUNT BACKUP_TYPE:1 INCREMENTAL_LEVEL PIECE# COPY# DEVICE_TYPE:255 HANDLE:1024 COMMENTS:255 MEDIA:80 MEDIA_POOL CONCUR:3 TAG:32 START_TIME:d COMPLETION_TIME:d ELAPSED_SECONDS STATUS:1 BYTES IS_RECOVERY_DEST_FILE:3 RSR_KEY COMPRESSED:3 SITE_KEY ENCRYPTED:3 BACKED_BY_OSB:3 BA_ACCESS:11 VB_KEY VIRTUAL:3 LIB_KEY',
    reads: 'RMAN_STATUS_RECID RMAN_STATUS_STAMP', derived: 'BACKUP_TYPE INCREMENTAL_LEVEL BA_ACCESS VB_KEY VIRTUAL LIB_KEY', identity: RECORD_IDENTITY,
    derive: (row, read) => {
      const set = backupSetOf(row, read);
      return { BACKUP_TYPE: set.BACKUP_TYPE ?? null, INCREMENTAL_LEVEL: set.INCREMENTAL_LEVEL ?? null, BA_ACCESS: 'Unknown', VB_KEY: null, VIRTUAL: 'NO', LIB_KEY: null };
    },
  },
  {
    table: 'BDF', view: 'RC_BACKUP_DATAFILE', key: 'BDF_KEY', source: 'V$BACKUP_DATAFILE', keeps: row => row['FILE#'] !== 0, lifecycle: 'record', gone: setIsGone, parents: [inSet],
    shape: 'DB_KEY DBINC_KEY DB_NAME:8 PDB_KEY BDF_KEY RECID STAMP BS_KEY SET_STAMP SET_COUNT BS_RECID BS_STAMP BACKUP_TYPE:1 INCREMENTAL_LEVEL COMPLETION_TIME:d FILE# CREATION_CHANGE# CREATION_TIME:d RESETLOGS_CHANGE# RESETLOGS_TIME:d INCREMENTAL_CHANGE# CHECKPOINT_CHANGE# CHECKPOINT_TIME:d ABSOLUTE_FUZZY_CHANGE# DATAFILE_BLOCKS BLOCKS BLOCK_SIZE STATUS:1 BS_LEVEL PIECES BLOCKS_READ MARKED_CORRUPT USED_CHANGE_TRACKING:3 USED_OPTIMIZATION:3 PCT_NOTREAD FOREIGN_DBID PLUGGED_READONLY:3 PLUGIN_CHANGE# PLUGIN_RESETLOGS_CHANGE# PLUGIN_RESETLOGS_TIME:d SECTION_SIZE SPARSE_BACKUP:3',
    derived: 'BS_RECID BS_STAMP BACKUP_TYPE STATUS BS_LEVEL PIECES PCT_NOTREAD', identity: ['SET_STAMP', 'SET_COUNT', 'FILE#'],
    derive: (row, read) => ({
      ...fromBackupSet(row, read),
      PCT_NOTREAD: Number(row.DATAFILE_BLOCKS) > 0 ? Math.max(0, Math.round((1 - Number(row.BLOCKS_READ) / Number(row.DATAFILE_BLOCKS)) * 100)) : 0,
    }),
  },
  {
    table: 'BCF', view: 'RC_BACKUP_CONTROLFILE', key: 'BCF_KEY', source: 'V$BACKUP_DATAFILE', keeps: row => row['FILE#'] === 0, lifecycle: 'record', gone: setIsGone, parents: [inSet],
    shape: 'DB_KEY DBINC_KEY DB_NAME:8 BCF_KEY RECID STAMP BS_KEY SET_STAMP SET_COUNT RESETLOGS_CHANGE# RESETLOGS_TIME:d CHECKPOINT_CHANGE# CHECKPOINT_TIME:d CREATION_TIME:d BLOCK_SIZE OLDEST_OFFLINE_RANGE STATUS:1 BS_RECID BS_STAMP BS_LEVEL COMPLETION_TIME:d CONTROLFILE_TYPE:1 BLOCKS AUTOBACKUP_DATE:d AUTOBACKUP_SEQUENCE',
    reads: 'FILE#', derived: 'BS_RECID BS_STAMP STATUS BS_LEVEL AUTOBACKUP_DATE AUTOBACKUP_SEQUENCE', identity: ['SET_STAMP', 'SET_COUNT'],
    derive: (row, read) => ({ ...fromBackupSet(row, read), ...autobackupOf(row, read) }),
  },
  {
    table: 'BSF', view: 'RC_BACKUP_SPFILE', key: 'BSF_KEY', source: 'V$BACKUP_SPFILE', lifecycle: 'record', gone: setIsGone, parents: [inSet],
    shape: 'DB_KEY BSF_KEY RECID STAMP BS_KEY SET_STAMP SET_COUNT MODIFICATION_TIME:d STATUS:1 BS_RECID BS_STAMP COMPLETION_TIME:d BYTES DB_UNIQUE_NAME:30',
    derived: 'STATUS BS_RECID BS_STAMP', derive: fromBackupSet, identity: ['SET_STAMP', 'SET_COUNT'],
  },
  {
    table: 'BRL', view: 'RC_BACKUP_REDOLOG', key: 'BRL_KEY', source: 'V$BACKUP_REDOLOG', lifecycle: 'record', gone: setIsGone, parents: [inSet],
    shape: 'DB_KEY DBINC_KEY DB_NAME:8 BRL_KEY RECID STAMP BS_KEY SET_STAMP SET_COUNT BACKUP_TYPE:1 COMPLETION_TIME:d THREAD# SEQUENCE# RESETLOGS_CHANGE# RESETLOGS_TIME:d FIRST_CHANGE# FIRST_TIME:d NEXT_CHANGE# NEXT_TIME:d BLOCKS BLOCK_SIZE STATUS:1 BS_RECID BS_STAMP PIECES TERMINAL:3 PARTIAL:3',
    derived: 'BACKUP_TYPE COMPLETION_TIME STATUS BS_RECID BS_STAMP PIECES TERMINAL PARTIAL', identity: ['SET_STAMP', 'SET_COUNT', 'THREAD#', 'SEQUENCE#', 'FIRST_CHANGE#'],
    derive: (row, read) => ({ ...fromBackupSet(row, read), COMPLETION_TIME: backupSetOf(row, read).COMPLETION_TIME ?? null, TERMINAL: 'NO', PARTIAL: 'NO' }),
  },
  {
    table: 'CDF', view: 'RC_DATAFILE_COPY', key: 'CDF_KEY', source: 'V$DATAFILE_COPY', keeps: row => row['FILE#'] !== 0, lifecycle: 'record', gone: row => row.STATUS === 'D', parents: [runBy],
    shape: 'DB_KEY DBINC_KEY DB_NAME:8 PDB_KEY CDF_KEY RECID STAMP NAME:1024 TAG:32 FILE# CREATION_CHANGE# CREATION_TIME:d RESETLOGS_CHANGE# RESETLOGS_TIME:d INCREMENTAL_LEVEL CHECKPOINT_CHANGE# CHECKPOINT_TIME:d ABSOLUTE_FUZZY_CHANGE# RECOVERY_FUZZY_CHANGE# RECOVERY_FUZZY_TIME:d ONLINE_FUZZY:3 BACKUP_FUZZY:3 BLOCKS BLOCK_SIZE COMPLETION_TIME:d STATUS:1 KEEP:3 KEEP_UNTIL:d KEEP_OPTIONS:11 SCANNED:3 IS_RECOVERY_DEST_FILE:3 RSR_KEY MARKED_CORRUPT SITE_KEY FOREIGN_DBID PLUGGED_READONLY:3 PLUGIN_CHANGE# PLUGIN_RESETLOGS_CHANGE# PLUGIN_RESETLOGS_TIME:d SPARSE_BACKUP:3',
    reads: 'RMAN_STATUS_RECID RMAN_STATUS_STAMP', identity: RECORD_IDENTITY,
  },
  {
    table: 'CCF', view: 'RC_CONTROLFILE_COPY', key: 'CCF_KEY', source: 'V$DATAFILE_COPY', keeps: row => row['FILE#'] === 0, lifecycle: 'record', gone: row => row.STATUS === 'D', parents: [runBy],
    shape: 'DB_KEY DBINC_KEY DB_NAME:8 CCF_KEY RECID STAMP NAME:1024 TAG:32 RESETLOGS_CHANGE# RESETLOGS_TIME:d CHECKPOINT_CHANGE# CHECKPOINT_TIME:d CREATION_TIME:d BLOCKS BLOCK_SIZE OLDEST_OFFLINE_RANGE COMPLETION_TIME:d STATUS:1 CONTROLFILE_TYPE:1 KEEP:3 KEEP_UNTIL:d KEEP_OPTIONS:11 IS_RECOVERY_DEST_FILE:3 RSR_KEY SITE_KEY',
    reads: 'FILE# RMAN_STATUS_RECID RMAN_STATUS_STAMP', identity: RECORD_IDENTITY,
  },
];

export interface OwnedTable {
  readonly table: string;
  readonly shape: string;
  readonly primaryKey?: string;
  readonly view?: { readonly name: string; readonly select: string };
}

const SITE_SHAPE = 'SITE_KEY DB_KEY DATABASE_ROLE:7 CF_CREATE_TIME:d DB_UNIQUE_NAME:120 HIGH_CONF_RECID FORCE_RESYNC2CF:3 HIGH_ROUT_STAMP INST_STARTUP_STAMP LAST_KCCDIVTS HIGH_IC_RECID DBINC_KEY CKP_SCN FULL_CKP_CF_SEQ JOB_CKP_CF_SEQ HIGH_TS_RECID HIGH_DF_RECID HIGH_RT_RECID HIGH_ORL_RECID HIGH_OFFR_RECID HIGH_RLH_RECID HIGH_AL_RECID HIGH_BS_RECID HIGH_BP_RECID HIGH_BDF_RECID HIGH_CDF_RECID HIGH_BRL_RECID HIGH_BCB_RECID HIGH_CCB_RECID HIGH_DO_RECID HIGH_PC_RECID HIGH_BSF_RECID HIGH_RSR_RECID HIGH_TF_RECID HIGH_GRSP_RECID HIGH_NRSP_RECID HIGH_BCR_RECID LOW_BCR_RECID BCR_IN_USE:3 HIGH_PDB_RECID HIGH_PIC_RECID';

export const SITE_COLUMNS = shapeOf(SITE_SHAPE);

const names = (shape: string): string => shapeOf(shape).map(column => column.name).join(', ');

const OF_DATABASE = 'FROM %s t, DB d, DBINC i WHERE t.DB_KEY = d.DB_KEY AND i.DBINC_KEY = d.CURR_DBINC_KEY';

export const OWNED_TABLES: readonly OwnedTable[] = [
  { table: 'RCVER', shape: 'VERSION:15', view: { name: 'RC_RCVER', select: 'SELECT VERSION FROM RCVER' } },
  { table: 'CONFIG', shape: 'NAME:30 VALUE:100' },
  { table: 'DB', shape: 'DB_KEY DB_ID REG_DB_UNIQUE_NAME:30 CURR_DBINC_KEY PDB_KEY PDBINC_KEY', primaryKey: 'DB_KEY', view: {
    name: 'RC_DATABASE',
    select: 'SELECT d.DB_KEY, d.CURR_DBINC_KEY DBINC_KEY, d.DB_ID DBID, i.DB_NAME NAME, i.RESETLOGS_CHANGE#, i.RESETLOGS_TIME, i.FINAL_CHANGE# FROM DB d, DBINC i WHERE i.DBINC_KEY = d.CURR_DBINC_KEY',
  } },
  { table: 'DBINC', shape: 'DBINC_KEY DB_KEY DB_NAME:8 RESETLOGS_CHANGE# RESETLOGS_TIME:d PARENT_DBINC_KEY PRIOR_RESETLOGS_CHANGE# PRIOR_RESETLOGS_TIME:d STATUS:8 FINAL_CHANGE#', primaryKey: 'DBINC_KEY', view: {
    name: 'RC_DATABASE_INCARNATION',
    select: "SELECT i.DB_KEY, d.DB_ID DBID, i.DBINC_KEY, i.DB_NAME NAME, i.RESETLOGS_CHANGE#, i.RESETLOGS_TIME, DECODE(i.DBINC_KEY, d.CURR_DBINC_KEY, 'YES', 'NO') CURRENT_INCARNATION, i.PARENT_DBINC_KEY, i.PRIOR_RESETLOGS_CHANGE#, i.PRIOR_RESETLOGS_TIME, i.STATUS, d.REG_DB_UNIQUE_NAME, 0 CON_ID FROM DBINC i, DB d WHERE d.DB_KEY = i.DB_KEY",
  } },
  { table: 'NODE', shape: SITE_SHAPE, primaryKey: 'SITE_KEY', view: { name: 'RC_SITE', select: `SELECT ${names(SITE_SHAPE)} FROM NODE` } },
  { table: 'CKP', shape: 'CKP_KEY DB_KEY DBINC_KEY CKP_SCN CKP_CF_SEQ CKP_TIME:d CKP_TYPE:11 CKP_DB_STATUS:7 SITE_KEY CF_CREATE_TIME:d RESYNC_TIME:d', primaryKey: 'CKP_KEY', view: {
    name: 'RC_CHECKPOINT',
    select: `SELECT t.DB_KEY, t.DBINC_KEY, i.DB_NAME, t.CKP_KEY, t.CKP_SCN, t.CKP_CF_SEQ, t.CKP_TIME, t.CKP_TYPE, t.CKP_DB_STATUS, t.SITE_KEY ${OF_DATABASE.replace('%s', 'CKP')}`,
  } },
  { table: 'SCR', shape: 'SCR_KEY DB_KEY SCR_NAME:100 SCR_COMMENT:255', primaryKey: 'SCR_KEY', view: {
    name: 'RC_STORED_SCRIPT',
    select: "SELECT s.DB_KEY, NVL((SELECT i.DB_NAME FROM DB d, DBINC i WHERE d.DB_KEY = s.DB_KEY AND i.DBINC_KEY = d.CURR_DBINC_KEY), 'GLOBAL') DB_NAME, s.SCR_NAME SCRIPT_NAME, s.SCR_COMMENT SCRIPT_COMMENT FROM SCR s",
  } },
  { table: 'SCRL', shape: 'SCR_KEY LINENUM TEXT:1024', view: {
    name: 'RC_STORED_SCRIPT_LINE', select: 'SELECT s.DB_KEY, s.SCR_NAME SCRIPT_NAME, l.LINENUM LINE, l.TEXT FROM SCR s, SCRL l WHERE l.SCR_KEY = s.SCR_KEY',
  } },
];

export const EXTRA_VIEWS: readonly { readonly name: string; readonly select: string }[] = [
  { name: 'RC_RESYNC', select: `SELECT t.DB_KEY, t.DBINC_KEY, i.DB_NAME, t.CKP_KEY RESYNC_KEY, t.CKP_SCN CONTROLFILE_CHANGE#, t.CKP_TIME CONTROLFILE_TIME, t.CKP_CF_SEQ CONTROLFILE_SEQUENCE#, t.CF_CREATE_TIME CONTROLFILE_VERSION, t.CKP_TYPE RESYNC_TYPE, t.CKP_DB_STATUS DB_STATUS, t.RESYNC_TIME ${OF_DATABASE.replace('%s', 'CKP')}` },
];

export function storedColumns(record: MirroredRecord): ColumnShape[] {
  const own = shapeOf(record.shape).filter(column => JOINED_COLUMNS[column.name] === undefined);
  const keyed = record.key === undefined || own.some(column => column.name === record.key) ? own : [...shapeOf(record.key), ...own];
  return [...keyed, ...shapeOf(record.hidden ?? '')];
}

export function sourceShape(record: MirroredRecord): string {
  const derived = new Set([...(record.derived ?? '').split(/\s+/), record.key, ...(record.parents ?? []).map(parent => parent.column)]);
  const tokens = `${record.shape} ${record.reads ?? ''}`.split(/\s+/).filter(Boolean);
  return tokens.filter(token => {
    const name = token.split(':')[0];
    return !derived.has(name) && !SESSION_COLUMNS.has(name) && JOINED_COLUMNS[name] === undefined;
  }).join(' ');
}

function tableDdl(table: string, columns: readonly ColumnShape[], primaryKey: string | undefined, tablespace: string | undefined): string {
  const body = columns.map(column => `${column.name} ${column.type}${column.name === primaryKey ? ' NOT NULL' : ''}`);
  const owned = table !== 'DB' && columns.some(column => column.name === 'DB_KEY') ? [`CONSTRAINT ${table}_F1 FOREIGN KEY (DB_KEY) REFERENCES DB (DB_KEY) ON DELETE CASCADE`] : [];
  const inScript = table === 'SCRL' ? ['CONSTRAINT SCRL_F1 FOREIGN KEY (SCR_KEY) REFERENCES SCR (SCR_KEY) ON DELETE CASCADE'] : [];
  const key = primaryKey === undefined ? [] : [`CONSTRAINT ${table}_P PRIMARY KEY (${primaryKey})`];
  return `CREATE TABLE ${table} (${[...body, ...key, ...owned, ...inScript].join(', ')})${tablespace === undefined ? '' : ` TABLESPACE ${tablespace}`}`;
}

function mirroredView(record: MirroredRecord): string {
  const columns = shapeOf(record.shape).map(({ name }) => (JOINED_COLUMNS[name] === undefined ? `t.${name}` : `${JOINED_COLUMNS[name]} ${name}`));
  return `CREATE VIEW ${record.view} AS SELECT ${columns.join(', ')} ${OF_DATABASE.replace('%s', record.table)}`;
}

export function catalogDdl(tablespace?: string): string[] {
  return [
    ...OWNED_TABLES.map(owned => tableDdl(owned.table, shapeOf(owned.shape), owned.primaryKey, tablespace)),
    ...MIRRORED_RECORDS.map(record => tableDdl(record.table, storedColumns(record), record.key, tablespace)),
    'CREATE SEQUENCE RMAN_SEQ',
    ...OWNED_TABLES.flatMap(owned => (owned.view === undefined ? [] : [`CREATE VIEW ${owned.view.name} AS ${owned.view.select}`])),
    ...EXTRA_VIEWS.map(view => `CREATE VIEW ${view.name} AS ${view.select}`),
    ...MIRRORED_RECORDS.map(mirroredView),
  ];
}

export function catalogRemoval(): string[] {
  return [
    ...[...OWNED_TABLES.flatMap(owned => (owned.view === undefined ? [] : [owned.view.name])), ...EXTRA_VIEWS.map(view => view.name), ...MIRRORED_RECORDS.map(record => record.view)].map(view => `DROP VIEW ${view}`),
    ...[...MIRRORED_RECORDS.map(record => record.table), ...OWNED_TABLES.map(owned => owned.table).reverse()].map(table => `DROP TABLE ${table} CASCADE CONSTRAINTS PURGE`),
    'DROP SEQUENCE RMAN_SEQ',
  ];
}
