import { SHOW_ERRORS_OBJECT_TYPES, SHOW_OPTIONS_NOT_ANSWERED, SQLPLUS_OPTIONS } from '@/database/oracle/commands/SqlPlusOptions';

const ON_OFF = '{ON|OFF}';

const SHOW_OPTIONS_WITH_ARGUMENTS: ReadonlySet<string> = new Set(['ERRORS', 'PARAMETERS', 'SPPARAMETERS']);

const abbreviated = (name: string): string => {
  const shortest = SQLPLUS_OPTIONS.find(([option]) => option === name)?.[1] ?? name.length;
  return shortest < name.length ? `${name}/${name.slice(0, shortest)}` : name;
};

const options = (...names: string[]): string => `{${names.map(abbreviated).join('|')}}`;

const SHOWN_OPTIONS = SQLPLUS_OPTIONS.map(([name]) => name).filter((name) => !SHOW_OPTIONS_WITH_ARGUMENTS.has(name) && !SHOW_OPTIONS_NOT_ANSWERED.has(name));

const SCOPE = '[ {SCOPE=BOTH|SCOPE=MEMORY|SCOPE=SPFILE} ]';

export const SQLPLUS_COMMAND_TEMPLATES: readonly string[] = [
  `SET ${options('LINESIZE', 'PAGESIZE')} <number>`,
  `SET ${options('NEWPAGE')} {<number>|NONE}`,
  `SET ${options('SERVEROUTPUT', 'FEEDBACK', 'TIMING', 'HEADING', 'ECHO', 'VERIFY', 'WRAP', 'TERMOUT', 'TRIMSPOOL', 'TRIMOUT', 'TAB', 'DEFINE')} ${ON_OFF}`,
  `SET ${options('AUTOCOMMIT')} {ON|OFF|IMMEDIATE/IMM|<number>}`,
  `SET ${options('COLSEP', 'NULL', 'SQLPROMPT', 'UNDERLINE')} <text>`,
  'SET TRANSACTION {READ {ONLY|WRITE}|ISOLATION LEVEL {SERIALIZABLE|READ COMMITTED}|USE ROLLBACK SEGMENT <segment>}',
  'SET ROLE {ALL|NONE|<role>}',
  'SET CONSTRAINTS {ALL|<constraint>} {IMMEDIATE|DEFERRED}',
  `SHOW/SHO {${SHOWN_OPTIONS.join('|')}}`,
  'SHOW/SHO {PARAMETER|PARAMETERS|SPPARAMETER|SPPARAMETERS} [<parameter>]',
  `SHOW/SHO ${options('ERRORS')} [{${SHOW_ERRORS_OBJECT_TYPES.join('|')}} <object>]`,
  '{DESCRIBE/DESC} <object>',
  'CONNECT/CONN {<user>|<connect_string>}',
  'DISCONNECT/DISC',
  'EXIT [{SUCCESS|FAILURE|WARNING}]',
  'QUIT [{SUCCESS|FAILURE|WARNING}]',
  'HELP [INDEX]',
  'CLEAR {SCREEN|COLUMNS|BUFFER|SQL|TIMING}',
  'SPOOL {<file> [{CREATE|REPLACE|APPEND}]|OFF|OUT}',
  'PROMPT [<text>]',
  'HOST [<command>]',
  'ARCHIVE LOG LIST',
  'EXEC/EXECUTE <procedure>',
  'START <script>',
  'COLUMN/COL [<column> [ {FORMAT <format>|HEADING <heading>|JUSTIFY {LEFT|CENTER|RIGHT}|NOPRINT|PRINT|CLEAR|WRAPPED|TRUNCATED} ]*]',
  'DEFINE [<variable>]',
  'UNDEFINE <variable>',
  'VARIABLE/VAR [<variable> <datatype>]',
  'PRINT [<variable>]',
  'EDIT [<file>]',
  'STARTUP [ {NOMOUNT|MOUNT|OPEN|FORCE|RESTRICT} ]*',
  'SHUTDOWN [{NORMAL|IMMEDIATE|TRANSACTIONAL|ABORT}]',
  'RECOVER [AUTOMATIC] {DATABASE [UNTIL {CANCEL|TIME <time>|CHANGE <scn>}] [USING BACKUP CONTROLFILE]|TABLESPACE <tablespace>|DATAFILE <datafile_number>}',
];

export const SQLPLUS_SQL_TEMPLATES: readonly string[] = [
  'COMMIT',
  'ROLLBACK [TO [SAVEPOINT] <savepoint>]',
  'SAVEPOINT <savepoint>',
  'TRUNCATE TABLE <table>',
  'DROP TABLE <table> [CASCADE CONSTRAINTS] [PURGE]',
  'DROP VIEW <view>',
  'DROP INDEX <index>',
  'DROP SEQUENCE <sequence>',
  'DROP {USER <user>|ROLE <role>|TABLESPACE <tablespace>|DIRECTORY <directory>|PROFILE <profile>}',
  'DROP USER <user> CASCADE',
  'DROP {SYNONYM|PUBLIC SYNONYM} <synonym>',
  'CREATE [OR REPLACE] VIEW <new> AS SELECT',
  'CREATE TABLE <new> <columns>',
  'CREATE [UNIQUE] INDEX <new> ON <table> <index_columns>',
  'CREATE SEQUENCE <new> [ {START WITH <number>|INCREMENT BY <number>|MAXVALUE <number>|NOMAXVALUE|CYCLE|NOCYCLE|CACHE <number>|NOCACHE} ]*',
  'CREATE USER <new> IDENTIFIED BY <password> [ {DEFAULT TABLESPACE <tablespace>|TEMPORARY TABLESPACE <tablespace>|QUOTA UNLIMITED ON <tablespace>|PROFILE <profile>|ACCOUNT LOCK} ]*',
  'CREATE ROLE <new>',
  'CREATE [PUBLIC] SYNONYM <new> FOR <object>',
  'CREATE DIRECTORY <new> AS <path:quoted>',
  'ALTER USER <user> {IDENTIFIED BY <password>|ACCOUNT {LOCK|UNLOCK}|PASSWORD EXPIRE|DEFAULT TABLESPACE <tablespace>|TEMPORARY TABLESPACE <tablespace>|QUOTA UNLIMITED ON <tablespace>|PROFILE <profile>}',
  'ALTER TABLE <table> {ADD <definition>|DROP COLUMN <column>|MODIFY <definition>|RENAME TO <new>|MOVE}',
  'ALTER INDEX <index> {REBUILD|RENAME TO <new>}',
  'ALTER SESSION SET {CURRENT_SCHEMA = <user>|CONTAINER = <container>|TIME_ZONE = <time_zone:quoted>|NLS_DATE_FORMAT = <date_format:quoted>|<session_assignment>}',
  `ALTER SYSTEM {SWITCH LOGFILE|CHECKPOINT|FLUSH SHARED_POOL|FLUSH BUFFER_CACHE|ARCHIVE LOG CURRENT|SET <assignment> ${SCOPE}|RESET <parameter>}`,
  'ALTER DATABASE {OPEN [RESETLOGS]|MOUNT|ARCHIVELOG|NOARCHIVELOG|FLASHBACK {ON|OFF}|CLOSE|BACKUP CONTROLFILE TO <file:quoted>|DATAFILE <datafile_number> {ONLINE|OFFLINE|RESIZE <size>}|ADD LOGFILE|ADD STANDBY LOGFILE|FORCE LOGGING|NO FORCE LOGGING}',
  'ALTER TABLESPACE <tablespace> {ONLINE|OFFLINE|READ ONLY|READ WRITE|ADD DATAFILE <file:quoted> SIZE <size>|BEGIN BACKUP|END BACKUP}',
  'GRANT <privilege:phrase> [ON <object>] TO <grantee> [WITH {ADMIN|GRANT} OPTION]',
  'REVOKE <privilege:phrase> [ON <object>] FROM <grantee>',
  'EXPLAIN PLAN FOR SELECT',
  'FLASHBACK DATABASE TO [BEFORE] {SCN <scn>|TIMESTAMP <time>}',
];
