export const SQLPLUS_OPTIONS: ReadonlyArray<readonly [name: string, shortest: number, listedByShowAll: boolean]> = [
  ['ALL', 3, false], ['APPINFO', 4, true], ['ARRAYSIZE', 5, true], ['AUTOCOMMIT', 4, true], ['AUTOPRINT', 5, true], ['AUTORECOVERY', 12, true],
  ['AUTOTRACE', 5, true], ['BLOCKTERMINATOR', 3, true], ['BTITLE', 3, true], ['BUFFER', 3, false], ['CLOSECURSOR', 8, false], ['CMDSEP', 4, true],
  ['COLINVISIBLE', 6, true], ['COLJSON', 7, true], ['COLSEP', 6, true], ['COMPATIBILITY', 3, true], ['CONCAT', 3, true], ['CON_ID', 6, false],
  ['CON_NAME', 8, false], ['COPYCOMMIT', 5, true], ['COPYTYPECHECK', 13, true], ['DEFINE', 3, true], ['DESCRIBE', 4, true], ['DOCUMENT', 3, false],
  ['ECHO', 4, true], ['EDITFILE', 5, true], ['EDITION', 7, false], ['EMBEDDED', 3, true], ['ERRORLOGGING', 6, true], ['ERRORS', 3, false], ['ESCAPE', 3, true],
  ['ESCCHAR', 5, true], ['EXITCOMMIT', 5, true], ['FEEDBACK', 4, true], ['FLAGGER', 7, true], ['FLUSH', 3, true], ['FULLCOLNAME', 5, true],
  ['HEADING', 3, true], ['HEADSEP', 5, true], ['HISTORY', 4, true], ['INSTANCE', 8, true], ['JSONPRINT', 6, true], ['LINESIZE', 3, true], ['LNO', 3, true],
  ['LOBOFFSET', 5, true], ['LOBPREFETCH', 7, true], ['LOGSOURCE', 9, true], ['LONG', 4, true], ['LONGCHUNKSIZE', 5, true], ['MARKUP', 4, true],
  ['MAXDATA', 4, false], ['NETTIMEOUT', 5, true], ['NEWPAGE', 4, true], ['NULL', 4, true], ['NUMFORMAT', 4, true], ['NUMWIDTH', 3, true],
  ['PAGESIZE', 5, true], ['PARAMETERS', 9, false], ['PAUSE', 3, true], ['PDBS', 4, false], ['PNO', 3, true], ['RECSEP', 6, true], ['RECSEPCHAR', 10, true],
  ['RECYCLEBIN', 5, false], ['RELEASE', 3, true], ['REPFOOTER', 4, true], ['REPHEADER', 4, true], ['ROWLIMIT', 5, true], ['ROWPREFETCH', 7, true],
  ['SCAN', 4, false], ['SECUREDCOL', 10, true], ['SERVEROUTPUT', 9, true], ['SGA', 3, false], ['SHIFTINOUT', 5, true], ['SHOWMODE', 4, true],
  ['SPACE', 3, false], ['SPOOL', 4, true], ['SPPARAMETERS', 11, false], ['SQLBLANKLINES', 5, true], ['SQLCASE', 4, true], ['SQLCODE', 7, true],
  ['SQLCONTINUE', 5, true], ['SQLNUMBER', 4, true], ['SQLPLUSCOMPATIBILITY', 13, true], ['SQLPREFIX', 6, true], ['SQLPROMPT', 4, true],
  ['SQLTERMINATOR', 4, true], ['STATEMENTCACHE', 10, true], ['SUFFIX', 3, true], ['TAB', 3, true], ['TERMOUT', 4, true], ['TIME', 2, false],
  ['TIMING', 4, true], ['TRIMOUT', 4, true], ['TRIMSPOOL', 5, true], ['TTITLE', 3, true], ['UNDERLINE', 3, true], ['USER', 4, true], ['VERIFY', 3, true],
  ['WRAP', 3, true], ['XMLOPTIMIZATIONCHECK', 6, true], ['XQUERY', 6, false],
];

export const sqlplusOptionNamed = (word: string): string => SQLPLUS_OPTIONS.find(([name, shortest]) => word.length >= shortest && name.startsWith(word))?.[0] ?? word;

export const SHOW_OPTIONS_NOT_ANSWERED: ReadonlySet<string> = new Set(['EDITION', 'LNO', 'PDBS', 'PNO']);

export const SHOW_ERRORS_USAGE: readonly string[] = [
  'Usage: SHOW ERRORS [{ FUNCTION | PROCEDURE | PACKAGE |',
  '       PACKAGE BODY | TRIGGER | VIEW | TYPE | TYPE BODY |',
  '       DIMENSION | HIERARCHY | ANALYTIC VIEW | ATTRIBUTE DIMENSION |',
  '       JAVA SOURCE | JAVA CLASS } [schema.]name]',
];

export const SHOW_ERRORS_OBJECT_TYPES: readonly string[] = (/\{(.*)\}/.exec(SHOW_ERRORS_USAGE.join(' '))?.[1] ?? '')
  .split('|').map((type) => type.trim().replace(/\s+/g, ' '));
