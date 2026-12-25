/*
 * Probe - DESCRIBE of packages, procedures and functions in SQL*Plus, measured on Oracle Database 19.3 (container ora19, captures cag12 to cag20).
 * The table below holds, for each built-in package the simulator implements, the number of subprograms and the sha256 of the whole screen of the
 * real `desc sys.<package>`; the grants come from DBA_TAB_PRIVS and the synonyms from DBA_SYNONYMS.
 *
 * Measured before the change: ORA-04043 for every built-in package; the declared type printed instead of the one the dictionary holds (INTEGER for
 * NUMBER(38), PLS_INTEGER for BINARY_INTEGER, ROWTYPE and TYPE for anchored types, INTERVAL refused in a declaration); a standalone unit lost
 * the parameters whose type is anchored or qualified, and `b integer` was read `b IN teger`.
 *
 * Discrimination (the sources put back to the parent commit): the 33 cases other than the WITNESS (a name that does not exist, a qualified member)
 * fail.
 */
import { createHash } from 'node:crypto';
import { describe, it, expect, beforeAll } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const PACKAGES: ReadonlyArray<readonly [string, number, string]> = [
  ['DBMS_APPLICATION_INFO', 6, '7866672e865804fa'],
  ['DBMS_ASSERT', 9, '89620bf0fc968d2c'],
  ['DBMS_AUDIT_MGMT', 28, 'cf97e6d3c171e015'],
  ['DBMS_CRYPTO', 15, 'b31877789c857122'],
  ['DBMS_DATAPUMP_UTL', 8, '9fd02e25ced841ef'],
  ['DBMS_ERRLOG', 1, '7574f8000e04986d'],
  ['DBMS_FGA', 4, '9bb7cefb9931b360'],
  ['DBMS_LOB', 95, '3510148ba30b7269'],
  ['DBMS_LOCK', 9, '3965598898d8709c'],
  ['DBMS_METADATA', 98, '9432d059574fe8b0'],
  ['DBMS_MVIEW', 40, '332ac8d94c7f9ca9'],
  ['DBMS_NETWORK_ACL_ADMIN', 21, 'f964e156fc465db1'],
  ['DBMS_OUTPUT', 8, '250f0f8d5092a683'],
  ['DBMS_PRIVILEGE_CAPTURE', 7, 'eebb14fd3f74cef4'],
  ['DBMS_RANDOM', 11, '86cf4743d7f2f158'],
  ['DBMS_REDACT', 12, '90d5f5e4a1898105'],
  ['DBMS_RESOURCE_MANAGER', 39, '4b9513dc20fd1d96'],
  ['DBMS_RLS', 15, '6ed541a74a69a9cd'],
  ['DBMS_ROWID', 11, '4c92e2091fb1da9a'],
  ['DBMS_SCHEDULER', 136, 'fb3e385547b53426'],
  ['DBMS_SERVICE', 10, 'cbcf09ee0f400293'],
  ['DBMS_SESSION', 29, '96ddbe58e0ad112b'],
  ['DBMS_STATS', 185, 'b90cfb51973846d2'],
  ['DBMS_UTILITY', 44, '8aa2c45ff25b3021'],
  ['DBMS_WORKLOAD_REPOSITORY', 58, '72548be1b15d9ca1'],
  ['DBMS_XPLAN', 33, '89a35cd9765fe844'],
  ['UTL_ENCODE', 10, 'd006c4f726b7d275'],
  ['UTL_FILE', 23, 'ceeb61e412bd6146'],
  ['UTL_I18N', 28, '001c77e885cb7cfa'],
  ['UTL_RAW', 26, 'b8f1ff047f5b6e03'],
];

const DBMS_OUTPUT = `PROCEDURE DISABLE
PROCEDURE ENABLE
 Argument Name                  Type                    In/Out Default?
 ------------------------------ ----------------------- ------ --------
 BUFFER_SIZE                    NUMBER(38)              IN     DEFAULT
PROCEDURE GET_LINE
 Argument Name                  Type                    In/Out Default?
 ------------------------------ ----------------------- ------ --------
 LINE                           VARCHAR2                OUT
 STATUS                         NUMBER(38)              OUT
PROCEDURE GET_LINES
 Argument Name                  Type                    In/Out Default?
 ------------------------------ ----------------------- ------ --------
 LINES                          CHARARR                 OUT
 NUMLINES                       NUMBER(38)              IN/OUT
PROCEDURE GET_LINES
 Argument Name                  Type                    In/Out Default?
 ------------------------------ ----------------------- ------ --------
 LINES                          DBMSOUTPUT_LINESARRAY   OUT
 NUMLINES                       NUMBER(38)              IN/OUT
PROCEDURE NEW_LINE
PROCEDURE PUT
 Argument Name                  Type                    In/Out Default?
 ------------------------------ ----------------------- ------ --------
 A                              VARCHAR2                IN
PROCEDURE PUT_LINE
 Argument Name                  Type                    In/Out Default?
 ------------------------------ ----------------------- ------ --------
 A                              VARCHAR2                IN`;

const UNITS = `PROCEDURE Z
 Argument Name                  Type                    In/Out Default?
 ------------------------------ ----------------------- ------ --------
 A                              NUMBER(9,2)             IN
 B                              BINARY_INTEGER          IN
 C                              BINARY_INTEGER          IN
 D                              BINARY_INTEGER          IN
 E                              NUMBER(63)              IN
 F                              NUMBER(126)             IN
 G                              NUMBER(126)             IN
 H                              NUMBER(38)              IN
 I                              NUMBER(38)              IN
 J                              NUMBER(38)              IN
 K                              NUMBER(38)              IN
 L                              NUMBER(38)              IN
 M                              VARCHAR2                IN
 N                              CHAR                    IN
 O                              CHAR                    IN
 P                              NCHAR                   IN
 Q                              NVARCHAR2               IN
 R                              VARCHAR2                IN
 S                              LONG                    IN
 T                              RAW                     IN
 U                              LONG RAW                IN
 V                              ROWID                   IN
 W                              ROWID                   IN
 X                              TIMESTAMP               IN
 Y                              TIMESTAMP WITH LOCAL TIME ZONE IN
 Z                              INTERVAL DAY TO SECOND  IN
 AA                             INTERVAL YEAR TO MONTH  IN
 BB                             BINARY_FLOAT            IN
 CC                             BINARY FILE LOB         IN
 DD                             VARCHAR2(1)             IN
 EE                             XMLTYPE                 IN
 FF                             BINARY_DOUBLE           IN
 GG                             NCLOB                   IN
 HH                             ANYDATA                 IN
 II                             BINARY_FLOAT            IN
 JJ                             BINARY_INTEGER          IN
 KK                             BINARY_INTEGER          IN
 LL                             BINARY_INTEGER          IN
 MM                             ODCINUMBERLIST          IN
 NN                             T                       IN
 OO                             R                       IN

PROCEDURE c_agent.q1
 Argument Name                  Type                    In/Out Default?
 ------------------------------ ----------------------- ------ --------
 A                              BINARY_INTEGER          IN
 B                              NUMBER(38)              OUT
 C                              VARCHAR2(1)             IN
 D                              BOOLEAN                 IN
 E                              TY                      IN/OUT
 F                              TL                      IN
 G                              DUAL                    IN

FUNCTION C_AGENT.Q2 RETURNS NUMBER(38)
 Argument Name                  Type                    In/Out Default?
 ------------------------------ ----------------------- ------ --------
 A                              BINARY_INTEGER          IN
 B                              NUMBER(38)              IN

FUNCTION c_agent.q3 RETURNS TY

FUNCTION c_agent.q4 RETURNS DUAL`;

let server: LinuxServer;
const sqlplus = async (script: string): Promise<string> =>
  (await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset tab off linesize 80\n${script}\nEOF`)).split('\n').map(line => line.trimEnd()).join('\n').trim();

beforeAll(() => {
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'DB');
});

describe('DESCRIBE prints the subprograms of a package as 19c does', () => {
  it('prints DBMS_OUTPUT through its public synonym', async () => {
    expect(await sqlplus('desc dbms_output')).toBe(DBMS_OUTPUT);
  });

  it.each(PACKAGES)('prints the subprograms of %s', async (name, count, digest) => {
    const screen = await sqlplus(`desc sys.${name.toLowerCase()}`);
    expect(screen.match(/^(PROCEDURE|FUNCTION) /gm)).toHaveLength(count);
    expect(createHash('sha256').update(screen).digest('hex').slice(0, 16)).toBe(digest);
  });

  it('prints the type the dictionary holds, not the one that was declared', async () => {
    await sqlplus(`create user c_agent identified by c_agent;
create or replace package c_agent.p1 is
 subtype money is number(9,2);
 type t is table of number index by pls_integer;
 type r is record (a number, b varchar2(10));
 procedure z(a money, b natural, c positive, d simple_integer, e real, f float, g double precision, h smallint, i int, j dec, k decimal, l numeric, m string, n character, o char, p nchar, q nvarchar2, r varchar, s long, t raw, u long raw, v rowid, w urowid, x timestamp, y timestamp with local time zone, z interval day to second, aa interval year to month, bb binary_float, cc bfile, dd dual.dummy%type, ee xmltype, ff binary_double, gg nclob, hh sys.anydata, ii simple_float, jj signtype, kk positiven, ll binary_integer, mm sys.odcinumberlist, nn t, oo c_agent.p1.r);
end;
/
create type c_agent.ty as object (a number);
/
create type c_agent.tl as table of number;
/
create procedure c_agent.q1(a pls_integer, b out integer, c dual.dummy%type, d boolean, e in out nocopy c_agent.ty, f c_agent.tl, g dual%rowtype) is begin null; end;
/
create function c_agent.q2(a pls_integer, b integer) return integer is begin return 1; end;
/
create function c_agent.q3 return c_agent.ty is begin return null; end;
/
create function c_agent.q4 return dual%rowtype is begin return null; end;
/`);
    expect(await sqlplus('desc c_agent.p1\ndesc c_agent.q1\ndesc C_AGENT.Q2\ndesc c_agent.q3\ndesc c_agent.q4')).toBe(UNITS);
  });

  it('hides a package the user may not execute, or that has no synonym', async () => {
    const screen = await sqlplus(`create user u1 identified by u1;
grant create session to u1;
create user u2 identified by u2;
grant dba to u2;
connect u1/u1
prompt ==
desc dbms_lock
desc sys.dbms_errlog
connect u2/u2
prompt ==
desc dbms_datapump_utl
desc dbms_lock`);
    const [, plain, administrator] = screen.split('==\n');
    expect(plain).toMatch(/^ERROR:\nORA-04043: object "SYS"\."DBMS_LOCK" does not exist\n+PROCEDURE CREATE_ERROR_LOG\n/);
    expect(administrator).toMatch(/^ERROR:\nORA-04043: object dbms_datapump_utl does not exist\n+PROCEDURE ALLOCATE_UNIQUE\n/);
  });

  it('WITNESS: refuses a name that does not exist and a member of a package', async () => {
    expect(await sqlplus('desc nope')).toBe('ERROR:\nORA-04043: object nope does not exist');
    expect(await sqlplus('desc dbms_output.put_line')).toBe('ERROR:\nORA-04043: object dbms_output.put_line does not exist');
    expect(await sqlplus('desc sys.dbms_output.put_line')).toBe('Usage: DESCRIBE [schema.]object[@db_link]');
  });
});
