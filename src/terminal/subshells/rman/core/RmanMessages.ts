import { ORACLE_ERRORS, oracleError, osAdditionalInformation, osErrorLines } from '@/database/oracle/OracleConfig';
import type { Errno } from '@/network/core/Errno';
export { OS_ERROR_NO_SUCH_FILE } from '@/database/oracle/OracleConfig';
import { rmanErrorMessage, type RmanError } from './RmanError';

export const RMAN_ERRORS = {
  RMAN_00554: 'RMAN-00554: initialization of internal recovery manager package failed',
  RMAN_00600: 'RMAN-00600: internal error, arguments [%s] [%s] [%s] [%s] [%s]',
  RMAN_03999: 'RMAN-03999: Oracle error occurred while converting a date: ORA-%s: %s',
  RMAN_00558: 'RMAN-00558: error encountered while parsing input commands',
  RMAN_00558_CONFIGURE_SCOPE: 'RMAN-00558: CONFIGURE requires a session-scoped config',
  RMAN_06532: 'RMAN-06532: redundancy count must be greater than zero',
  RMAN_06621: 'RMAN-06621: Recovery window days must be greater than zero',
  RMAN_06475: 'RMAN-06475: parallelism setting out of range (1-254): %s',
  RMAN_06411: 'RMAN-06411: backup copies setting out of range (1-4): %s',
  RMAN_06011: 'RMAN-06011: invalid level specified: %s',
  RMAN_06275: 'RMAN-06275: invalid number of days specified for report : %s days',
  RMAN_06192: 'RMAN-06192: maximum value for MAXPIECESIZE or MAXSETSIZE must be between 1 KB and 2048 GB',
  RMAN_00558_RELEASE_ALIAS: 'RMAN-00558: RELEASE CHANNEL requires an alias',
  RMAN_00558_RELEASE_POOL: 'RMAN-00558: RELEASE CHANNEL requires a session pool',
  RMAN_00558_ALLOCATE_ALIAS: 'RMAN-00558: ALLOCATE CHANNEL requires an alias',
  RMAN_00558_ALLOCATE_POOL: 'RMAN-00558: ALLOCATE CHANNEL requires a session pool',
  RMAN_00569: 'RMAN-00569: =============== ERROR MESSAGE STACK FOLLOWS ===============',
  RMAN_00571: 'RMAN-00571: ===========================================================',
  RMAN_01006: 'RMAN-01006: error signaled during parse',
  RMAN_00556: 'RMAN-00556: could not open CMDFILE "%s"',
  RMAN_01007_COMMAND_LINE: 'RMAN-01007: at line %s column %s file: command line arguments',
  RMAN_00552: 'RMAN-00552: syntax error in command line arguments',
  RMAN_00701: 'RMAN-00701: SCRIPT requires that CATALOG be specified on the command line',
  RMAN_06422: 'RMAN-06422: no channels found for SEND command',
  RMAN_01007: 'RMAN-01007: at line 1 column 1 file: standard input',
  RMAN_02001: 'RMAN-02001: unrecognized punctuation symbol "%s"',
  RMAN_01009: 'RMAN-01009: %s',
  RMAN_01009_FOUND_KEYWORD: 'RMAN-01009: syntax error: found "%s": expecting one of: "%s"',
  RMAN_01008_BAD_IDENTIFIER: 'RMAN-01008: the bad identifier was: %s',
  RMAN_01007_AT: 'RMAN-01007: at line %s column %s file: standard input',
  RMAN_01007_END_OF_INPUT: 'RMAN-01007: at line 0 column 0 file: ',
  RMAN_01009_CONNECT_CATALOG: 'RMAN-01009: CONNECT CATALOG requires a connect identifier',
  RMAN_01009_VALIDATE_TABLESPACE: 'RMAN-01009: VALIDATE TABLESPACE requires a name',
  RMAN_01009_VALIDATE_DATAFILE: 'RMAN-01009: VALIDATE DATAFILE requires a file number',
  RMAN_01009_VALIDATE_BACKUPSET: 'RMAN-01009: VALIDATE BACKUPSET requires a key',
  RMAN_01009_HOST: 'RMAN-01009: HOST is not available on this host',
  RMAN_01009_CONFIGURE_CLAUSE: 'RMAN-01009: syntax error: unrecognized CONFIGURE clause: %s',
  RMAN_01009_RESTORE_TABLESPACE: 'RMAN-01009: syntax error: RESTORE TABLESPACE requires a name',
  RMAN_01009_RESTORE_DATAFILE: 'RMAN-01009: syntax error: RESTORE DATAFILE requires a file number',
  RMAN_01009_RESTORE_SCOPE: 'RMAN-01009: syntax error: unsupported RESTORE scope %s',
  RMAN_01009_UNKNOWN_COMMAND: 'RMAN-01009: syntax error: found: unknown command: %s',
  RMAN_01009_RECOVER_TABLESPACE: 'RMAN-01009: syntax error: RECOVER TABLESPACE requires a name',
  RMAN_01009_RECOVER_DATAFILE: 'RMAN-01009: syntax error: RECOVER DATAFILE requires a file number',
  RMAN_01009_RECOVER_SCOPE: 'RMAN-01009: syntax error: unsupported RECOVER scope %s',
  RMAN_01009_RECOVER_CLAUSE: 'RMAN-01009: syntax error: unsupported RECOVER clause: %s',
  RMAN_01009_SET_UNTIL_TIME: 'RMAN-01009: SET UNTIL TIME requires a quoted date',
  RMAN_01009_SET_UNTIL_SCN: 'RMAN-01009: SET UNTIL SCN requires a number',
  RMAN_01009_SET_DBID: 'RMAN-01009: SET DBID requires a positive integer',
  RMAN_01009_SET_AUTOBACKUP_FORMAT: 'RMAN-01009: SET CONTROLFILE AUTOBACKUP FORMAT requires a format that contains %F',
  RMAN_01009_SET_MAXCORRUPT: 'RMAN-01009: SET MAXCORRUPT requires a datafile number and a limit',
  RMAN_01009_SET_NEWNAME: 'RMAN-01009: SET NEWNAME requires datafile number + path',
  RMAN_01009_CHANGE_TAG: 'RMAN-01009: CHANGE BACKUP TAG requires a tag',
  RMAN_01009_CHANGE_BACKUPSET: 'RMAN-01009: CHANGE BACKUPSET requires a numeric key',
  RMAN_01009_SWITCH_HOST: 'RMAN-01009: SWITCH is not available on this host',
  RMAN_01009_SWITCH_NO_DATAFILE: 'RMAN-01009: SWITCH %s: no matching datafile',
  RMAN_01009_RESTORE_CONTROLFILE_PATH: 'RMAN-01009: RESTORE CONTROLFILE FROM requires a quoted path',
  RMAN_01009_DELETE_TAG: 'RMAN-01009: DELETE BACKUP TAG requires a tag',
  RMAN_01009_DELETE_BACKUPSET: 'RMAN-01009: DELETE BACKUPSET requires a numeric key',
  RMAN_01009_DELETE_DATE: 'RMAN-01009: DELETE BACKUP %s: invalid date',
  RMAN_01009_CATALOG_PATH: 'RMAN-01009: syntax error: CATALOG %s expects a quoted path',
  RMAN_01009_CATALOG_START_WITH: 'RMAN-01009: syntax error: CATALOG START WITH expects a quoted path prefix',
  RMAN_03002: 'RMAN-03002: %s',
  RMAN_03002_NO_TARGET: 'RMAN-03002: target database is not connected',
  RMAN_03002_COMPILATION: 'RMAN-03002: failure during compilation of command',
  RMAN_03015: 'RMAN-03015: error occurred in stored script %s',
  RMAN_03002_FAILURE_AT: 'RMAN-03002: failure of %s command at %s',
  RMAN_03002_RESTORE_FAILURE: 'RMAN-03002: failure of restore command',
  RMAN_06002: 'RMAN-06002: command not allowed when not connected to a recovery catalog',
  RMAN_06004_CATALOG_ERROR: 'RMAN-06004: Oracle error from recovery catalog database: %s',
  RMAN_06433: 'RMAN-06433: error installing recovery catalog',
  RMAN_20401: 'RMAN-20401: script already exists',
  RMAN_20400: 'RMAN-20400: stored script not found',
  RMAN_03009_SQL: 'RMAN-03009: failure of sql command on default channel at %s',
  RMAN_11003: 'RMAN-11003: failure during parse/execution of SQL statement: %s',
  RMAN_03009_RESET_DATABASE: 'RMAN-03009: failure of reset database command on default channel at %s',
  RMAN_03009_CREATE_SCRIPT: 'RMAN-03009: failure of create script command on default channel at %s',
  RMAN_06083_SCRIPT: 'RMAN-06083: error when loading stored script %s',
  RMAN_06709: 'RMAN-06709: \n        No scripts in recovery catalog',
  RMAN_06703: 'RMAN-06703: could not open file: "%s" (reason=%s)',
  RMAN_06710_SCRIPT_NOT_FOUND: 'RMAN-06710: script %s not found in catalog',
  RMAN_04004: 'RMAN-04004: error from recovery catalog database: %s',
  RMAN_04004_RELAY: 'RMAN-04004: %s',
  RMAN_04005: 'RMAN-04005: error from target database: %s',
  RMAN_04006: 'RMAN-04006: error from target database: %s',
  RMAN_04006_AUXILIARY: 'RMAN-04006: error from auxiliary database: %s',
  RMAN_05001: 'RMAN-05001: auxiliary file name %s conflicts with a file used by the target database',
  RMAN_05500: 'RMAN-05500: the auxiliary database must be not mounted when issuing a DUPLICATE command',
  RMAN_05501: 'RMAN-05501: aborting duplication of target database',
  RMAN_05520: 'RMAN-05520: database name mismatch, auxiliary instance has %s, command specified %s',
  RMAN_06217: 'RMAN-06217: not connected to auxiliary database with a net service name',
  RMAN_06024: 'RMAN-06024: no backup or copy of the control file found to restore',
  RMAN_06599: 'RMAN-06599: Tablespace %s is not read-only',
  RMAN_06943: 'RMAN-06943: no automatic repair OPTION %s was listed in ADVISE FAILURE',
  RMAN_06953: 'RMAN-06953: no automatic repairs were listed by ADVISE FAILURE',
  RMAN_06954: 'RMAN-06954: REPAIR command must be preceded by ADVISE command in same session',
  RMAN_07211: 'RMAN-07211: failure option not specified',
  RMAN_06920: 'RMAN-06920: database %s is not open read-only',
  RMAN_06174: 'RMAN-06174: not connected to auxiliary database',
  RMAN_06004_BACKUPSET: 'RMAN-06004: backupset %s not found in catalog',
  RMAN_06004_PIECE: 'RMAN-06004: backup piece not found: %s',
  RMAN_06004_DATABASE: 'RMAN-06004: database %s not found in the recovery catalog',
  RMAN_06023_NO_DUPLICATE_BACKUP: 'RMAN-06023: No backup found to duplicate',
  RMAN_06023_RESTORE_SCOPE: 'RMAN-06023: No datafiles match the restore scope',
  RMAN_06023_VALIDATE_SCOPE: 'RMAN-06023: No datafiles match the validate scope',
  RMAN_06023_DATAFILE: 'RMAN-06023: no backup or copy of datafile %s found to restore',
  RMAN_06025: 'RMAN-06025: no backup of archived log for thread %s with sequence %s and starting SCN of %s found to restore',
  RMAN_06026: 'RMAN-06026: no backup or copy of the database is available to satisfy the requested SET UNTIL bound',
  RMAN_06010: 'RMAN-06010: error while looking up datafile: %s',
  RMAN_20201: 'RMAN-20201: datafile not found in the recovery catalog',
  RMAN_20202: 'RMAN-20202: Tablespace not found in the recovery catalog',
  RMAN_20008: 'RMAN-20008: incarnation key must be specified in NOCATALOG mode',
  RMAN_20207: 'RMAN-20207: UNTIL TIME or RECOVERY WINDOW is before RESETLOGS time',
  RMAN_20208: 'RMAN-20208: UNTIL CHANGE is before RESETLOGS change',
  RMAN_20215: 'RMAN-20215: backup set not found',
  RMAN_20260: 'RMAN-20260: backup piece not found in the repository',
  RMAN_06042: 'RMAN-06042: PLUS ARCHIVELOG option is not supported with non-datafile backups',
  RMAN_07553: 'RMAN-07553: warning: RECOVERY WINDOW is more than CONTROL_FILE_RECORD_KEEP_TIME',
  RMAN_06749: 'RMAN-06749: restore point %s does not exist.',
  RMAN_06543: 'RMAN-06543: duplicate or conflicting LIST options: %s and %s',
  RMAN_07546: 'RMAN-07546: no preplugin container set',
  RMAN_06142: 'RMAN-06142: DEVICE TYPE cannot be specified with this command',
  RMAN_05037: 'RMAN-05037: FOR DB_UNIQUE_NAME option cannot be used in nocatalog mode',
  RMAN_20240: 'RMAN-20240: archived log not found in the repository',
  RMAN_06046: 'RMAN-06046: archived log name: %s',
  RMAN_05060: 'RMAN-05060: block specifier must be specified to recover block',
  RMAN_06588: 'RMAN-06588: number of patterns (%s) to DB_FILE_NAME_CONVERT should be even',
  RMAN_06039: 'RMAN-06039: SET NEWNAME command has not been issued for datafile %s',
  RMAN_06796: 'RMAN-06796: Not enough flashback database log data to do FLASHBACK.',
  RMAN_06756: 'RMAN-06756: cannot flashback database to non-guaranteed restore point %s when flashback is off',
  RMAN_20206: 'RMAN-20206: log sequence not found in the repository',
  RMAN_06143: 'RMAN-06143: LIKE may only be specified with COPY',
  RMAN_03032: 'RMAN-03032: this option of set command needs to be used outside of a run block',
  RMAN_06188: 'RMAN-06188: cannot use command when connected to a mounted target database',
  RMAN_06013: 'RMAN-06013: duplicate channel identifier found: %s',
  RMAN_03031: 'RMAN-03031: this option of set command needs to be used inside a run block',
  RMAN_06148: 'RMAN-06148: redundancy count must be greater than zero',
  RMAN_06474: 'RMAN-06474: maintenance channels are not allocated',
  RMAN_03009_BACKUP_CHANNEL: 'RMAN-03009: failure of %s command on %s channel at %s',
  RMAN_03009_ALLOCATE: 'RMAN-03009: failure of allocate command on %s channel at %s',
  RMAN_12001: 'RMAN-12001: could not open channel %s',
  RMAN_10008: 'RMAN-10008: could not create channel context',
  RMAN_10003: 'RMAN-10003: unable to connect to target database',
  RMAN_06209: 'RMAN-06209: List of failed objects',
  RMAN_06214_PIECE: 'RMAN-06214: Backup Piece    %s',
  RMAN_03009_CATALOG: 'RMAN-03009: failure of catalog command on default channel at %s',
  RMAN_03009_CATALOG_OPEN_CHANNEL: 'RMAN-03009: failure of catalog command on ORA_DISK_1 channel at %s',
  RMAN_06135: 'RMAN-06135: error executing host command: Additional information: %s',
  RMAN_06137: 'RMAN-06137: must have recovery catalog for REPORT SCHEMA AT TIME',
  RMAN_06092: 'RMAN-06092: error while looking up backup piece',
  RMAN_20242: 'RMAN-20242: specification does not match any archived log in the repository',
  RMAN_06159: 'RMAN-06159: error while looking up backup set',
  RMAN_06168: 'RMAN-06168: no backup pieces with this tag found: %s',
  RMAN_06160: 'RMAN-06160: no backup pieces found for backup set key: %s',
  RMAN_06478: "RMAN-06478: warning: datafile copy '%s' cannot be found on disk",
  RMAN_06479: "RMAN-06479: warning: control file copy '%s' cannot be found on disk",
  RMAN_06480: "RMAN-06480: warning: archived log '%s' cannot be found on disk",
  RMAN_06481: "RMAN-06481: warning: backup piece '%s' cannot be found on the storage medium",
  RMAN_06207: 'RMAN-06207: warning: %s objects could not be deleted for %s channel(s) due',
  RMAN_06208: 'RMAN-06208:          to mismatched status.  Use CROSSCHECK command to fix status',
  RMAN_06210: 'RMAN-06210: List of Mismatched objects',
  RMAN_06211: 'RMAN-06211: ==========================',
  RMAN_06212: 'RMAN-06212:   Object Type   Filename/Handle',
  RMAN_06213: 'RMAN-06213: --------------- ---------------------------------------------------',
  RMAN_06214: 'RMAN-06214: Archivelog      %s',
  RMAN_06139: 'RMAN-06139: warning: control file is not current for REPORT SCHEMA',
  RMAN_08120: 'RMAN-08120: warning: archived log not deleted, not yet applied by standby',
  RMAN_08137: 'RMAN-08137: warning: archived log not deleted, needed for standby or upstream capture process',
  RMAN_08591: 'RMAN-08591: warning: invalid archived log deletion policy',
  RMAN_08138: 'RMAN-08138: warning: archived log not deleted - must create more backups',
  RMAN_08515: 'RMAN-08515: archived log file name=%s thread=%s sequence=%s',
  RMAN_06019: 'RMAN-06019: could not translate tablespace name "%s"',
  RMAN_06808: 'RMAN-06808: SECTION SIZE cannot be used when piece limit is in effect',
  RMAN_06033: 'RMAN-06033: channel %s not allocated',
  RMAN_06813: 'RMAN-06813: could not translate pluggable database %s',
  RMAN_06026_ABORT: 'RMAN-06026: some targets not found - aborting restore',
  RMAN_06053: 'RMAN-06053: unable to perform media recovery because of missing log',
  RMAN_06555: 'RMAN-06555: datafile 1 must be restored from backup created before %s',
  RMAN_06556: 'RMAN-06556: datafile %s must be restored from backup older than SCN %s',
  RMAN_06054: 'RMAN-06054: media recovery requesting unknown archived log for thread %s with sequence %s and starting SCN of %s',
  RMAN_06094: 'RMAN-06094: datafile %s must be restored',
  RMAN_06149: 'RMAN-06149: cannot BACKUP DATABASE in NOARCHIVELOG mode',
  RMAN_06018: 'RMAN-06018: duplicate operand specified in backup specification: %s',
  RMAN_06580: 'RMAN-06580: the FPERSET option cannot be used with AS COPY',
  RMAN_06171: 'RMAN-06171: not connected to recovery catalog',
  RMAN_06171_TARGET: 'RMAN-06171: not connected to target database',
  RMAN_06172: 'RMAN-06172: no AUTOBACKUP found or specified handle is not a valid copy or piece',
  RMAN_06030: 'RMAN-06030: the DELETE [ALL] INPUT option may not be used with a datafile backup set',
  RMAN_06056: 'RMAN-06056: could not access datafile %s',
  RMAN_06059: 'RMAN-06059: expected archived log not found, loss of archived log compromises recoverability',
  RMAN_06060: 'RMAN-06060: warning: skipping datafile compromises tablespace %s recoverability',
  RMAN_06061: 'RMAN-06061: warning: skipping archived log compromises recoverability',
  RMAN_06169: 'RMAN-06169: could not read file header for datafile %s error reason %s',
  RMAN_06587: 'RMAN-06587: one or more datafile copies were not found',
  RMAN_20232: 'RMAN-20232: tag does not match any datafile copy in the recovery catalog',
  RMAN_20230: 'RMAN-20230: datafile copy not found in the repository',
  RMAN_20220: 'RMAN-20220: control file copy not found in the repository',
  RMAN_06090: 'RMAN-06090: error while looking up control file copy: %s',
  RMAN_06539: 'RMAN-06539: invalid time specified in KEEP UNTIL clause',
  RMAN_06141: 'RMAN-06141: cannot specify ARCHIVELOG LIKE option with RESTORE',
  RMAN_06027: 'RMAN-06027: no archived logs found that match specification',
  RMAN_06763: 'RMAN-06763: specified encryption algorithm not supported',
  RMAN_06806: "RMAN-06806: compression algorithm '%s' of release %s not found",
  RMAN_06492: 'RMAN-06492: control file AUTOBACKUP format "%s" must specify a "%F" format specifier',
  RMAN_06184: 'RMAN-06184: duplicate object in backup specifier: %s',
  RMAN_06183: 'RMAN-06183: datafile or datafile copy %s (file number %s) larger than MAXSETSIZE',
  RMAN_06471: 'RMAN-06471: no configuration found to allocate channels for SBT_TAPE',
  RMAN_06536: 'RMAN-06536: BACKED UP ... TIMES option is supported only for archived logs',
  RMAN_06535: 'RMAN-06535: LIST COPY OF SPFILE is not supported',
  RMAN_06603: 'RMAN-06603: TO DESTINATION option must be specified with RECOVERY AREA, RECOVERY FILES or DB_RECOVERY_FILE_DEST on disk device',
  RMAN_06917: 'RMAN-06917: skipping backup sets; RECOVERY FILES, RECOVERY AREA or DB_RECOVERY_FILE_DEST option cannot validate backup set',
  RMAN_06015: 'RMAN-06015: error while looking up datafile copy name: %s',
  RMAN_06729: 'RMAN-06729: no backup of the SPFILE found to restore',
  RMAN_06403: 'RMAN-06403: could not obtain a fully authorized session',
  RMAN_06098: 'RMAN-06098: the target database must be mounted when issuing a BACKUP command',
  RMAN_12010: 'RMAN-12010: automatic channel allocation initialization failed',
  RMAN_06522: 'RMAN-06522: KEEP FOREVER option is not supported without the recovery catalog',
  RMAN_06563: 'RMAN-06563: control file or SPFILE must be restored using FROM AUTOBACKUP',
  RMAN_06495: 'RMAN-06495: must explicitly specify DBID with SET DBID command',
  RMAN_06496: 'RMAN-06496: must use the TO clause when the database is mounted or open',
  RMAN_06564: 'RMAN-06564: must use the TO clause when the instance is started with SPFILE',
  RMAN_06572: 'RMAN-06572: database is open and datafile %s is not offline',
  RMAN_06403_SQL_UNAVAILABLE: 'RMAN-06403: %s is not available against this target',
  RMAN_06428: 'RMAN-06428: recovery catalog is not installed',
  RMAN_06571: 'RMAN-06571: datafile %s does not have recoverable copy',
  RMAN_07517: 'RMAN-07517: Reason: The file %s is not a %s',
  RMAN_20002: 'RMAN-20002: target database already registered in recovery catalog',
  RMAN_06003: 'RMAN-06003: Oracle error from target database: %s',
  RMAN_20001: 'RMAN-20001: target database not found in recovery catalog',
  RMAN_20005: 'RMAN-20005: target database name is ambiguous',
  RMAN_03014: 'RMAN-03014: implicit resync of recovery catalog failed',
  RMAN_06426: 'RMAN-06426: RECOVERY_CATALOG_OWNER role must be granted to user %s',
  RMAN_07543: 'RMAN-07543: recovery catalog does not have VPD support enabled',
  RMAN_20022: 'RMAN-20022: user not found',
  RMAN_06167: 'RMAN-06167: already connected',
  RMAN_06897: 'RMAN-06897: procedure, function, package, sequence, or type is not supported here',
  RMAN_20003: 'RMAN-20003: target database incarnation not found in recovery catalog',
  RMAN_06189: 'RMAN-06189: current DBID %s does not match target mounted database (%s)',
  RMAN_06740: 'RMAN-06740: database name is not specified',
  RMAN_08005: 'RMAN-08005: new incarnation of database registered in recovery catalog',
  RMAN_03009_COMMAND: 'RMAN-03009: failure of %s command on default channel at %s',
} as const;

export type RmanErrorKey = keyof typeof RMAN_ERRORS;

export const RMAN_LIST_KEYWORDS = 'all, archivelog, backed, backuppiece, backupset, backup, blocking, completed, connected_users, controlfilecopy, copy, datafilecopy, db_unique_name, device, expired, foreign, global, guid, incarnation, like, proxy, preplugin, raftlog, recoverable, restore, script, tag, waiting';

export const RMAN_TOP_LEVEL_KEYWORDS = 'advise, allocate, alter, analyze, associate statistics, audit, backup, begin, @, call, catalog, change, comment, commit, configure, connect, convert, copy, create, create catalog, create global, create or replace global, create or replace script, create script, crosscheck, declare, delete, delete from, describe, describe catalog, disassociate statistics, drop, drop catalog, drop database, duplicate, exit, explain plan, flashback, flashback table, grant, grant catalog, grant register, host, import, insert, list, lock, merge, mount, noaudit, open, print, purge, quit, recover, register, release';

export const RMAN_SCRIPT_BODY_KEYWORDS = 'allocate, alter, analyze, associate statistics, audit, backup, begin, @, call, catalog, change, comment, commit, configure, convert, copy, create, crosscheck, declare, delete, delete from, describe, describe catalog, disassociate statistics, drop, drop database, duplicate, execute, explain plan, flashback, flashback table, grant, host, insert, lock, merge, mount, noaudit, open, purge, recover, release, rename, report, reset, restore, resync, revoke, rollback, savepoint, select, send, set, set constraint, set role, set transaction, show, shutdown, sql, startup, switch, transport, truncate, ';

export const RMAN_ERROR_STACK_HEADER: readonly string[] = [
  RMAN_ERRORS.RMAN_00571,
  RMAN_ERRORS.RMAN_00569,
  RMAN_ERRORS.RMAN_00571,
];

export const RMAN_CURRENT_LOG_ARCHIVED = 'current log archived';

const OBJECT_TALLY = /^(?:Crosschecked|Deleted|Changed|Uncataloged) \d+ .*objects\b/;
const LAST_LISTED_ROW = /^(?: {8}(?:Name|Tag): |RMAN-06214: )/;

export function closesWithABlank(line: string | undefined): boolean {
  return line !== undefined && (OBJECT_TALLY.test(line) || LAST_LISTED_ROW.test(line));
}

export function opensWithABlank(lines: readonly string[]): boolean {
  const printed = lines.filter(line => line !== '');
  return printed[1] === RMAN_CURRENT_LOG_ARCHIVED;
}
export function printsABlankFirst(lines: readonly string[]): boolean {
  return /^List of (?:Backup Sets|Backups|Backup Pieces|Datafile Backups|Database Incarnations)$/.test(lines.find(line => line !== '') ?? '') || sqlAnswerOpensWithABlank(lines);
}

export function sqlAnswerOpensWithABlank(lines: readonly string[]): boolean {
  return /^(?:no rows selected$|DBGSQL:)/.test(lines.find(line => line !== '') ?? '');
}
export const RMAN_REPOSITORY_NOTICE = 'using target database control file instead of recovery catalog';
export const RMAN_CONNECTED_TO_TARGET = 'connected to target database: %s (DBID=%s)';
export const RMAN_CONNECTED_NOT_OPEN = 'connected to target database: %s (DBID=%s, not open)';
export const RMAN_CONNECTED_NOT_MOUNTED = 'connected to target database: %s (not mounted)';
export const RMAN_CONNECTED_NOT_STARTED = 'connected to target database (not started)';
export const RMAN_CATALOG_CONFIRMATION_PROMPT = 'Do you really want to catalog the above files (enter YES or NO)? ';
export const RMAN_DELETE_CONFIRMATION_PROMPT = 'Do you really want to delete the above objects (enter YES or NO)? ';
export const RMAN_REPAIR_PROMPT = 'Do you really want to execute the above repair (enter YES or NO)? ';
export const RMAN_OPEN_PROMPT = 'Do you want to open the database (enter YES or NO)? ';
export const RMAN_CHANGE_FAILURE_PROMPT = 'Do you really want to change the above failures (enter YES or NO)? ';
export const RMAN_UNREGISTER_CONFIRMATION_PROMPT = 'Do you really want to unregister the database (enter YES or NO)? ';
export const RMAN_NO_RESPONSE = 'Error occurred getting response - assuming NO response';
export const RMAN_INVALID_RESPONSE = '"%s" is an invalid response - please re-enter.';

type ConnectedInstanceState = 'SHUTDOWN' | 'NOMOUNT' | 'MOUNT' | 'OPEN' | undefined;

export function connectedToTarget(state: ConnectedInstanceState, dbName: string, dbId: string | number): string {
  switch (state) {
    case 'SHUTDOWN': return RMAN_CONNECTED_NOT_STARTED;
    case 'NOMOUNT': return rmanMessage(RMAN_CONNECTED_NOT_MOUNTED, dbName);
    case 'MOUNT': return rmanMessage(RMAN_CONNECTED_NOT_OPEN, dbName, dbId);
    default: return rmanMessage(RMAN_CONNECTED_TO_TARGET, dbName, dbId);
  }
}

export function connectedToAuxiliary(state: ConnectedInstanceState, dbName: string, dbId: string | number): string {
  return connectedToTarget(state, dbName, dbId).replace('target', 'auxiliary');
}

export function rmanMessage(template: string, ...values: readonly (string | number)[]): string {
  return oracleError(template, ...values);
}

export function rmanBareMessage(template: string, ...values: readonly (string | number)[]): string {
  return rmanMessage(template, ...values).replace(/^RMAN-\d+: /, '');
}

export function rmanErrorCode(message: string): number {
  return Number(/RMAN-(\d+)/.exec(message)?.[1] ?? 0);
}

export function rmanFailure(template: string, ...values: readonly (string | number)[]): RmanError {
  const text = rmanMessage(template, ...values);
  const code = rmanErrorCode(text);
  return { code: `RMAN_${String(code).padStart(5, '0')}`, message: text.replace(/^RMAN-\d+: /, '') } as RmanError;
}

export const CATALOG_INSTALLATION_STEP = 'error creating %s';

export function rmanStack(...lines: readonly string[]): RmanError {
  return { code: 'ERROR_STACK', message: lines.join('\n') };
}

export function rmanStackAfter(preamble: readonly string[], ...lines: readonly string[]): RmanError {
  return { code: 'ERROR_STACK', message: lines.join('\n'), preamble };
}

export const RETENTION_POLICY_APPLIED = 'RMAN retention policy will be applied to the command';

export function retentionPolicyLines(description: string): string[] {
  return [RETENTION_POLICY_APPLIED, `RMAN retention policy is set to ${description.toLowerCase()}`];
}

export function rmanInstanceDown(withChannelFailure: boolean): RmanError {
  return rmanStack(
    ...(withChannelFailure ? [RMAN_ERRORS.RMAN_12010] : []),
    RMAN_ERRORS.RMAN_06403,
    ORACLE_ERRORS.ORA_01034,
    ORACLE_ERRORS.ORA_27101);
}

export function rmanDatabaseNotMounted(): RmanError {
  return rmanStack(ORACLE_ERRORS.ORA_01507);
}

export function rmanCreatedFileExists(path: string): RmanError {
  return rmanStack(oracleError(ORACLE_ERRORS.ORA_19504, path), ORACLE_ERRORS.ORA_27038, osAdditionalInformation(1));
}

export function rmanAutobackupCreateFailed(failure: RmanError): RmanError {
  return rmanStack(...rmanErrorMessage(failure).split('\n').map((line) => (
    line === ORACLE_ERRORS.ORA_27040 ? ORACLE_ERRORS.ORA_27041 : line === osAdditionalInformation(1) ? osAdditionalInformation(9) : line)));
}

export function rmanFileCreateFailed(path: string, errno?: Errno): RmanError {
  return rmanStack(oracleError(ORACLE_ERRORS.ORA_19504, path), ORACLE_ERRORS.ORA_27040, ...(errno === undefined ? [] : osErrorLines(errno, 1)));
}
