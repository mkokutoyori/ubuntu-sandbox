const FIXED_PREFIXES = ['V$', 'GV$', 'X$', 'V_$', 'GV_$'];

const READABLE_BEFORE_OPEN: ReadonlySet<string> = new Set(['DUAL']);

function referencedObjects(sql: string): string[] {
  const names: string[] = [];
  for (const match of sql.matchAll(/\b(?:FROM|JOIN)\s+([A-Za-z_$#][\w$#.]*)/gi)) {
    names.push(match[1].toUpperCase());
  }
  return names;
}

export function isReadableBeforeOpen(name: string): boolean {
  const bare = name.includes('.') ? name.slice(name.indexOf('.') + 1) : name;
  return READABLE_BEFORE_OPEN.has(bare) || FIXED_PREFIXES.some(p => bare.startsWith(p));
}

export function mountedRefusesQuery(sql: string): boolean {
  const upper = sql.trim().toUpperCase();
  if (!upper.startsWith('SELECT') && !upper.startsWith('WITH')) return false;
  const objects = referencedObjects(upper);
  if (objects.length === 0) return false;
  return objects.some(name => !isReadableBeforeOpen(name));
}

const READ_FROM_THE_CONTROL_FILE: ReadonlySet<string> = new Set([
  'V$ARCHIVE', 'V$ARCHIVED_LOG', 'V$ARCHIVE_DEST_STATUS', 'V$ARCHIVE_GAP', 'V$BACKUP', 'V$BACKUP_ARCHIVELOG_DETAILS', 'V$BACKUP_ARCHIVELOG_SUMMARY',
  'V$BACKUP_CONTROLFILE_DETAILS', 'V$BACKUP_CONTROLFILE_SUMMARY', 'V$BACKUP_COPY_DETAILS', 'V$BACKUP_COPY_SUMMARY', 'V$BACKUP_CORRUPTION',
  'V$BACKUP_DATAFILE', 'V$BACKUP_DATAFILE_DETAILS', 'V$BACKUP_DATAFILE_SUMMARY', 'V$BACKUP_NONLOGGED', 'V$BACKUP_PIECE', 'V$BACKUP_PIECE_DETAILS',
  'V$BACKUP_REDOLOG', 'V$BACKUP_SET', 'V$BACKUP_SET_DETAILS', 'V$BACKUP_SET_SUMMARY', 'V$BACKUP_SPFILE', 'V$BACKUP_SPFILE_DETAILS',
  'V$BACKUP_SPFILE_SUMMARY', 'V$BLOCK_CHANGE_TRACKING', 'V$CONTROLFILE_RECORD_SECTION', 'V$COPY_CORRUPTION', 'V$COPY_NONLOGGED', 'V$DATABASE',
  'V$DATABASE_BLOCK_CORRUPTION', 'V$DATABASE_INCARNATION', 'V$DATAFILE', 'V$DATAFILE_COPY', 'V$DATAFILE_HEADER', 'V$DBFILE',
  'V$DB_TRANSPORTABLE_PLATFORM', 'V$DELETED_OBJECT', 'V$DG_BROKER_CONFIG', 'V$FILESTAT', 'V$FILE_CACHE_TRANSFER', 'V$FILE_HISTOGRAM',
  'V$FILE_OPTIMIZED_HISTOGRAM', 'V$FILE_PING', 'V$FLASHBACK_DATABASE_LOG', 'V$FLASHBACK_DATABASE_LOGFILE', 'V$FLASH_RECOVERY_AREA_USAGE',
  'V$FOREIGN_ARCHIVED_LOG', 'V$GOLDENGATE_CAPTURE', 'V$INSTANCE_LOG_GROUP', 'V$IOSTAT_FILE', 'V$LOG', 'V$LOGFILE', 'V$LOGHIST', 'V$LOG_HISTORY',
  'V$NONLOGGED_BLOCK', 'V$OFFLINE_RANGE', 'V$PROXY_ARCHIVEDLOG', 'V$PROXY_ARCHIVELOG_DETAILS', 'V$PROXY_ARCHIVELOG_SUMMARY', 'V$PROXY_COPY_DETAILS',
  'V$PROXY_COPY_SUMMARY', 'V$PROXY_DATAFILE', 'V$RECOVERY_AREA_USAGE', 'V$RECOVERY_FILE_DEST', 'V$RECOVERY_FILE_STATUS', 'V$RECOVERY_LOG',
  'V$RECOVER_FILE', 'V$RESTORE_POINT', 'V$RMAN_CONFIGURATION', 'V$SORT_SEGMENT', 'V$SORT_USAGE', 'V$STANDBY_LOG', 'V$STREAMS_CAPTURE',
  'V$TABLESPACE', 'V$TEMPFILE', 'V$TEMPSTAT', 'V$TEMP_CACHE_TRANSFER', 'V$TEMP_PING', 'V$THREAD', 'V$UNUSABLE_BACKUPFILE_DETAILS',
  'V$XSTREAM_CAPTURE',
]);

export function isReadFromTheControlFile(name: string): boolean {
  const bare = name.toUpperCase().slice(name.indexOf('.') + 1);
  return READ_FROM_THE_CONTROL_FILE.has(bare.replace(/^G?V_?\$/, 'V$$'));
}

export function unmountedRefusesQuery(sql: string): boolean {
  const upper = sql.trim().toUpperCase();
  if (!upper.startsWith('SELECT') && !upper.startsWith('WITH')) return false;
  return referencedObjects(upper).some(isReadFromTheControlFile);
}

const SERVED_WITHOUT_INSTANCE = /^\s*(?:STARTUP|SHUTDOWN|COMMIT|ROLLBACK|CREATE\s+S?PFILE)\b/i;

export function idleInstanceRefuses(sql: string): boolean {
  return !SERVED_WITHOUT_INSTANCE.test(sql);
}
