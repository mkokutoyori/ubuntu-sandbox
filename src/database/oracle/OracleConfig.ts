/**
 * Oracle Configuration Constants
 *
 * Centralizes all Oracle-specific magic strings, paths, versions, and error
 * codes that were previously scattered across database.ts, OracleCommands.ts,
 * OracleCatalog.ts, and other files.
 */

import { errnoNumber, strerror, type Errno } from '@/network/core/Errno';

// ─── Oracle Installation Paths ─────────────────────────────────────

export const ORACLE_CONFIG = {
  /** Oracle base directory */
  BASE: '/u01/app/oracle',
  /** Oracle home directory */
  HOME: '/u01/app/oracle/product/19c/dbhome_1',
  /** Oracle version string */
  VERSION: '19c',
  /** Default Oracle SID */
  SID: 'ORCL',
  SYS_PASSWORD: 'oracle',
  /** Default listener port */
  PORT: 1521,
  /** Network admin directory (tnsnames.ora, listener.ora, sqlnet.ora) */
  get NETWORK_ADMIN(): string { return `${this.HOME}/network/admin`; },
  /** Binary directory */
  get BIN_DIR(): string { return `${this.HOME}/bin`; },
  /** DBS directory (init files) */
  get DBS_DIR(): string { return `${this.HOME}/dbs`; },
  /** Oracle data directory */
  get ORADATA(): string { return `${this.BASE}/oradata/${this.SID}`; },
  /** ADR home (Automatic Diagnostic Repository) — DB name lowercase, SID as-is. */
  get DIAG_HOME(): string { return diagnosticHome(this.SID); },
  /** Diagnostic trace directory */
  get DIAG_ALERT(): string { return `${this.DIAG_HOME}/alert`; },
  get DIAG_TRACE(): string { return `${this.DIAG_HOME}/trace`; },
  /** Audit directory (audit_file_dest) */
  get AUDIT_DIR(): string { return `${this.BASE}/admin/${this.SID}/adump`; },
  /** Archive log destination */
  get ARCHIVELOG_DIR(): string { return `${this.BASE}/archivelog`; },
  /** Fast recovery area */
  get FRA(): string { return `${this.BASE}/fast_recovery_area`; },
} as const;

export function diagnosticHome(sid: string): string {
  return `${ORACLE_CONFIG.BASE}/diag/rdbms/${sid.toLowerCase()}/${sid}`;
}

export function osErrorLine(errno: Errno): string {
  return `Linux-x86_64 Error: ${errnoNumber(errno)}: ${strerror(errno)}`;
}

export const OS_ERROR_NO_SUCH_FILE = osErrorLine('ENOENT');

export function osAdditionalInformation(code: number): string {
  return `Additional information: ${code}`;
}

export function osErrorLines(errno: Errno, additionalInformation: number): string[] {
  return [osErrorLine(errno), osAdditionalInformation(additionalInformation)];
}

export function missingFileOsLines(additionalInformation: number): string[] {
  return osErrorLines('ENOENT', additionalInformation);
}

export function genericServerParameterFilePath(): string {
  return `${ORACLE_CONFIG.DBS_DIR}/spfile.ora`;
}

export function parameterFilePath(kind: 'spfile' | 'init', sid: string): string {
  return `${ORACLE_CONFIG.DBS_DIR}/${kind}${sid}.ora`;
}

export function missingDatafilePath(fileNo: number): string {
  return `${ORACLE_CONFIG.DBS_DIR}/MISSING${String(fileNo).padStart(5, '0')}`;
}

export function passwordFilePath(sid: string): string {
  return `${ORACLE_CONFIG.DBS_DIR}/orapw${sid}`;
}

export function backgroundProcessCommand(processName: string, sid: string): string {
  return `ora_${processName.toLowerCase()}_${sid}`;
}

export function listenerDiagnosticHome(hostName: string): string {
  return `${ORACLE_CONFIG.BASE}/diag/tnslsnr/${hostName.toLowerCase()}/listener`;
}

export function sessionTraceFileName(sid: string, pid: number): string {
  return `${sid}_ora_${pid}.trc`;
}

export const BACKGROUND_PROCESS_DESCRIPTIONS: Readonly<Record<string, string>> = {
  PMON: 'Process Monitor',
  SMON: 'System Monitor',
  DBW0: 'Database Writer 0',
  LGWR: 'Log Writer',
  CKPT: 'Checkpoint',
  RECO: 'Recovery',
  SVCB: 'services background monitor',
  MMON: 'Manageability Monitor',
  MMNL: 'Manageability Monitor Light',
  ARC0: 'Archiver 0',
  ARC1: 'Archiver 1',
  ARC2: 'Archiver 2',
  ARC3: 'Archiver 3',
  DIA0: 'Diagnostic 0',
  DIAG: 'Diagnostic',
  PSP0: 'Process Spawner',
  VKTM: 'Virtual Keeper of Time',
  GEN0: 'Generic Task Process',
  MMAN: 'Memory Manager',
  CJQ0: 'Job Coordinator',
  QMNC: 'AQ Coordinator',
  RVWR: 'Recovery Writer',
  CTWR: 'Change Tracking Writer',
  LREG: 'Listener Registration',
  W000: 'Space Management Worker',
  W001: 'Space Management Worker',
};

export const ORACLE_OS_USER = 'oracle';
export const ORACLE_OS_UID = 54321;
export const ORACLE_OS_GID = 54321;

// ─── Oracle Error Codes (ORA-XXXXX) ─────────────────────────────────

export const ORACLE_ERRORS = {
  // ── Syntax & Parse Errors ──
  /** Unique constraint violated */
  ORA_00001: 'ORA-00001: unique constraint (%s) violated',
  /** Invalid SQL statement */
  ORA_00900: 'ORA-00900: invalid SQL statement',
  /** Invalid identifier */
  ORA_00964: 'ORA-00964: table name not in FROM list',
  ORA_28404: 'ORA-28404: role cannot be altered',
  ORA_00904_UNNAMED: 'ORA-00904: : invalid identifier',
  ORA_00904: 'ORA-00904: "%s": invalid identifier',
  /** Missing right parenthesis */
  ORA_00906: 'ORA-00906: missing left parenthesis',
  ORA_02258: 'ORA-02258: duplicate or conflicting NULL and/or NOT NULL specifications',
  ORA_08178: 'ORA-08178: illegal SERIALIZABLE clause specified for user INTERNAL',
  ORA_02058: 'ORA-02058: no prepared transaction found with ID %s',
  ORA_02259: 'ORA-02259: duplicate UNIQUE/PRIMARY KEY specifications',
  ORA_02260: 'ORA-02260: table can have only one primary key',
  ORA_32796: 'ORA-32796: cannot update a generated always identity column',
  ORA_00907: 'ORA-00907: missing right parenthesis',
  ORA_00927: 'ORA-00927: missing equal sign',
  ORA_00928: 'ORA-00928: SELECT keyword missing',
  ORA_02000: 'ORA-02000: missing %s keyword',
  ORA_01756: "ORA-01756: quoted string not properly terminated",
  /** Invalid character */
  ORA_00911: 'ORA-00911: invalid character',
  /** Column ambiguously defined */
  ORA_01788: 'ORA-01788: CONNECT BY clause required in this query block',
  ORA_12725: 'ORA-12725: unmatched parentheses in regular expression',
  ORA_12726: 'ORA-12726: unmatched bracket in regular expression',
  ORA_12727: 'ORA-12727: invalid back reference in regular expression',
  ORA_12728: 'ORA-12728: invalid range in regular expression',
  ORA_12729: 'ORA-12729: invalid character class in regular expression',
  ORA_12732: 'ORA-12732: invalid interval value in regular expression',
  ORA_43908: 'ORA-43908: invalid output data type',
  ORA_43910: 'ORA-43910: precision is not supported by Validate_Conversion operator',
  ORA_32489: 'ORA-32489: element in sort specification list of SEARCH clause did not appear in the column alias list of the WITH clause element',
  ORA_32046: 'ORA-32046: sequence column name for SEARCH clause must not be part of the column alias list',
  ORA_32485: 'ORA-32485: element in cycle column list of CYCLE clause must appear in the column alias list of the WITH clause element',
  ORA_30930: 'ORA-30930: NOCYCLE keyword is required with CONNECT_BY_ISCYCLE pseudocolumn',
  ORA_01785: 'ORA-01785: ORDER BY item must be the number of a SELECT-list expression',
  ORA_01790: 'ORA-01790: expression must have same datatype as corresponding expression',
  ORA_25154: 'ORA-25154: column part of USING clause cannot have qualifier',
  ORA_00918: 'ORA-00918: column ambiguously defined',
  /** FROM keyword not found where expected */
  ORA_00923: 'ORA-00923: FROM keyword not found where expected',
  /** Inconsistent datatypes */
  ORA_00932: 'ORA-00932: inconsistent datatypes: expected %s got %s',
  ORA_00932_EXPRESSION: 'ORA-00932: inconsistent datatypes: expected %s got %s',
  /** SQL command not properly ended */
  ORA_00933: 'ORA-00933: SQL command not properly ended',
  /** Missing expression */
  ORA_00936: 'ORA-00936: missing expression',
  /** Not enough values */
  ORA_00913: 'ORA-00913: too many values',
  ORA_00947: 'ORA-00947: not enough values',
  /** Table or view does not exist */
  ORA_01471: 'ORA-01471: cannot create a synonym with same name as object',
  ORA_01436: 'ORA-01436: CONNECT BY loop in user data',
  ORA_01752: 'ORA-01752: cannot delete from view without exactly one key-preserved table',
  ORA_01776: 'ORA-01776: cannot modify more than one base table through a join view',
  ORA_01779: 'ORA-01779: cannot modify a column which maps to a non key-preserved table',
  ORA_01775: 'ORA-01775: looping chain of synonyms',
  ORA_00980: 'ORA-00980: synonym translation is no longer valid',
  ORA_00942: 'ORA-00942: table or view does not exist',
  /** Invalid number of arguments */
  ORA_00903: 'ORA-00903: invalid table name',
  ORA_00917: 'ORA-00917: missing comma',
  ORA_00940: 'ORA-00940: invalid ALTER command',
  ORA_00921: 'ORA-00921: unexpected end of SQL command',
  ORA_00926: 'ORA-00926: Missing VALUES or SET keyword',
  ORA_00971: 'ORA-00971: missing SET keyword',
  ORA_00924: 'ORA-00924: missing BY keyword',
  ORA_00925: 'ORA-00925: missing INTO keyword',
  ORA_00931: 'ORA-00931: missing identifier',
  ORA_00950: 'ORA-00950: invalid DROP option',
  ORA_00909: 'ORA-00909: invalid number of arguments',
  ORA_00026: 'ORA-00026: missing or invalid session ID',
  ORA_00027: 'ORA-00027: cannot kill current session',
  ORA_00028: 'ORA-00028: your session has been killed',
  ORA_00030: 'ORA-00030: User session ID does not exist.',
  ORA_00045: 'ORA-00045: Your session has been terminated with no replay.',
  ORA_01550: 'ORA-01550: cannot drop system tablespace',
  ORA_03214: 'ORA-03214: File Size specified is smaller than minimum required',
  ORA_12991: 'ORA-12991: column is referenced in a multi-column constraint',
  ORA_12992: 'ORA-12992: cannot drop parent key column',
  ORA_24372: 'ORA-24372: invalid object for describe',
  ORA_12988: 'ORA-12988: cannot drop column from table owned by SYS',
  ORA_32773: 'ORA-32773: operation not supported for smallfile tablespace %s',
  ORA_02491: 'ORA-02491: missing required keyword ON or OFF in AUTOEXTEND clause',
  ORA_02142: 'ORA-02142: missing or invalid ALTER TABLESPACE option',
  ORA_32771: 'ORA-32771: cannot add file to bigfile tablespace',
  ORA_01537: "ORA-01537: cannot add file '%s' - file already part of database",
  ORA_01647: "ORA-01647: tablespace '%s' is read-only, cannot allocate space in it",
  ORA_54039: 'ORA-54039: table must have at least one column that is not invisible',
  ORA_32795: 'ORA-32795: cannot insert into a generated always identity column',
  ORA_12910: 'ORA-12910: cannot specify temporary tablespace as default tablespace',
  ORA_01119: "ORA-01119: error in creating database file '%s'",
  ORA_17610: "ORA-17610: file '%s' does not exist and no size specified",
  ORA_42310: 'ORA-42310: Implementation restriction: this operation is only permitted on Editioning views',
  ORA_02495: 'ORA-02495: cannot resize file %s, tablespace %s is read only',
  ORA_01516: 'ORA-01516: nonexistent log file, data file, or temporary file "%s" in the current container',
  ORA_02216: 'ORA-02216: tablespace name expected',
  ORA_02012: 'ORA-02012: missing USING keyword',
  ORA_02017: 'ORA-02017: integer value required',
  ORA_14224: 'ORA-14224: Deferred segment creation is not supported for this schema',
  ORA_14047: 'ORA-14047: ALTER TABLE|INDEX RENAME may not be combined with other operations',
  ORA_00957: 'ORA-00957: duplicate column name',
  ORA_00998: 'ORA-00998: must name this expression with a column alias',
  ORA_01730: 'ORA-01730: invalid number of column names specified',
  ORA_12081: 'ORA-12081: update operation not allowed on table "%s"."%s"',
  ORA_54013: 'ORA-54013: INSERT operation disallowed on virtual columns',
  ORA_54017: 'ORA-54017: UPDATE operation disallowed on virtual columns',
  ORA_02183: 'ORA-02183: valid options: ISOLATION_LEVEL { SERIALIZABLE | READ COMMITTED }',
  ORA_02248: 'ORA-02248: invalid option for ALTER SESSION',
  ORA_02065: 'ORA-02065: illegal option for ALTER SYSTEM',
  ORA_02231: 'ORA-02231: missing or invalid option to ALTER DATABASE',
  ORA_02095: 'ORA-02095: specified initialization parameter cannot be modified',
  ORA_02097: 'ORA-02097: parameter cannot be modified because specified value is invalid',
  ORA_00372: 'ORA-00372: file %s cannot be modified at this time',
  ORA_00376: 'ORA-00376: file %s cannot be read at this time',
  ORA_00380: 'ORA-00380: cannot specify db_%sk_cache_size since %sK is the standard block size',
  ORA_00384: 'ORA-00384: Insufficient memory to grow cache',
  ORA_00821: 'ORA-00821: Specified value of sga_target %s is too small, needs to be at least %s',
  ORA_00823: 'ORA-00823: Specified value of sga_target greater than sga_max_size',
  ORA_00827: 'ORA-00827: could not shrink sga_target to specified value',
  ORA_01078: 'ORA-01078: failure in processing system parameters',
  ORA_04033: 'ORA-04033: Insufficient memory to grow pool',
  ORA_02096: 'ORA-02096: specified initialization parameter is not modifiable with this option',
  ORA_00096: 'ORA-00096: invalid value %s for parameter %s, must be from among %s',
  ORA_02210: 'ORA-02210: no options specified for ALTER TABLE',
  ORA_02263: 'ORA-02263: need to specify the datatype for this column',
  ORA_03048: "ORA-03048: SQL reserved word '%s' is not syntactically valid following '%s'",
  ORA_03049: "ORA-03049: SQL keyword '%s' is not syntactically valid following '%s'",
  ORA_00938: 'ORA-00938: not enough arguments for function',
  ORA_00939: 'ORA-00939: too many arguments for function',
  /** Not a single-group group function */
  ORA_00937: 'ORA-00937: not a single-group group function',
  /** Not a GROUP BY expression */
  ORA_00978: 'ORA-00978: nested group function without GROUP BY',
  ORA_30929: 'ORA-30929: ORDER SIBLINGS BY clause not allowed here',
  ORA_01428: "ORA-01428: argument '%s' is out of range",
  ORA_06575: 'ORA-06575: Package or function %s is in an invalid state',
  ORA_01468: 'ORA-01468: a predicate may reference only one outer-joined table',
  ORA_32039: 'ORA-32039: recursive WITH clause must have column alias list',
  ORA_01416: 'ORA-01416: two tables cannot be outer-joined to each other',
  ORA_25156: 'ORA-25156: old style outer join (+) cannot be used with ANSI joins',
  ORA_00976: 'ORA-00976: Specified pseudocolumn or operator not allowed here.',
  ORA_00934: 'ORA-00934: group function is not allowed here',
  ORA_30484: 'ORA-30484: missing window specification for this function',
  ORA_30485: 'ORA-30485: missing ORDER BY expression in the window specification',
  ORA_30486: 'ORA-30486: invalid window aggregation group in the window specification',
  ORA_00979: 'ORA-00979: not a GROUP BY expression',

  // ── Authentication & Session Errors ──
  /** Not logged on */
  ORA_01012: 'ORA-01012: not logged on',
  ORA_01005: 'ORA-01005: null password given; logon denied',
  /** Invalid username/password */
  ORA_01017: 'ORA-01017: invalid username/password; logon denied',
  /** Insufficient privileges */
  ORA_01031: 'ORA-01031: insufficient privileges',
  ORA_01033: 'ORA-01033: ORACLE initialization or shutdown in progress',
  /** Instance not available */
  ORA_01034: 'ORA-01034: ORACLE not available',
  /** ORACLE only available to users with RESTRICTED SESSION privilege */
  ORA_01035: 'ORA-01035: ORACLE only available to users with RESTRICTED SESSION privilege',
  ORA_01039: 'ORA-01039: insufficient privileges on underlying objects of the view',
  /** Cannot start already-running instance */
  ORA_01081: 'ORA-01081: cannot start already-running ORACLE - shut it down first',
  /** Database must be mounted */
  ORA_01126: 'ORA-01126: database must be mounted and not open for this operation',
  ORA_01152: 'ORA-01152: file %s was not restored from a sufficiently old backup ',
  ORA_01190: 'ORA-01190: control file or data file %s is from before the last RESETLOGS',
  ORA_01194: 'ORA-01194: file %s needs more recovery to be consistent',
  ORA_01277: "ORA-01277: file '%s' already exists",
  ORA_01278: "ORA-01278: error creating file '%s'",
  ORA_01580: 'ORA-01580: error creating control backup file %s',
  ORA_01588: 'ORA-01588: must use RESETLOGS option for database open',
  ORA_01589: 'ORA-01589: must use RESETLOGS or NORESETLOGS option for database open',
  ORA_01507: 'ORA-01507: database not mounted',
  ORA_01109: 'ORA-01109: database not open',
  ORA_01219: 'ORA-01219: database or pluggable database not open: queries allowed on fixed tables or views only',

  // ── Data Errors ──
  /** Cannot insert NULL */
  ORA_01400: 'ORA-01400: cannot insert NULL into ("%s"."%s"."%s")',
  /** NO_DATA_FOUND */
  ORA_01403: 'ORA-01403: no data found',
  /** Cannot update to NULL */
  ORA_01407: 'ORA-01407: cannot update ("%s"."%s"."%s") to NULL',
  /** TOO_MANY_ROWS */
  ORA_01422: 'ORA-01422: exact fetch returns more than requested number of rows',
  ORA_01424: 'ORA-01424: missing or illegal character following the escape character',
  ORA_01425: 'ORA-01425: escape character must be character string of length 1',
  ORA_01426: 'ORA-01426: numeric overflow',
  ORA_03087: 'ORA-03087: unable to convert BINARY_FLOAT or BINARY_DOUBLE NaN (Not a Number) value to NUMBER',
  /** Value larger than specified precision */
  ORA_01438: 'ORA-01438: value larger than specified precision allowed for this column',
  /** Divisor is equal to zero */
  ORA_01476: 'ORA-01476: divisor is equal to zero',
  ORA_01410: 'ORA-01410: invalid ROWID',
  ORA_30482: 'ORA-30482: DISTINCT option not allowed for this function',
  ORA_25137: 'ORA-25137: Data value out of range',
  ORA_01801: 'ORA-01801: date format is too long for internal buffer',
  ORA_12702: 'ORA-12702: invalid NLS parameter string used in SQL function',
  ORA_12705: 'ORA-12705: Cannot access NLS data files or invalid environment specified',
  ORA_00922: 'ORA-00922: missing or invalid option',
  ORA_08180: 'ORA-08180: no snapshot found based on specified time',
  ORA_08189: 'ORA-08189: cannot flashback the table because row movement is not enabled',
  ORA_08181: 'ORA-08181: specified number is not a valid system change number',
  ORA_08186: 'ORA-08186: invalid timestamp specified',
  /** Snapshot too old */
  ORA_01555: 'ORA-01555: snapshot too old: rollback segment number %s with name "%s" too small',
  /** Unable to extend temp segment */
  ORA_01652: 'ORA-01652: unable to extend temp segment by %s in tablespace %s',
  /** Unable to extend table/segment — tablespace full and not (further) autoextensible */
  ORA_01536: "ORA-01536: space quota exceeded for tablespace '%s'",
  ORA_01950: "ORA-01950: no privileges on tablespace '%s'",
  ORA_01931: 'ORA-01931: cannot grant %s to a role',
  ORA_30041: 'ORA-30041: Cannot grant quota on the tablespace',
  ORA_01653: 'ORA-01653: unable to extend table %s.%s by %s in tablespace %s',
  /** Invalid number */
  ORA_01489: 'ORA-01489: result of string concatenation is too long',
  ORA_01722: 'ORA-01722: invalid number',
  /** Not a valid month */
  ORA_01843: 'ORA-01843: not a valid month',
  /** Date format picture ends before input string */
  ORA_01830: 'ORA-01830: date format picture ends before converting entire input string',
  ORA_01821: 'ORA-01821: date format not recognized',
  ORA_01822: 'ORA-01822: era format code is not valid with this calendar',
  ORA_01810: 'ORA-01810: format code appears twice',
  ORA_01817: 'ORA-01817: day of week may only be specified once',
  ORA_01818: "ORA-01818: 'HH24' precludes use of meridian indicator",
  ORA_01820: 'ORA-01820: format code cannot appear in date input format',
  ORA_01831: 'ORA-01831: year conflicts with Julian date',
  ORA_01833: 'ORA-01833: month conflicts with Julian date',
  ORA_01834: 'ORA-01834: day of month conflicts with Julian date',
  ORA_01835: 'ORA-01835: day of week conflicts with Julian date',
  ORA_01836: 'ORA-01836: hour conflicts with seconds in day',
  ORA_01837: 'ORA-01837: minutes of hour conflicts with seconds in day',
  ORA_01838: 'ORA-01838: seconds of minute conflicts with seconds in day',
  ORA_01839: 'ORA-01839: date not valid for month specified',
  ORA_01840: 'ORA-01840: input value not long enough for date format',
  ORA_01841: 'ORA-01841: (full) year must be between -4713 and +9999, and not be 0',
  ORA_30076: 'ORA-30076: invalid extract field for extract source',
  ORA_00975: 'ORA-00975: date + date not allowed',
  ORA_01846: 'ORA-01846: not a valid day of the week',
  ORA_01847: 'ORA-01847: day of month must be between 1 and last day of month',
  ORA_01849: 'ORA-01849: hour must be between 1 and 12',
  ORA_01850: 'ORA-01850: hour must be between 0 and 23',
  ORA_01851: 'ORA-01851: minutes must be between 0 and 59',
  ORA_01852: 'ORA-01852: seconds must be between 0 and 59',
  ORA_01855: 'ORA-01855: AM/A.M. or PM/P.M. required',
  ORA_01856: 'ORA-01856: BC/B.C. or AD/A.D. required',
  ORA_01858: 'ORA-01858: a non-numeric character was found where a numeric was expected',
  ORA_01861: 'ORA-01861: literal does not match format string',
  ORA_01862: 'ORA-01862: the numeric value does not match the length of the format item',
  ORA_01882: 'ORA-01882: timezone region not found',

  // ── Constraint Errors ──
  /** Integrity constraint violated - parent key not found */
  ORA_02291: 'ORA-02291: integrity constraint (%s) violated - parent key not found',
  /** Integrity constraint violated - child record found */
  ORA_02292: 'ORA-02292: integrity constraint (%s) violated - child record found',
  /** Name already used by an existing constraint */
  ORA_02256: 'ORA-02256: number of referencing columns must match referenced columns',
  ORA_02267: 'ORA-02267: column type incompatible with referenced column type',
  ORA_01439: 'ORA-01439: column to be modified must be empty to change datatype',
  ORA_01440: 'ORA-01440: column to be modified must be empty to decrease precision or scale',
  ORA_01441: 'ORA-01441: cannot decrease column length because some value is too big',
  ORA_01735: 'ORA-01735: invalid ALTER TABLE option',
  ORA_01466: 'ORA-01466: unable to read data - table definition has changed',
  ORA_30645: 'ORA-30645: reject limit out of range',
  ORA_20000_TABLE_MISSING: 'ORA-20000: TABLE "%s"."%s" does not exist or insufficient privileges',
  ORA_20000_ANALYZE: 'ORA-20000: Unable to analyze TABLE "%s"."%s", insufficient privileges or does not exist',
  ORA_20001: 'ORA-20001: Invalid or inconsistent input values',
  ORA_20005: 'ORA-20005: object statistics are locked (stattype = %s)',
  ORA_01867: 'ORA-01867: the interval is invalid',
  ORA_20069: 'ORA-20069: Unsupported column type(s) found: %s',
  ORA_30556: 'ORA-30556: either functional or bitmap join index is defined on the column to be modified',
  ORA_01463: 'ORA-01463: cannot modify column datatype with current constraint(s)',
  ORA_01456: 'ORA-01456: may not perform insert/delete/update operation inside a READ ONLY transaction',
  ORA_02003: 'ORA-02003: invalid USERENV parameter',
  ORA_02030: 'ORA-02030: can only select from fixed tables/views',
  ORA_02251: 'ORA-02251: subquery not allowed here',
  ORA_02268: 'ORA-02268: referenced table does not have a primary key',
  ORA_02261: 'ORA-02261: such unique or primary key already exists in the table',
  ORA_02270: 'ORA-02270: no matching unique or primary key for this column-list',
  ORA_02275: 'ORA-02275: such a referential constraint already exists in the table',
  ORA_02264: 'ORA-02264: name already used by an existing constraint',
  ORA_02297: 'ORA-02297: cannot disable constraint (%s.%s) - dependencies exist',
  ORA_04080: "ORA-04080: trigger '%s' does not exist",
  ORA_04088: "ORA-04088: error during execution of trigger '%s'",
  ORA_04098: "ORA-04098: trigger '%s' is invalid and failed re-validation",
  ORA_25020: 'ORA-25020: renaming system triggers is not allowed',
  ORA_04089: 'ORA-04089: cannot create triggers on objects owned by SYS',
  ORA_02293: 'ORA-02293: cannot validate (%s) - check constraint violated',
  ORA_02296: 'ORA-02296: cannot enable (%s) - null values found',
  ORA_02298: 'ORA-02298: cannot validate (%s) - parent keys not found',
  ORA_02299: 'ORA-02299: cannot validate (%s) - duplicate keys found',
  ORA_02437: 'ORA-02437: cannot validate (%s) - primary key violated',
  ORA_01449: 'ORA-01449: column contains NULL values; cannot alter to NOT NULL',
  ORA_02432: 'ORA-02432: cannot enable primary key - primary key not defined for table',
  ORA_02433: 'ORA-02433: cannot disable primary key - primary key not defined for table',
  ORA_02434: 'ORA-02434: cannot enable unique(%s) - unique key not defined for table',
  ORA_02435: 'ORA-02435: cannot disable unique(%s) - unique key not defined for table',
  ORA_01758: 'ORA-01758: table must be empty to add mandatory (NOT NULL) column',
  ORA_02430: 'ORA-02430: cannot enable constraint (%s) - no such constraint',
  ORA_25129: 'ORA-25129: cannot modify constraint (%s) - no such constraint',
  ORA_02431: 'ORA-02431: cannot disable constraint (%s) - no such constraint',
  ORA_02438: 'ORA-02438: Column check constraint cannot reference other columns',
  /** Cannot drop parent key — child records exist */
  ORA_02449: 'ORA-02449: unique/primary keys in table referenced by foreign keys',

  // ── Object Errors ──
  /** Table already exists */
  ORA_00955: 'ORA-00955: name is already used by an existing object',
  ORA_12083: 'ORA-12083: must use DROP MATERIALIZED VIEW to drop "%s"."%s"',
  ORA_30374: 'ORA-30374: materialized view is already fresh',
  ORA_32318: 'ORA-32318: cannot rename a materialized view',
  ORA_12003: 'ORA-12003: materialized view or zonemap "%s"."%s" does not exist',
  ORA_12006: 'ORA-12006: materialized view or zonemap "%s"."%s" already exists',
  /** Object does not exist */
  ORA_04043: 'ORA-04043: object %s does not exist',
  ORA_28265: "ORA-28265: Namespace beginning with 'SYS_' is not allowed.",
  ORA_00905: 'ORA-00905: missing keyword',
  ORA_00956: 'ORA-00956: missing or invalid auditing option',
  ORA_25705: 'ORA-25705: Schema "%s" does not exist.',
  ORA_25709: 'ORA-25709: schema privileges not granted to "%s"',
  ORA_00990: 'ORA-00990: missing or invalid privilege',
  ORA_44301: 'ORA-44301: NULL service name is not permitted',
  ORA_44302: 'ORA-44302: NULL network name is not permitted',
  ORA_44303: 'ORA-44303: service name exists',
  ORA_44304: 'ORA-44304: service %s does not exist',
  ORA_44305: 'ORA-44305: service %s is running',
  ORA_44306: 'ORA-44306: service name exceeds maximum length of %s',
  ORA_44311: 'ORA-44311: service %s not running',
  ORA_44314: 'ORA-44314: network name already exists',
  ORA_44315: 'ORA-44315: all service attributes null',
  ORA_44316: 'ORA-44316: invalid argument',
  ORA_44793: 'ORA-44793: cannot stop internal services',
  ORA_47930: 'ORA-47930: Privilege capture %s already exists.',
  ORA_47931: 'ORA-47931: Privilege capture %s does not exist.',
  ORA_47932: 'ORA-47932: Privilege capture %s is still enabled.',
  ORA_47933: 'ORA-47933: Privilege capture %s is already enabled.',
  ORA_47936: 'ORA-47936: Privilege capture %s is already disabled.',
  ORA_47937: 'ORA-47937: Input roles does not match the given privilege capture type.',
  ORA_47951: 'ORA-47951: invalid input value or length for parameter %s',
  ORA_28201: 'ORA-28201: An invalid command was used to enable secure application role "%s".',
  ORA_01924: "ORA-01924: role '%s' not granted or does not exist",
  ORA_04042: 'ORA-04042: procedure, function, package, or package body does not exist',
  ORA_01927: 'ORA-01927: cannot REVOKE privileges you did not grant',
  ORA_24244: 'ORA-24244: invalid host or port for access control list (ACL) assignment',
  ORA_24245: 'ORA-24245: invalid network privilege',
  ORA_46114: 'ORA-46114: A valid RAS ACL name %s not found.',
  ORA_46212: 'ORA-46212: RAS entity with this name already exists.',
  ORA_46215: 'ORA-46215: The Real Application Security (RAS or XS) object by the name "%s"."%s" does not exist.',
  ORA_46238: "ORA-46238: Database user or role '%s' does not exist",
  ORA_28060: 'ORA-28060: A data redaction policy already exists on this column.',
  ORA_28068: 'ORA-28068: The object "%s" does not have a data redaction policy.',
  ORA_28069: 'ORA-28069: A data redaction policy already exists on this object.',
  ORA_28070: 'ORA-28070: The column "%s" does not have a data redaction policy.',
  ORA_28101: 'ORA-28101: A VPD or FGA policy already exists for the specified object.',
  ORA_28102: 'ORA-28102: The OLS, VPD or FGA operation failed because the security policy does not exist.',
  ORA_28104: 'ORA-28104: input value for %s is not valid',
  ORA_28138: 'ORA-28138: Error in Policy Predicate',
  ORA_46250: "ORA-46250: invalid value for argument '%s' during %s execution",
  ORA_46251: "ORA-46251: value for argument '%s' out of range",
  ORA_46252: 'ORA-46252: Cannot complete the operation, overlapping job already exists',
  ORA_46253: 'ORA-46253: Cannot complete the operation, overlapping property already exists',
  ORA_46254: "ORA-46254: '%s' already exists",
  ORA_46255: 'ORA-46255: Incorrect job name specified',
  ORA_46257: "ORA-46257: Property '%s' cannot be cleared",
  ORA_46258: 'ORA-46258: Cleanup not initialized for the audit trail',
  ORA_46263: 'ORA-46263: The audit trail is already initialized for cleanup',
  ORA_46265: 'ORA-46265: Subset of audit trail is already initialized',
  ORA_46350: 'ORA-46350: The unified audit policy %s is already applied with the BY clause.',
  ORA_46351: 'ORA-46351: Unified Audit policy %s already applied with the EXCEPT clause.',
  ORA_46352: 'ORA-46352: NOAUDIT statement with the EXCEPT clause is not allowed.',
  ORA_46353: 'ORA-46353: The unified audit policy name is either missing or invalid.',
  ORA_46354: 'ORA-46354: The audit context or attribute name is either missing or invalid.',
  ORA_46355: 'ORA-46355: The system privilege audit option mentioned is invalid.',
  ORA_46356: 'ORA-46356: missing or invalid action audit option',
  ORA_46357: 'ORA-46357: Audit policy %s not found.',
  ORA_46358: 'ORA-46358: Audit policy %s already exists.',
  ORA_46359: 'ORA-46359: invalid auditing option for %s type.',
  ORA_46360: 'ORA-46360: The same auditing option cannot be both added and dropped while altering the unified audit policy.',
  ORA_46361: 'ORA-46361: The unified audit policy cannot be dropped because it is currently enabled.',
  ORA_46368: 'ORA-46368: The unified audit policy does not have a simple rule condition.',
  ORA_46369: 'ORA-46369: An error occurred while evaluating unified audit policy condition.',
  /** Sequence does not exist */
  ORA_04002: 'ORA-04002: INCREMENT must be a non-zero integer',
  ORA_04004: 'ORA-04004: MINVALUE must be less than MAXVALUE',
  ORA_04005: 'ORA-04005: INCREMENT must be less than MAXVALUE minus MINVALUE',
  ORA_04006: 'ORA-04006: START WITH cannot be less than MINVALUE',
  ORA_40441: 'ORA-40441: JSON syntax error',
  ORA_40458: 'ORA-40458: JSON_EXISTS used outside predicate',
  ORA_40456: 'ORA-40456: JSON_VALUE evaluated to non-scalar value',
  ORA_40462: 'ORA-40462: JSON_VALUE evaluated to no value',
  ORA_04007: 'ORA-04007: MINVALUE cannot be made to exceed the current value',
  ORA_04008: 'ORA-04008: START WITH cannot be more than MAXVALUE',
  ORA_04009: 'ORA-04009: MAXVALUE cannot be made to be less than the current value',
  ORA_02282: 'ORA-02282: duplicate or conflicting ORDER/NOORDER specifications',
  ORA_04063: 'ORA-04063: %s "%s" has errors',
  ORA_06508: 'ORA-06508: PL/SQL: could not find program unit being called: "%s"',
  ORA_30669: 'ORA-30669: table can have only one identity column',
  ORA_54012: 'ORA-54012: virtual column is referenced in a column expression',
  ORA_14705: 'ORA-14705: unique or primary keys referenced by enabled foreign keys in table "%s"."%s"',
  ORA_54031: 'ORA-54031: column to be dropped or modified is used in a virtual column expression',
  ORA_04013: 'ORA-04013: number to CACHE must be less than one cycle',
  ORA_04015: 'ORA-04015: ascending sequences that CYCLE must specify MAXVALUE',
  ORA_01737: 'ORA-01737: valid modes: [ROW] SHARE, [[SHARE] ROW] EXCLUSIVE, SHARE UPDATE',
  ORA_01738: 'ORA-01738: missing IN keyword',
  ORA_02448: 'ORA-02448: constraint does not exist',
  ORA_04010: 'ORA-04010: the number of values to CACHE must be greater than 1',
  ORA_02283: 'ORA-02283: cannot alter starting sequence number',
  ORA_02287: 'ORA-02287: sequence number not allowed here',
  ORA_08002: 'ORA-08002: sequence %s.CURRVAL is not yet defined in this session',
  ORA_08004: 'ORA-08004: sequence %s.NEXTVAL exceeds MAXVALUE and cannot be instantiated',
  ORA_08004_BELOW_MINVALUE: 'ORA-08004: sequence %s.NEXTVAL goes below MINVALUE and cannot be instantiated',
  ORA_02273: 'ORA-02273: this unique/primary key is referenced by some foreign keys',
  ORA_02441: 'ORA-02441: Cannot drop nonexistent primary key',
  ORA_02442: 'ORA-02442: Cannot drop nonexistent unique key',
  ORA_02443: 'ORA-02443: Cannot drop constraint  - nonexistent constraint',
  ORA_23292: 'ORA-23292: The constraint does not exist',
  ORA_01408: 'ORA-01408: such column list already indexed',
  ORA_14147: 'ORA-14147: There is an existing VISIBLE index defined on the same set of\ncolumns.',
  ORA_25194: 'ORA-25194: invalid COMPRESS prefix length value',
  ORA_02243: 'ORA-02243: invalid ALTER INDEX or ALTER MATERIALIZED VIEW option',
  ORA_42399: 'ORA-42399: cannot perform a DML operation on a read-only view',
  ORA_01732: 'ORA-01732: data manipulation operation not legal on this view',
  ORA_01733: 'ORA-01733: virtual column not allowed here',
  ORA_02203: 'ORA-02203: INITIAL storage options not allowed',
  ORA_65011: 'ORA-65011: Pluggable database %s does not exist.',
  ORA_10636: 'ORA-10636: ROW MOVEMENT is not enabled',
  ORA_01402: 'ORA-01402: view WITH CHECK OPTION where-clause violation',
  ORA_25022: 'ORA-25022: cannot reference a trigger of a different type',
  ORA_02382: 'ORA-02382: profile %s has users assigned, cannot drop without CASCADE',
  ORA_02303: 'ORA-02303: cannot drop or replace a type with type or table dependents',
  ORA_02289: 'ORA-02289: sequence does not exist',
  ORA_04082: "ORA-04082: NEW or OLD references not allowed in table level triggers",
  ORA_04084: 'ORA-04084: cannot change NEW values for this trigger type',
  ORA_04081: "ORA-04081: trigger '%s' already exists",
  ORA_04077: 'ORA-04077: WHEN clause cannot be used with table level triggers',
  ORA_04076: 'ORA-04076: invalid NEW or OLD specification',
  ORA_04085: 'ORA-04085: cannot change the value of an OLD reference variable',
  ORA_25002: 'ORA-25002: cannot create INSTEAD OF triggers on tables',
  ORA_25001: 'ORA-25001: cannot create this trigger type on this type of view',
  ORA_01027: 'ORA-01027: bind variables not allowed for data definition operations',
  ORA_01495: 'ORA-01495: specified chain row table not found',
  ORA_02201: 'ORA-02201: sequence not allowed here',
  ORA_29807: 'ORA-29807: specified operator does not exist',
  ORA_29833: 'ORA-29833: indextype does not exist',
  ORA_40284: 'ORA-40284: model does not exist',
  ORA_30562: 'ORA-30562: SAMPLE percentage must be in the range [0.000001,100)',
  ORA_30926: 'ORA-30926: unable to get a stable set of rows in the source tables',
  ORA_08006: 'ORA-08006: specified row no longer exists',
  ORA_38104: 'ORA-38104: Columns referenced in the ON Clause cannot be updated: %s',
  /** Column already exists in table */
  ORA_01754: 'ORA-01754: a table may contain only one column of type LONG',
  ORA_01430: 'ORA-01430: column being added already exists in table',
  ORA_00904_EMPTY: 'ORA-00904: : invalid identifier',
  ORA_14691: 'ORA-14691: Extended character types are not allowed in this table.',
  ORA_00902: 'ORA-00902: invalid datatype',
  ORA_00910: 'ORA-00910: specified length too long for its datatype',
  ORA_01723: 'ORA-01723: zero-length columns are not allowed',
  ORA_01724: 'ORA-01724: floating point precision is out of range (1 to 126)',
  ORA_01727: 'ORA-01727: numeric precision specifier is out of range (1 to 38)',
  ORA_01728: 'ORA-01728: numeric scale specifier is out of range (-84 to 127)',
  ORA_01442: 'ORA-01442: column to be modified to NOT NULL is already NOT NULL',
  ORA_01451: 'ORA-01451: column to be modified to NULL cannot be modified to NULL',
  /** Cannot drop column — table has only one column */
  ORA_12983: 'ORA-12983: cannot drop all columns in a table',

  // ── SGA & Resource Errors ──
  /** Unable to allocate shared memory */
  ORA_04031: 'ORA-04031: unable to allocate %s bytes of shared memory ("%s","%s","%s")',

  // ── PL/SQL Errors ──
  /** PL/SQL numeric or value error */
  ORA_44004: 'ORA-44004: invalid qualified SQL name',
  ORA_44001: 'ORA-44001: invalid schema',
  ORA_44002: 'ORA-44002: invalid object name',
  ORA_44003: 'ORA-44003: invalid SQL name',
  ORA_38307: 'ORA-38307: object not in RECYCLE BIN',
  ORA_02315: 'ORA-02315: incorrect number of arguments for default constructor',
  ORA_22909: 'ORA-22909: exceeded maximum VARRAY limit',
  ORA_30500: 'ORA-30500: database open triggers and server error triggers cannot have BEFORE type',
  ORA_30501: 'ORA-30501: instance shutdown triggers cannot have AFTER type',
  ORA_30508: 'ORA-30508: client logon triggers cannot have BEFORE type',
  ORA_30509: 'ORA-30509: client logoff triggers cannot have AFTER type',
  ORA_31600: 'ORA-31600: invalid input value %s for parameter %s in function %s',
  ORA_31603: 'ORA-31603: object "%s" of type %s not found in schema "%s"',
  ORA_01994: 'ORA-01994: Password file missing or disabled',
  ORA_01452: 'ORA-01452: cannot CREATE UNIQUE INDEX; duplicate keys found',
  ORA_02373: 'ORA-02373: Error parsing insert statement for table %s.',
  ORA_14063: 'ORA-14063: Unusable index exists on unique/primary constraint key',
  ORA_26026: 'ORA-26026: unique index %s.%s initially in unusable state',
  ORA_26041: 'ORA-26041: DATETIME/INTERVAL datatype conversion error',
  ORA_39828: 'ORA-39828: Constraint %s was disabled because of index %s.%s error.',
  ORA_06564: 'ORA-06564: object %s does not exist',
  ORA_29280: 'ORA-29280: invalid directory object',
  ORA_29289: 'ORA-29289: directory access denied',
  ORA_29283: 'ORA-29283: invalid file operation: nonexistent file or path [29434]',
  ORA_29283_BARE: 'ORA-29283: invalid file operation',
  ORA_29283_TOO_MANY_OPEN: 'ORA-29283: invalid file operation: too many files open [29430]',
  ORA_29283_ACCESS: 'ORA-29283: invalid file operation: invalid file access [29432]',
  ORA_29283_LINK: 'ORA-29283: invalid file operation: link file object is disallowed [29436]',
  ORA_29281: 'ORA-29281: invalid mode',
  ORA_29282: 'ORA-29282: invalid file ID',
  ORA_29284: 'ORA-29284: file read error',
  ORA_29285: 'ORA-29285: file write error',
  ORA_29286: 'ORA-29286: internal error',
  ORA_29287: 'ORA-29287: invalid maximum line size',
  ORA_29288: 'ORA-29288: invalid file name',
  ORA_29290: 'ORA-29290: invalid offset specified for seek',
  ORA_29291: 'ORA-29291: file remove operation failed',
  ORA_29292: 'ORA-29292: file rename operation failed',
  ORA_29298: 'ORA-29298: Character set mismatch',
  ORA_29283_CANNOT_OPEN: 'ORA-29283: invalid file operation: cannot open file [29435]',
  ORA_31619: 'ORA-31619: invalid dump file "%s"',
  ORA_31625: 'ORA-31625: Schema %s is needed to import this object, but is unaccessible',
  ORA_31626: 'ORA-31626: job does not exist',
  ORA_31633: 'ORA-31633: unable to create master table "%s"',
  ORA_31631: 'ORA-31631: privileges are required',
  ORA_31693: 'ORA-31693: Table data object %s failed to load/unload and is being skipped due to error:',
  ORA_39034: 'ORA-39034: Table %s does not exist.',
  ORA_27072: 'ORA-27072: File I/O error',
  ORA_39071: 'ORA-39071: Value for %s is badly formed.',
  ORA_31640: 'ORA-31640: unable to open dump file "%s" for read',
  ORA_31641: 'ORA-31641: unable to create dump file "%s"',
  ORA_31655: 'ORA-31655: no data or metadata objects selected for job',
  ORA_31684: 'ORA-31684: Object type %s already exists',
  ORA_39000: 'ORA-39000: bad dump file specification',
  ORA_39001: 'ORA-39001: invalid argument value',
  ORA_39002: 'ORA-39002: invalid operation',
  ORA_39038: 'ORA-39038: Object path "%s" is not supported for %s jobs.',
  ORA_39070: 'ORA-39070: Unable to open the log file.',
  ORA_39082: 'ORA-39082: Object type %s created with compilation warnings',
  ORA_39083: 'ORA-39083: Object type %s failed to create with error:',
  ORA_39087: 'ORA-39087: directory name %s is invalid',
  ORA_39109: "ORA-39109: Unprivileged users may not operate upon other users' schemas",
  ORA_39111: 'ORA-39111: Dependent object type %s skipped, base object type %s already exists',
  ORA_39112: 'ORA-39112: Dependent object type %s skipped, base object type %s creation failed',
  ORA_39122: 'ORA-39122: Unprivileged users may not perform %s remappings.',
  ORA_39145: 'ORA-39145: directory object parameter must be specified and non-null',
  ORA_39151: 'ORA-39151: Table %s exists. All dependent metadata and data will be skipped due to table_exists_action of skip',
  ORA_39154: 'ORA-39154: Objects from foreign schemas have been removed from import',
  ORA_39161: 'ORA-39161: Full database jobs require privileges',
  ORA_39165: 'ORA-39165: Schema %s was not found.',
  ORA_39166: 'ORA-39166: Object %s was not found or could not be exported or imported.',
  ORA_39170: "ORA-39170: Schema expression '%s' does not correspond to any schemas.",
  ORA_39201: 'ORA-39201: Dump files are not supported for estimate only jobs.',
  ORA_03001: 'ORA-03001: unimplemented feature',
  ORA_21560: 'ORA-21560: argument %s is null, invalid, or out of range',
  ORA_06502: 'ORA-06502: PL/SQL: numeric or value error%s',
  /** PL/SQL backtrace */
  ORA_06512: 'ORA-06512: at "%s", line %s',
  /** PL/SQL: compilation error */
  ORA_01465: 'ORA-01465: invalid hex number',
  ORA_22848: 'ORA-22848: cannot use %s type as comparison key',
  ORA_22849: 'ORA-22849: Type %s is not supported for this function or operator.',
  ORA_02327: 'ORA-02327: cannot create index on expression with data type LOB',
  ORA_02329: 'ORA-02329: Column of data type LOB cannot be unique or a primary key.',
  ORA_22859: 'ORA-22859: invalid modification of columns',
  ORA_22858: 'ORA-22858: invalid alteration of datatype',
  ORA_06553: 'ORA-06553: PLS-306: wrong number or types of arguments in call to \'%s\'',
  ORA_06577: 'ORA-06577: output parameter not a bind variable',
  ORA_06550: 'ORA-06550: line %s, column %s:\nPLS-%s: %s',

  // ── TNS / Connection Errors ──
  /** TNS: could not resolve the connect identifier */
  ORA_12538: 'ORA-12538: TNS:no such protocol adapter',
  ORA_12154: 'ORA-12154: TNS:could not resolve the connect identifier specified',
  ORA_12154_ALIAS: 'ORA-12154: Cannot connect to database. Cannot find alias %s in %s.\nHelp: https://docs.oracle.com/error-help/db/ora-12154/',
  /** TNS: connect timeout */
  ORA_12170: 'ORA-12170: TNS:Connect timeout occurred',
  ORA_28759: 'ORA-28759: failure to open file',
  ORA_29024: 'ORA-29024: Certificate validation failure',
  /** TNS: connect failed */
  ORA_12545: 'ORA-12545: Connect failed because target host or object does not exist',
  ORA_12514: 'ORA-12514: TNS:listener does not currently know of service requested in connect descriptor',
  ORA_12528: 'ORA-12528: TNS:listener: all appropriate instances are blocking new connections',
  ORA_12541: 'ORA-12541: TNS:no listener',

  // ── Account Errors ──
  /** Account is locked */
  ORA_28000: 'ORA-28000: The account is locked.',
  ORA_00988: 'ORA-00988: missing or invalid password(s)',
  ORA_00989: 'ORA-00989: too many passwords for usernames given',
  /** Password has expired */
  ORA_28009: 'ORA-28009: connection as SYS should be as SYSDBA or SYSOPER',
  ORA_28001: 'ORA-28001: the password has expired',
  ORA_28007: 'ORA-28007: the password cannot be reused',

  // ── DDL Errors ──
  /** Cannot truncate table with FK references */
  ORA_01418: 'ORA-01418: specified index does not exist',
  ORA_02429: 'ORA-02429: cannot drop index used for enforcement of unique/primary key',
  ORA_55608: 'ORA-55608: Default Flashback Archive does not exist',
  ORA_02266: 'ORA-02266: unique/primary keys in table referenced by enabled foreign keys',
  /** Tablespace does not exist */
  ORA_00959: 'ORA-00959: tablespace \'%s\' does not exist',
  /** Tablespace already exists */
  ORA_01543: 'ORA-01543: tablespace \'%s\' already exists',
  ORA_00382: 'ORA-00382: %s not a valid block size, valid range [2048..32768]',
  ORA_25157: 'ORA-25157: Specified block size %s is not valid',
  ORA_27035: 'ORA-27035: logical block size is invalid',
  ORA_29339: 'ORA-29339: tablespace block size %s does not match configured block sizes',
  ORA_07452: 'ORA-07452: specified resource manager plan does not exist in the data dictionary',
  ORA_29355: 'ORA-29355: NULL or invalid %s argument specified',
  ORA_29357: 'ORA-29357: object %s already exists',
  ORA_29358: 'ORA-29358: resource plan %s does not exist',
  ORA_29359: 'ORA-29359: invalid method name %s specified for resource plan %s',
  ORA_29362: 'ORA-29362: plan directive %s, %s does not exist',
  ORA_29364: 'ORA-29364: plan directive %s, %s already exists',
  ORA_29367: 'ORA-29367: object %s does not exist',
  ORA_29368: 'ORA-29368: consumer group %s does not exist',
  ORA_29369: 'ORA-29369: invalid method name %s specified for consumer group %s',
  ORA_29371: 'ORA-29371: pending area is not active',
  ORA_29375: 'ORA-29375: sum of values %s for level %s, plan %s exceeds 100',
  ORA_29377: 'ORA-29377: consumer group OTHER_GROUPS is not part of top-plan %s',
  ORA_29378: 'ORA-29378: invalid consumer group mapping priorities',
  ORA_29381: 'ORA-29381: plan/consumer_group %s referred to by another plan and cannot be deleted',
  ORA_29382: 'ORA-29382: validation of pending area failed',
  ORA_29386: 'ORA-29386: plan or consumer group %s is mandatory and cannot be deleted or modified',
  ORA_56704: 'ORA-56704: EXPLICIT consumer group mapping priority must be set to 1',
  ORA_56716: 'ORA-56716: Category %s does not exist',
  ORA_12919: 'ORA-12919: Can not drop the default permanent tablespace',
  ORA_12906: 'ORA-12906: cannot drop default temporary tablespace',
  /** User does not exist */
  ORA_01435: 'ORA-01435: user does not exist',
  ORA_01918: 'ORA-01918: user \'%s\' does not exist',
  ORA_01922: 'ORA-01922: CASCADE must be specified to drop \'%s\'',
  ORA_01926: 'ORA-01926: cannot GRANT to a role WITH GRANT OPTION',
  /** User already exists */
  ORA_01920: 'ORA-01920: user name \'%s\' conflicts with another user or role name',
  /** Role already exists */
  ORA_01921: 'ORA-01921: role name \'%s\' conflicts with another user or role name',
  /** Role does not exist */
  ORA_01700: 'ORA-01700: duplicate username in list',
  ORA_01741: 'ORA-01741: illegal zero-length identifier',
  ORA_02153: 'ORA-02153: invalid VALUES password string',
  ORA_28010: 'ORA-28010: cannot expire external users, global users, or users with no authentication method',
  ORA_28154: "ORA-28154: Proxy user may not act as client '%s'",
  ORA_01951: 'ORA-01951: ROLE \'%s\' not granted to \'%s\'',
  ORA_01952: 'ORA-01952: system privileges not granted to \'%s\'',
  ORA_01955: "ORA-01955: DEFAULT ROLE '%s' not granted to user",
  ORA_02224: 'ORA-02224: invalid privilege on a table',
  ORA_02225: 'ORA-02225: You can only grant or revoke EXECUTE and DEBUG object privileges for this object.',
  ORA_02205: 'ORA-02205: Only SELECT and ALTER object privileges are valid for sequences.',
  ORA_02204: 'ORA-02204: ALTER, INDEX and EXECUTE not allowed for views',
  ORA_02305: 'ORA-02305: only EXECUTE, DEBUG, and UNDER privileges are valid for types',
  ORA_00969: 'ORA-00969: missing ON keyword',
  ORA_00993: 'ORA-00993: missing GRANT keyword',
  ORA_01919: 'ORA-01919: role \'%s\' does not exist',

  // ── Miscellaneous ──
  /** Deadlock detected */
  ORA_00054: 'ORA-00054: resource busy and acquire with NOWAIT specified or timeout expired',
  ORA_00060: 'ORA-00060: deadlock detected while waiting for resource',
  ORA_00071: 'ORA-00071: process number must be between 1 and %s',
  ORA_00072: 'ORA-00072: process "%s" is not active',
  ORA_00073: 'ORA-00073: command %s takes between %s and %s argument(s)',
  ORA_00074: 'ORA-00074: No process specified for debugging.',
  /** Maximum number of processes exceeded */
  ORA_00020: 'ORA-00020: maximum number of processes (%s) exceeded',
  /** Internal error */
  ORA_00600: 'ORA-00600: internal error code, arguments: [%s], [%s], [%s]',
  /** Recursive SQL during typing */
  ORA_00036: 'ORA-00036: maximum number of recursive SQL levels (%s) exceeded',
  ORA_00604: 'ORA-00604: error occurred at recursive SQL level %s',

  // ── Flashback, standby redo logs and Data Guard broker ──
  ORA_00360: 'ORA-00360: not a logfile member: %s',
  ORA_00359: 'ORA-00359: logfile group %s does not exist',
  ORA_00361: 'ORA-00361: cannot remove last log member %s for group %s',
  ORA_01623: 'ORA-01623: log %s is current log for instance %s (thread %s)',
  ORA_01624: 'ORA-01624: log %s needed for crash recovery of instance %s (thread %s)',
  ORA_01184: 'ORA-01184: logfile group %s already exists',
  ORA_01185: 'ORA-01185: logfile group number %s is invalid',
  ORA_38707: 'ORA-38707: Media recovery is not enabled.',
  ORA_00277: 'ORA-00277: illegal option to the UNTIL recovery flag %s',
  ORA_38706: 'ORA-38706: Cannot turn on FLASHBACK DATABASE logging.',
  ORA_38709: 'ORA-38709: Recovery Area is not enabled.',
  ORA_38713: 'ORA-38713: Flashback Database logging is already turned on.',
  ORA_38726: 'ORA-38726: Flashback database logging is not on.',
  ORA_38774: 'ORA-38774: cannot disable media recovery - flashback database is enabled',
  ORA_38781: 'ORA-38781: cannot disable media recovery - have guaranteed restore points',
  ORA_38782: "ORA-38782: cannot flashback database to non-guaranteed restore point '%s'",
  ORA_38784: "ORA-38784: Cannot create restore point '%s'.",
  ORA_38785: 'ORA-38785: Media recovery must be enabled for guaranteed restore point.',
  ORA_38786: 'ORA-38786: Recovery area is not enabled.',
  ORA_38864: 'ORA-38864: cannot create a guaranteed restore point with user specified SCN or time.',
  ORA_38865: 'ORA-38865: cannot create restore point for a future SCN or time.',
  ORA_38866: 'ORA-38866: cannot create restore point for an SCN or time before current database incarnation.',
  ORA_38778: "ORA-38778: Restore point '%s' already exists.",
  ORA_38780: "ORA-38780: Restore point '%s' does not exist.",
  ORA_38757: 'ORA-38757: Database must be mounted and not open to FLASHBACK.',
  ORA_38729: 'ORA-38729: Not enough flashback database log data to do FLASHBACK.',
  ORA_38754: 'ORA-38754: FLASHBACK DATABASE not started; required redo log is not available',
  ORA_38724: 'ORA-38724: Invalid option to the FLASHBACK DATABASE command.',
  ORA_16005: 'ORA-16005: database requires recovery',
  ORA_16789: 'ORA-16789: standby redo logs configured incorrectly',
  ORA_16693: 'ORA-16693: requirements not met for enabling fast-start failover',
  ORA_16819: 'ORA-16819: fast-start failover observer not started',
  ORA_16827: 'ORA-16827: Flashback Database is disabled',
  ORA_16844: 'ORA-16844: database does not have a valid fast-start failover target standby database',
  ORA_16654: 'ORA-16654: fast-start failover is enabled',
  ORA_16647: 'ORA-16647: maximum number of observers has already been started',
  ORA_16627: 'ORA-16627: operation disallowed since no standby databases would remain to support protection mode',
  ORA_16603: 'ORA-16603: detected configuration already exists',
  ORA_16532: 'ORA-16532: Oracle Data Guard broker configuration does not exist',
  ORA_16642: 'ORA-16642: DB_UNIQUE_NAME mismatch',
  ORA_16652: 'ORA-16652: Fast-Start Failover target standby not found',
  ORA_16596: 'ORA-16596: property value is invalid',
  ORA_16541: 'ORA-16541: member is not enabled',
  ORA_16626: 'ORA-16626: failed to enable specified member',
  ORA_16698: 'ORA-16698: member has a LOG_ARCHIVE_DEST_n parameter setting conflict',
  ORA_16778: 'ORA-16778: redo transport error for one or more members',
  ORA_00227: 'ORA-00227: corrupt block detected in control file: (block %s, # blocks %s)',
  ORA_00205: 'ORA-00205: error in identifying control file, check alert log for more info',
  ORA_00210: 'ORA-00210: cannot open the specified control file',
  ORA_00202: "ORA-00202: control file: '%s'",
  ORA_01578: 'ORA-01578: ORACLE data block corrupted (file # %s, block # %s)',
  ORA_00345: 'ORA-00345: redo log write error block %s count %s',
  ORA_00312: "ORA-00312: online log %s thread %s: '%s'",
  ORA_01114: 'ORA-01114: IO error writing block to file %s (block # %s)',
  SP2_0157: 'SP2-0157: unable to CONNECT to ORACLE after 3 attempts, exiting SQL*Plus',
  SP2_0306: 'SP2-0306: Invalid option.',
  SP2_0545: 'SP2-0545: SET command requires an argument.',
  SP2_0546: 'SP2-0546: User requested Interrupt or EOF detected.',
  SP2_0751: 'SP2-0751: Unable to connect to Oracle.  Exiting SQL*Plus',
  SP2_0152: 'SP2-0152: ORACLE may not be functioning properly',
  SP2_0642: 'SP2-0642: SQL*Plus internal error state %s, context %s:%s:%s',
  SQLPLUS_UNSAFE_TO_PROCEED: 'Unsafe to proceed',
  SQLPLUS_INITIALIZATION_ERROR: 'Error %s initializing SQL*Plus',
  SQLPLUS_INVALID_CLIENT_CHARACTER_SET: 'Invalid NLS character set for this OS environment',
  MESSAGE_NOT_FOUND: 'ORA-%s: Message %s not found;  product=RDBMS; facility=ORA',
  SP2_0158: 'SP2-0158: unknown %s option "%s"',
  SP2_0735: 'SP2-0735: unknown %s option beginning "%s..."',
  SP2_0547: 'SP2-0547: %s option %s out of range (%s through %s)',
  SP2_0267: 'SP2-0267: %s option %s out of range (%s through %s)',
  SP2_0265: 'SP2-0265: %s must be set ON or OFF',
  SP2_0268: 'SP2-0268: %s option not a valid number',
  SP2_0272: 'SP2-0272: %s character cannot be alphanumeric or whitespace',
  SP2_0281: 'SP2-0281: %s missing set option',
  SP2_0246: 'SP2-0246: Illegal FORMAT string "%s"',
  SP2_0277: 'SP2-0277: column value not valid',
  SP2_0311: 'SP2-0311: string expected but not found',
  SP2_0317: 'SP2-0317: expected symbol name is missing',
  SQLPLUS_STRING_BEGINNING_TOO_LONG: 'string beginning "%s..." is too long. maximum size is 1 character.',
  SQLPLUS_STRING_TOO_LONG: 'string "%s" is too long. maximum size is 1 character.',
  SQLPLUS_UNTERMINATED_STRING: 'string "%s" missing terminating quote (%s).',
  SP2_0045: 'SP2-0045: * no COLUMN defined',
  SP2_0046: "SP2-0046: COLUMN '%s' not defined",
  SP2_0052: "SP2-0052: like COLUMN '%s' not defined",
  SP2_0734: 'SP2-0734: unknown command beginning "%s..." - rest of line ignored.',
  SP2_0738: 'SP2-0738: Restricted command "%s" not available',
  SP2_0044: 'SP2-0044: For a list of known commands enter HELP\nand to leave enter EXIT.',
  SP2_0042: 'SP2-0042: unknown command "%s" - rest of line ignored.',
  SP2_0584: 'SP2-0584: EXIT variable "%s" was non-numeric',
  SP2_0670: 'SP2-0670: Internal number conversion failed',
  PLS_00103: 'PLS-00103: Encountered the symbol "%s"',
  PLS_00430: 'PLS-00430: FORALL iteration variable %s is not allowed in this context',
  PLS_00435: 'PLS-00435: DML statement without BULK In-BIND cannot be used inside FORALL',
  PLS_00218: 'PLS-00218: a variable declared NOT NULL must have an initialization assignment',
  PLS_00302: "PLS-00302: component '%s' must be declared",
  PLS_00201: "PLS-00201: identifier '%s' must be declared",
  SP2_0552: 'SP2-0552: Bind variable "%s" not declared.',
  SP2_0553: 'SP2-0553: Illegal variable name "%s".',
  SP2_0381: 'SP2-0381: DESCRIBE sequence is not available',
  SP2_0382: 'SP2-0382: The SHOW PDBS command is not available',
  SP2_1545: 'SP2-1545: This feature requires Database availability.',
  SP2_0749: 'SP2-0749: Cannot resolve circular path of synonym "%s"',
  SP2_0564: 'SP2-0564: Object "%s" is INVALID, it may not be described.',
  SP2_0568: 'SP2-0568: No bind variables declared.',
  SP2_0676: 'SP2-0676: Bind variable length cannot exceed %s',
  SP2_0640: 'SP2-0640: Not connected',
  SP2_0611: 'SP2-0611: Error enabling STATISTICS report',
  SP2_0612: 'SP2-0612: Error generating AUTOTRACE %s report',
  SP2_0618: 'SP2-0618: Cannot find the Session Identifier.  Check PLUSTRACE role is enabled',
  SP2_0004: 'SP2-0004: Nothing to append.',
  SP2_0026: 'SP2-0026: No lines to delete.',
  SP2_0103: 'SP2-0103: Nothing in SQL buffer to run.',
  SP2_0223: 'SP2-0223: No lines in SQL buffer.',
  SP2_0224: 'SP2-0224: invalid starting line number',
  SP2_0225: 'SP2-0225: invalid ending line number',
  SP2_0226: 'SP2-0226: Invalid line number',
  SP2_0226_RANGE: 'SP2-0226: Invalid line number range',
  SP2_0622: 'SP2-0622: Starting line number must be less than ending line number',
  SP2_0641: 'SP2-0641: "%s" requires connection to server',
  SP2_0650: 'SP2-0650: New passwords do not match',
  ORA_12560: 'ORA-12560: TNS:protocol adapter error',
  ORA_00257: 'ORA-00257: Archiver error. Connect AS SYSDBA only until resolved.',
  ORA_00258: 'ORA-00258: manual archiving in NOARCHIVELOG mode must identify log',
  ORA_00271: 'ORA-00271: there are no logs that need archiving',
  ORA_19504: 'ORA-19504: failed to create file "%s"',
  ORA_19554: 'ORA-19554: error allocating device, device type: %s, device name: %s',
  ORA_07202: 'ORA-07202: sltln: invalid parameter to sltln.',
  ORA_27001: 'ORA-27001: unsupported device type',
  ORA_27412: 'ORA-27412: repeat interval or calendar contains invalid identifier: %s',
  ORA_27414: 'ORA-27414: Invalid %s clause value',
  ORA_27415: 'ORA-27415: repeat interval or calendar must start with a frequency clause',
  ORA_27416: 'ORA-27416: BYDAY clause in repeat interval or calendar contains an invalid weekday',
  ORA_27420: 'ORA-27420: Following  message from %s interval interpreter',
  ORA_27465: 'ORA-27465: invalid value %s for attribute %s',
  ORA_27469: 'ORA-27469: %s is not a valid job attribute',
  ORA_27211: 'ORA-27211: failed to load media management library',
  ORA_19573: 'ORA-19573: cannot obtain exclusive enqueue for datafile %s',
  ORA_32015: 'ORA-32015: unable to restore SPFILE',
  ORA_07391: 'ORA-07391: sftopn: fopen error, unable to open text file.',
  ORA_01100: 'ORA-01100: database already mounted',
  ORA_01103: "ORA-01103: database name '%s' in control file is not '%s'",
  ORA_01161: 'ORA-01161: Database name %s in the file header does not match %s in the DATABASE clause.',
  ORA_01223: 'ORA-01223: RESETLOGS must be specified to set a new database name',
  ORA_01503: 'ORA-01503: CREATE CONTROLFILE failed',
  ORA_01504: "ORA-01504: database name '%s' does not match parameter db_name '%s'",
  ORA_01518: 'ORA-01518: CREATE DATABASE must specify more than one log file',
  ORA_19660: 'ORA-19660: some files in the backup set could not be verified',
  ORA_19661: 'ORA-19661: datafile %s could not be verified',
  ORA_19849: 'ORA-19849: error while reading backup piece from service %s',
  ORA_01565: "ORA-01565: error in identifying file '%s'",
  ORA_32001: 'ORA-32001: write to SPFILE requested but no SPFILE is in use',
  LRM_00109: "LRM-00109: could not open parameter file '%s'",
  ORA_32002: 'ORA-32002: cannot create SPFILE already being used by the instance',
  ORA_32010: 'ORA-32010: cannot find entry to delete in SPFILE',
  ORA_24373: 'ORA-24373: invalid length specified for statement',
  ORA_19625: 'ORA-19625: error identifying file %s',
  ORA_19801: 'ORA-19801: initialization parameter DB_RECOVERY_FILE_DEST is not set',
  ORA_19750: "ORA-19750: change tracking file: '%s'",
  ORA_19751: 'ORA-19751: could not create the change tracking file',
  ORA_19752: 'ORA-19752: block change tracking is already enabled',
  ORA_19759: 'ORA-19759: block change tracking is not enabled',
  ORA_19773: 'ORA-19773: must specify change tracking file name',
  ORA_19870: 'ORA-19870: error while restoring backup piece %s',
  ORA_19902: 'ORA-19902: incarnation key %s not found',
  ORA_19909: 'ORA-19909: datafile %s belongs to an orphan incarnation',
  ORA_19910: 'ORA-19910: can not change recovery target incarnation in control file',
  ORA_19890: 'ORA-19890: data file already in use',
  ORA_19905: 'ORA-19905: LOG_ARCHIVE_FORMAT must contain sequence %s, thread %t, and resetlogs ID %r for files to be unique.',
  ORA_45909: 'ORA-45909: Restore, recover or block media recovery may be in progress.',
  ORA_19501: 'ORA-19501: read error on file "%s"',
  ORA_19505: 'ORA-19505: failed to identify file "%s"',
  ORA_19566: 'ORA-19566: exceeded limit of %s corrupt blocks for file %s',
  ORA_19804: 'ORA-19804: cannot reclaim %s bytes disk space from %s limit',
  ORA_19809: 'ORA-19809: limit exceeded for recovery files',
  ORA_01262: 'ORA-01262: Stat failed on a file destination directory',
  ORA_01264: 'ORA-01264: Unable to create %s file name',
  ORA_27037: 'ORA-27037: unable to obtain file status',
  ORA_27038: 'ORA-27038: created file already exists',
  ORA_27101: 'ORA-27101: shared memory realm does not exist',
  ORA_27040: 'ORA-27040: file create error, unable to create file',
  ORA_17628: 'ORA-17628: Oracle error returned by remote Oracle server',
  ORA_03113: 'ORA-03113: end-of-file on communication channel',
  ORA_03114: 'ORA-03114: not connected to ORACLE',
  ORA_03135: 'ORA-03135: connection lost contact',
  ORA_01116: 'ORA-01116: error in opening database file %s',
  ORA_27300: 'ORA-27300: OS system dependent operation:%s failed with status: %s',
  ORA_27301: 'ORA-27301: OS failure message: %s',
  ORA_27302: 'ORA-27302: failure occurred at: %s',
  ORA_27041: 'ORA-27041: unable to open file',
  ORA_63999: 'ORA-63999: data file suffered media failure',
  ORA_01121: 'ORA-01121: cannot rename database file %s - file is in use or recovery',
  ORA_01141: "ORA-01141: error renaming data file %s - new file '%s' not found",
  ORA_01147: 'ORA-01147: SYSTEM tablespace file %s is offline',
  ORA_01186: 'ORA-01186: file %s failed verification tests',
  ORA_01511: 'ORA-01511: error in renaming log/data files',
  ORA_01525: 'ORA-01525: error in renaming data files',
  ORA_01531: 'ORA-01531: a database already open by the instance',
  ORA_01541: 'ORA-01541: system tablespace cannot be brought offline; shut down if necessary',
  ORA_30042: 'ORA-30042: Cannot offline the undo tablespace',
  ORA_01113: 'ORA-01113: file %s needs media recovery',
  ORA_01157: 'ORA-01157: cannot identify/lock data file %s - see DBWR trace file',
  ORA_01110: "ORA-01110: data file %s: '%s'",
  ORA_00283: 'ORA-00283: recovery session canceled due to errors',
  ORA_01124: 'ORA-01124: cannot recover data file %s - file is in use or recovery',
  ORA_16524: 'ORA-16524: unsupported command, option, or argument',
  ORA_16661: 'ORA-16661: the standby database needs to be reinstated',
  ORA_16653: 'ORA-16653: failed to reinstate database',
  ORA_14300: 'ORA-14300: partitioning key maps to a partition outside maximum permitted number of partitions',
  ORA_14452: 'ORA-14452: attempt to create, alter or drop an index on temporary table already in use',
  ORA_14450: 'ORA-14450: attempt to access a transactional temp table already in use',
  ORA_14455: 'ORA-14455: attempt to create referential integrity constraint on temporary table',
  ORA_14454: 'ORA-14454: attempt to reference temporary table in a referential integrity constraint',
  ORA_14400: 'ORA-14400: no partition found in table %s for inserted partition key %s',
  ORA_14402: 'ORA-14402: updating partition key column would cause a partition change',
  ORA_14074: 'ORA-14074: partition bound must collate higher than that of the last partition',
  ORA_14013: 'ORA-14013: duplicate partition name',
  ORA_14018: 'ORA-14018: partition bound list contains too few elements',
  ORA_14206: 'ORA-14206: table is not subpartitioned by List or Range methods',
  ORA_14259: 'ORA-14259: table is not partitioned by Hash method',
  ORA_14261: 'ORA-14261: partition bound may not be specified when adding this Hash partition',
  ORA_14285: 'ORA-14285: cannot COALESCE the only partition of this hash partitioned table or index',
  ORA_02149: 'ORA-02149: Specified partition does not exist',
  ORA_14080: 'ORA-14080: partition cannot be split along the specified high bound',
  ORA_14274: 'ORA-14274: partitions being merged are not adjacent',
  ORA_14082: 'ORA-14082: New partition name must differ from that of any other partition or subpartition of the object.',
  ORA_14083: 'ORA-14083: cannot drop the only partition of a partitioned table',
  ORA_14501: 'ORA-14501: object is not partitioned',
  ORA_14037: 'ORA-14037: partition bound of partition "%s" is too high',
  ORA_14030: 'ORA-14030: non-existent partitioning column in CREATE TABLE statement',
  ORA_14152: 'ORA-14152: invalid number of partitions specified in PARTITIONS clause',
  ORA_14760: 'ORA-14760: ADD PARTITION is not permitted on Interval partitioned objects',
  ORA_61800: 'ORA-61800: invalid boolean literal: %s',
  ORA_14251: 'ORA-14251: Specified subpartition does not exist',
  ORA_14401: 'ORA-14401: inserted partition key %s does not map to the specified partition of %s',
  ORA_01750: 'ORA-01750: UPDATE/REFERENCES may only be REVOKEd from the whole table, not by column',
  ORA_14702: 'ORA-14702: The partition number is invalid or out-of-range',
  ORA_14016: 'ORA-14016: underlying table of a LOCAL partitioned index must be partitioned',
  ORA_14039: 'ORA-14039: partitioning columns must form a subset of key columns of a UNIQUE index',
  ORA_14323: 'ORA-14323: cannot add partition when DEFAULT partition exists',
  ORA_14095: 'ORA-14095: ALTER TABLE EXCHANGE requires a non-partitioned, non-clustered table',
  ORA_14096: 'ORA-14096: tables in ALTER TABLE EXCHANGE PARTITION must have the same number of columns',
  ORA_14097: 'ORA-14097: column type or size mismatch in ALTER TABLE EXCHANGE PARTITION',
  ORA_14099: 'ORA-14099: all rows in table do not qualify for specified partition',
  ORA_14312: 'ORA-14312: Value already exists in partition %s.',
} as const;

export function oracleError(template: string, ...values: readonly (string | number)[]): string {
  let index = 0;
  return template.replace(/%s/g, () => String(values[index++] ?? ''));
}

export function oracleMessageOfCode(code: number): string | undefined {
  const prefix = `ORA-${String(Math.abs(code)).padStart(5, '0')}: `;
  return Object.values(ORACLE_ERRORS).find(template => template.startsWith(prefix) && !template.includes('%s'));
}

export function sqlerrmOfCode(code: number): string {
  if (code === 0) return 'ORA-0000: normal, successful completion';
  if (code === 100) return 'ORA-01403: no data found';
  if (code === 1) return 'User-Defined Exception';
  if (code > 0) return ` -${code}: non-ORACLE exception`;
  const magnitude = -code;
  if (magnitude >= 20000 && magnitude <= 20999) return `ORA-${magnitude}: `;
  const template = (ORACLE_ERRORS as Record<string, string>)[`ORA_${String(magnitude).padStart(5, '0')}`];
  if (template === undefined) return ` ${magnitude}: non-ORACLE exception`;
  return template.replace(/constraint \(%s\)/g, 'constraint (.)').replace(/%[sd]/g, '').replace(/""/g, '').trimEnd();
}

export function oracleErrorCode(message: string): number {
  return Number(/ORA-(\d+)/.exec(message)?.[1] ?? 0);
}

// ─── TNS Error Codes ────────────────────────────────────────────────

export const DIA_ERRORS = {
  DIA_48415: 'DIA-48415: Syntax error found in string [%s] at column [%s]',
  DIA_48417: 'DIA-48417: SHOW command needs arguments',
  DIA_48447: 'DIA-48447: The input path [%s] does not contain any ADR homes',
  DIA_48449: 'DIA-48449: Tail alert can only apply to single ADR home',
  DIA_48470: 'DIA-48470: Unknown "SET" command',
} as const;

export const LRM_ERRORS = {
  LRM_00101: "LRM-00101: unknown parameter name '%s'",
  LRM_00104: "LRM-00104: '%s' is not a legal integer for '%s'",
  LRM_00108: "LRM-00108: invalid positional parameter value '%s'",
  LRM_00105: "LRM-00105: '%s' is not a legal Boolean for '%s'",
  LRM_00112: "LRM-00112: multiple values not allowed for parameter '%s'",
  LRM_00113: "LRM-00113: error when processing file '%s'",
  LRM_00118: "LRM-00118: syntax error at '=' at the end of input",
  LRM_00121: "LRM-00121: '%s' is not an allowable value for '%s'",
} as const;

export const SQLLDR_ERRORS = {
  COMMAND_LINE: 'SQL*Loader-100: Syntax error on command-line',
  INVALID_ROWS: 'SQL*Loader-111: Invalid number of rows for bind array or data saves',
  LOGON: 'SQL*Loader-128: unable to begin a session',
  DATA_NOT_INLINE: 'SQL*Loader-275: Data is in control file but "INFILE *" has not been specified.',
  NO_CONTROL_FILE: 'SQL*Loader-287: No control file name specified.',
  SQL_STRING_QUOTES: 'SQL*Loader-308: Required SQL string of column %s must be in double quotes.',
  ALL_GENERATED: 'SQL*Loader-406: If data is all generated, number to load cannot be ALL',
  SYNTAX: 'SQL*Loader-350: Syntax error at line %s.',
  NO_COLUMN: 'SQL*Loader-466: Column %s does not exist in table %s.',
  CANNOT_OPEN: 'SQL*Loader-500: Unable to open file (%s)',
  CANNOT_READ: 'SQL*Loader-501: Unable to read file (%s)',
  SYSTEM_ERROR: 'SQL*Loader-509: System error: %s',
  LOG_FILE: 'SQL*Loader-522: lfiopn failed for file (%s)',
  PRIVILEGE: 'SQL*Loader-552: insufficient privilege to open file',
  NOT_FOUND: 'SQL*Loader-553: file not found',
  END_OF_FILE: 'SQL*Loader-561: end of file',
  TABLE_NOT_EMPTY: 'SQL*Loader-601: For INSERT option, table must be empty.  Error on table %s',
  DISCONTINUED: 'SQL*Loader-605: Non-data dependent ORACLE error occurred -- load discontinued.',
  INSERT_FAILED: 'SQL*Loader-643: error executing INSERT statement for table %s',
  SERVER_ATTACH: 'SQL*Loader-704: Internal error: ulconnect: OCIServerAttach [0]',
  DELETE_FAILED: 'SQL*Loader-926: OCI error while executing delete/truncate (due to REPLACE/TRUNCATE keyword) for table %s',
  DESCRIBE: 'SQL*Loader-941: Error during describe of table %s',
  DIRECT_LOAD: 'SQL*Loader-951: Error calling once/load initialization',
  ABORTED: 'SQL*Loader-2026: the load was aborted because SQL Loader cannot continue.',
} as const;

export const SQLLDR_RECORD_ERRORS = {
  COLUMN_NOT_FOUND: 'Column not found before end of logical record (use TRAILING NULLCOLS)',
  NO_FIRST_ENCLOSURE: 'Initial enclosure character not found',
  NO_SECOND_ENCLOSURE: 'second enclosure string not present',
  NO_TERMINATOR: 'no terminator found after TERMINATED and ENCLOSED field',
  TOO_LONG: 'Field in data file exceeds maximum length',
} as const;

export const OPW_ERRORS = {
  OPW_00001: 'OPW-00001: Unable to open password-file',
  OPW_00003: 'OPW-00003: Unable to read password-file',
  OPW_00005: 'OPW-00005: File with same name exists - please delete or rename',
  OPW_00009: 'OPW-00009: Could not establish connection to Automatic Storage Management instance',
  OPW_00023: "OPW-00023: Specify either 'asm' 'dbuniquename' or 'file' with the 'delete' option.",
  OPW_00025: 'OPW-00025: Unable to read input_file %s.',
  OPW_00029: 'OPW-00029: Password complexity failed for %s user : Password must %s.',
  OPW_00031: 'OPW-00031: Specify 12.2 format for creating external user in the password file.',
} as const;

export const DATA_PUMP_CLIENT_ERRORS = {
  LOGON_ATTEMPTS: '%s-00003: all allowable logon attempts failed',
  UNEXPECTED_EOF: '%s-00005: unexpected End-Of-File encountered while reading input',
  MULTIPLE_MODES: '%s-00010: multiple job modes requested, %s and %s.',
  INCOMPATIBLE: '%s-00011: parameter %s is incompatible with parameter %s',
  INVALID_VALUE: "%s-00014: invalid value for parameter, '%s'",
  SERVER_ERROR: '%s-%s: operation generated ORACLE error %s',
} as const;

export const TNS_ERRORS = {
  /** No listener (secondary) */
  TNS_00511: 'TNS-00511: No listener',
  /** Listener already started */
  TNS_01106: 'TNS-01106: Listener using listener name LISTENER has already been started',
  /** Failed to resolve name */
  TNS_03505: 'TNS-03505: Failed to resolve name',
  /** No listener */
  TNS_01251: 'TNS-01251: Cannot set trace/log directory under ADR',
  TNS_12541: 'TNS-12541: TNS:no listener',
  /** Connection refused — service unknown */
  TNS_12514: 'TNS-12514: TNS:listener does not currently know of service requested in connect descriptor',
  /** Protocol adapter error */
  TNS_12560: 'TNS-12560: TNS:protocol adapter error',
} as const;

// ─── Oracle Output Templates ──────────────────────────────────────

export const ORACLE_BANNER = {
  SQLPLUS_HEADER: `SQL*Plus: Release ${ORACLE_CONFIG.VERSION}.0 - Production`,
  COPYRIGHT: 'Copyright (c) 1982, 2024, Oracle. All rights reserved.',
  UTILITIES_COPYRIGHT: 'Copyright (c) 1982, 2019, Oracle and/or its affiliates.  All rights reserved.',
  LSNRCTL_HEADER: `LSNRCTL for Linux: Version ${ORACLE_CONFIG.VERSION}.0.0.0 - Production`,
  TNSPING_HEADER: `TNS Ping Utility for Linux: Version ${ORACLE_CONFIG.VERSION}.0.0.0 - Production`,
} as const;
