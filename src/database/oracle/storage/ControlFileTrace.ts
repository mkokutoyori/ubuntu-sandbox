import type { OracleInstance } from '../OracleInstance';
import type { OracleStorage } from '../OracleStorage';
import { parseSize } from '../views/_fileSize';

export type ControlFileTraceForm = 'NORESETLOGS' | 'RESETLOGS';

const RECORD_LIMITS = ['MAXLOGFILES 16', 'MAXLOGMEMBERS 3', 'MAXDATAFILES 100', 'MAXINSTANCES 8', 'MAXLOGHISTORY 292'];

const PASSWORD_WARNED_RECORDS = new Set(['CHANNEL']);

function quoted(text: string): string {
  return `'${text.replace(/'/g, "''")}'`;
}

function archivalHeader(instance: OracleInstance): string[] {
  const parameter = (name: string): string => instance.getParameter(name) ?? '';
  const destination = /LOCATION\s*=\s*(\S+)/i.exec(parameter('log_archive_dest_1'))?.[1] ?? '';
  return [
    '-- The following are current System-scope REDO Log Archival related',
    '-- parameters and can be included in the database initialization file.',
    '--',
    "-- LOG_ARCHIVE_DEST=''",
    "-- LOG_ARCHIVE_DUPLEX_DEST=''",
    '--',
    `-- LOG_ARCHIVE_FORMAT=${parameter('log_archive_format') || '%t_%s_%r.dbf'}`,
    '--',
    `-- DB_UNIQUE_NAME="${parameter('db_unique_name') || instance.config.sid}"`,
    '--',
    "-- LOG_ARCHIVE_CONFIG='SEND, RECEIVE, NODG_CONFIG'",
    '-- LOG_ARCHIVE_MAX_PROCESSES=4',
    '-- STANDBY_FILE_MANAGEMENT=MANUAL',
    "-- FAL_CLIENT=''",
    "-- FAL_SERVER=''",
    '--',
    ...(destination === '' ? [] : [
      `-- LOG_ARCHIVE_DEST_1='LOCATION=${destination}'`,
      "-- LOG_ARCHIVE_DEST_1='OPTIONAL REOPEN=300 NODELAY'",
      "-- LOG_ARCHIVE_DEST_1='ARCH NOAFFIRM NOVERIFY SYNC'",
      "-- LOG_ARCHIVE_DEST_1='REGISTER'",
      "-- LOG_ARCHIVE_DEST_1='NOALTERNATE'",
      "-- LOG_ARCHIVE_DEST_1='NODEPENDENCY'",
      "-- LOG_ARCHIVE_DEST_1='NOMAX_FAILURE NOQUOTA_SIZE NOQUOTA_USED NODB_UNIQUE_NAME'",
      "-- LOG_ARCHIVE_DEST_1='VALID_FOR=(PRIMARY_ROLE,ONLINE_LOGFILES)'",
      '-- LOG_ARCHIVE_DEST_STATE_1=ENABLE',
    ]),
    '',
  ];
}

const BOTH_FORMS_INTRODUCTION = [
  '--',
  '-- Below are two sets of SQL statements, each of which creates a new',
  '-- control file and uses it to open the database. The first set opens',
  '-- the database with the NORESETLOGS option and should be used only if',
  '-- the current versions of all online logs are available. The second',
  '-- set opens the database with the RESETLOGS option and should be used',
  '-- if online logs are unavailable.',
  '-- The appropriate set of statements can be copied from the trace into',
  '-- a script file, edited as necessary, and executed when there is a',
  '-- need to re-create the control file.',
];

const FORM_INTRODUCTION: Readonly<Record<ControlFileTraceForm, readonly string[]>> = {
  NORESETLOGS: [
    '-- Additional logs may be required for media recovery of offline',
    '-- Use this only if the current versions of all online logs are',
    '-- available.',
  ],
  RESETLOGS: [
    '-- The contents of online logs will be lost and all backups will',
    '-- be invalidated. Use this only if online logs are damaged.',
  ],
};

const RECOVERY_STATEMENTS: Readonly<Record<ControlFileTraceForm, readonly string[]>> = {
  NORESETLOGS: [
    'RECOVER DATABASE', '',
    '-- All logs need archiving and a log switch is needed.', 'ALTER SYSTEM ARCHIVE LOG ALL;', '',
    '-- Database can now be opened normally.', 'ALTER DATABASE OPEN;', '',
  ],
  RESETLOGS: [
    'RECOVER DATABASE USING BACKUP CONTROLFILE', '',
    '-- Database can now be opened zeroing the online logs.', 'ALTER DATABASE OPEN RESETLOGS;', '',
  ],
};

function configurationStatements(instance: OracleInstance): string[] {
  return instance.rmanConfiguration().records.flatMap((record) => [
    `-- Configure RMAN configuration record ${record.conf}`,
    ...(PASSWORD_WARNED_RECORDS.has(record.name) ? ['-- Replace * with correct password.'] : []),
    'VARIABLE RECNO NUMBER;',
    `EXECUTE :RECNO := SYS.DBMS_BACKUP_RESTORE.SETCONFIG(${quoted(record.name)},${quoted(record.value)});`,
  ]);
}

function readOnlyStatements(storage: OracleStorage): string[] {
  const files = storage.listDatafiles().filter((file) => file.readOnly);
  if (files.length === 0) return [];
  return [
    '-- Files in read-only tablespaces are now named.',
    ...files.flatMap((file) => [`ALTER DATABASE RENAME FILE 'MISSING${String(file.fileNo).padStart(5, '0')}'`, `  TO '${file.path}';`, '']),
    '-- Online the files in read-only tablespaces.',
    ...[...new Set(files.map((file) => file.tablespace))].map((name) => `ALTER TABLESPACE "${name}" ONLINE;`),
  ];
}

function tempfileStatements(instance: OracleInstance, storage: OracleStorage): string[] {
  const blockSize = instance.config.dbBlockSize;
  const files = storage.getAllTablespaces().filter((tablespace) => tablespace.type === 'TEMPORARY')
    .flatMap((tablespace) => tablespace.datafiles.map((file) => ({ tablespace: tablespace.name, file })));
  return [
    '-- Commands to add tempfiles to temporary tablespaces.',
    '-- Online tempfiles have complete space information.',
    '-- Other tempfiles may require adjustment.',
    ...files.flatMap(({ tablespace, file }) => [
      `ALTER TABLESPACE ${tablespace} ADD TEMPFILE '${file.path}'`,
      `     SIZE ${parseSize(file.size)}  REUSE AUTOEXTEND ${file.autoextend
        ? `ON NEXT ${file.nextSize === undefined ? blockSize * 80 : parseSize(file.nextSize)}  MAXSIZE ${file.maxSize === undefined || /unlimited/i.test(file.maxSize) ? '32767M' : file.maxSize}`
        : 'OFF'};`,
    ]),
    '-- End of tempfile additions.',
    '--',
  ];
}

function creationStatements(form: ControlFileTraceForm, instance: OracleInstance, storage: OracleStorage): string[] {
  const groups = instance.getRedoLogGroups();
  const files = storage.listDatafiles().filter((file) => !file.readOnly);
  return [
    '-- The following commands will create a new control file and use it',
    '-- to open the database.',
    '-- Data used by Recovery Manager will be lost.',
    ...FORM_INTRODUCTION[form],
    '',
    '-- After mounting the created controlfile, the following SQL',
    '-- statement will place the database in the appropriate',
    '-- protection mode:',
    `--  ALTER DATABASE SET STANDBY DATABASE TO MAXIMIZE ${instance.protectionMode.replace(/^MAXIMUM /, '')}`,
    '',
    'STARTUP NOMOUNT',
    `CREATE CONTROLFILE REUSE DATABASE "${instance.databaseName}" ${form}${instance.forceLogging ? ' FORCE LOGGING' : ''}  ${instance.archiveLogMode ? 'ARCHIVELOG' : 'NOARCHIVELOG'}`,
    ...RECORD_LIMITS.map((limit) => `    ${limit}`),
    'LOGFILE',
    ...groups.map((group, index) => {
      const names = group.members.map((member) => `'${member}'`);
      const members = names.length === 1 ? names[0] : `(\n    ${names.join(',\n    ')}\n  )`;
      return `  GROUP ${group.group} ${members}  SIZE ${Math.round(group.sizeBytes / 1_048_576)}M BLOCKSIZE 512${index < groups.length - 1 ? ',' : ''}`;
    }),
    '-- STANDBY LOGFILE',
    'DATAFILE',
    ...files.map((file, index) => `  '${file.path}'${index < files.length - 1 ? ',' : ''}`),
    `CHARACTER SET ${instance.getParameter('nls_characterset') ?? 'AL32UTF8'}`,
    ';',
    '',
    ...configurationStatements(instance),
    '-- Commands to re-create incarnation table',
    '-- Below log names MUST be changed to existing filenames on',
    '-- disk. Any one log file from each branch can be used to',
    '-- re-create incarnation records.',
    ...instance.getIncarnations().map((incarnation) => `-- ALTER DATABASE REGISTER LOGFILE '${instance.archivedLogPathFor(1, instance.stampAt(incarnation.resetTime.getTime()))}';`),
    '-- Recovery is required if any of the datafiles are restored backups,',
    '-- or if the last shutdown was not normal or immediate.',
    ...RECOVERY_STATEMENTS[form],
    ...readOnlyStatements(storage),
    ...tempfileStatements(instance, storage),
  ];
}

export function renderControlFileTrace(form: ControlFileTraceForm | null, instance: OracleInstance, storage: OracleStorage): string {
  const body = form !== null
    ? ['--', ...creationStatements(form, instance, storage)]
    : [
      ...BOTH_FORMS_INTRODUCTION,
      '--', '--     Set #1. NORESETLOGS case', '--', ...creationStatements('NORESETLOGS', instance, storage),
      '--     Set #2. RESETLOGS case', '--', ...creationStatements('RESETLOGS', instance, storage),
    ];
  return `${[...archivalHeader(instance), ...body].join('\n')}\n`;
}
