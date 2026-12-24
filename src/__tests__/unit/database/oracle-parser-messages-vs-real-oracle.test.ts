/**
 * Syntax error wording on Oracle 19.3 (docker, captures p73 and p75 to p81). The file used to pin the texts of Oracle Free 23.26.4 (ORA-03048, ORA-03049, `ORA-02000: missing AND keyword`, `SELECT keyword missing`),
 * codes that 19.3 does not print, while the simulator announces 19.3. Measured there: a stray word after a complete clause is ORA-00933; a condition without a comparison is ORA-00920 under the word that follows it;
 * BETWEEN without AND is ORA-00905; a user name that is missing or reserved is ORA-01935, a role name ORA-01937 in CREATE and ORA-01935 in DROP; GRANT without TO is ORA-00905, REVOKE FROM is ORA-00990; LIMIT and a
 * lone FETCH are table aliases; ALTER USER without option is ORA-02157, AUDIT alone ORA-00956, a grantee list ending with a comma ORA-00987.
 * JOIN, INNER, LEFT, NATURAL… are aliases too when no join follows; an unterminated quote is ORA-01756 under a bare `ERROR:`; ALTER SYSTEM FLUSH lists its targets in ORA-02000 (caret in column 1), empties the
 * cache for BUFFER_POOL DEFAULT or ALL, and FLUSH REDO is ORA-16445 on an open database, ORA-16474 for a standby no destination names.
 * V$SQL_MONITOR has the columns of 19.3 and only lists statements with the MONITOR hint or five seconds long (p81), not the whole cursor cache.
 * The reserved words CONNECT, PUBLIC and RESOURCE name existing roles: CREATE ROLE answers ORA-01921, CREATE USER ORA-01935 (measured on 19.3); the first three cases answered ORA-01937 before.
 * Discriminated on the commit before the change: 55 of 61 cases fall; the six that pass either way are the witness and five answers that were already right (NATURAL JOIN alone, FLUSH shared_pool, FLUSH passwordfile_metadata_cache,
 * INSERT VALUES / CASE WHEN, EXISTS / UPDATE / ALTER TABLE / MERGE): non-regression.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const screen = async (statement: string): Promise<string> => String(await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET LINESIZE 400\n${statement}\nEXIT\nEOF`));

const answer = async (statement: string): Promise<string> => {
  const out = await screen(statement);
  return /ORA-\d+: [^\n]*/.exec(out)?.[0] ?? out;
};

describe('syntax errors', () => {
  it('witness: a missing expression after WHERE', async () => {
    expect(await answer('select 1 from dual where;')).toBe('ORA-00936: missing expression');
  });
  it.each([
    ['select 1 from dual and 5=5', 19, 'ORA-00933: SQL command not properly ended'],
    ['select 1 from dual a b c', 21, 'ORA-00933: SQL command not properly ended'],
    ['select 1 from dual where (1=1))', 30, 'ORA-00933: SQL command not properly ended'],
    ['select 1 from dual where 1=1 where 2=2', 29, 'ORA-00933: SQL command not properly ended'],
    ['select 1 from dual limit 5', 25, 'ORA-00933: SQL command not properly ended'],
    ['select 1 from dual where a b', 27, 'ORA-00920: invalid relational operator'],
    ['select 1 from dual where dummy', 29, 'ORA-00920: invalid relational operator'],
    ['select 1 from dual where (dummy)', 31, 'ORA-00920: invalid relational operator'],
    ['select 1 from dual where dummy and 1=1', 31, 'ORA-00920: invalid relational operator'],
    ['select 1 from dual having x y', 28, 'ORA-00920: invalid relational operator'],
    ['select * from dual where 1 between 1', 35, 'ORA-00905: missing keyword'],
    ['select 1 from dual union', 23, 'ORA-00928: missing SELECT keyword'],
    ['select case when then 1 end from dual', 17, 'ORA-00936: missing expression'],
    ['CREATE USER WHERE id = 1', 12, 'ORA-01935: missing user or role name'],
    ['CREATE USER', 10, 'ORA-01935: missing user or role name'],
    ['DROP USER WHERE', 10, 'ORA-01935: missing user or role name'],
    ['CREATE ROLE select', 12, 'ORA-01937: missing or invalid role name'],
    ['CREATE ROLE 123role', 12, 'ORA-01937: missing or invalid role name'],
    ['create role connect', 12, "ORA-01921: role name 'CONNECT' conflicts with another user or role name"],
    ['create role public', 12, "ORA-01921: role name 'PUBLIC' conflicts with another user or role name"],
    ['create role resource', 12, "ORA-01921: role name 'RESOURCE' conflicts with another user or role name"],
    ['create user public identified by x', 12, 'ORA-01935: missing user or role name'],
    ['create user connect identified by x', 12, 'ORA-01935: missing user or role name'],
    ['DROP ROLE', 8, 'ORA-01935: missing user or role name'],
    ['GRANT CREATE SESSION', 19, 'ORA-00905: missing keyword'],
    ['REVOKE FROM alice', 7, 'ORA-00990: missing or invalid privilege'],
    ['alter user system', 16, 'ORA-02157: no options specified for ALTER USER'],
    ['audit', 4, 'ORA-00956: missing or invalid auditing option'],
    ['grant create session to system,', 30, 'ORA-00987: missing or invalid username(s)'],
    ['select 1 from dual where 1=1 or or 2=2', 32, 'ORA-00936: missing expression'],
    ['select 1 +* 2 from dual', 10, 'ORA-00936: missing expression'],
    ['with as (select 1 from dual) select * from dual', 5, 'ORA-00903: invalid table name'],
    ['select 1 from dual natural join', 30, 'ORA-00903: invalid table name'],
    ['select * from dual where dummy in', 32, 'ORA-00936: missing expression'],
    ['select * from dual where dummy is', 32, 'ORA-00908: missing NULL keyword'],
    ['alter system flush', 0, 'ORA-02000: missing SHARED_POOL/BUFFER_POOL/FLASH_CACHE/BUFFER_CACHE/GLOBAL CONTEXT/PASSWORDFILE_METADATA_CACHE keyword'],
    ['alter system flush sql_monitor', 0, 'ORA-02000: missing SHARED_POOL/BUFFER_POOL/FLASH_CACHE/BUFFER_CACHE/GLOBAL CONTEXT/PASSWORDFILE_METADATA_CACHE keyword'],
    ['alter system flush buffer_pool', 0, 'ORA-02000: missing DEFAULT/KEEP/RECYCLE/POOL_2K/POOL_4K/POOL_8K/POOL_16K/POOL_32K/ALL keyword'],
    ['alter system flush global', 24, 'ORA-00921: unexpected end of SQL command'],
    ['alter system flush buffer_cache zz', 32, 'ORA-00933: SQL command not properly ended'],
    ['alter system flush redo', 22, 'ORA-00946: missing TO keyword'],
    ['alter system flush redo to', 25, 'ORA-00921: unexpected end of SQL command'],
    ['alter system flush redo to x zz', 29, 'ORA-00922: missing or invalid option'],
    ['alter system flush redo to x', 0, 'ORA-16445: Database has to be mounted and cannot be open'],
    ['alter system zz', 13, 'ORA-02065: illegal option for ALTER SYSTEM'],
    ['alter system', 11, 'ORA-00921: unexpected end of SQL command'],
    ['alter session zz', 14, 'ORA-00922: missing or invalid option'],
    ['alter session set', 0, 'ORA-00922: missing or invalid option'],
    ['alter session set nls_date_format', 32, 'ORA-00927: missing equal sign'],
  ])('%s is marked at %i: %s', async (statement, caret, message) => {
    expect(await screen(`${statement};`)).toContain(`${statement}\n${' '.repeat(caret)}*\nERROR at line 1:\n${message}\n`);
  });
  it.each(['fetch', 'join', 'natural', 'inner', 'left'])('a lone %s is a table alias', async (word) => {
    expect((await screen(`select 7 from dual ${word};`)).trim()).toMatch(/7\n-+\n\s+7$/);
  });
  it('an unterminated quote is ORA-01756 without the statement', async () => {
    expect((await screen("select 'abc from dual;")).trim()).toBe('ERROR:\nORA-01756: quoted string not properly terminated');
  });
  it.each(['shared_pool', 'buffer_cache global', 'global context', 'flash_cache local', 'buffer_pool all', 'passwordfile_metadata_cache'])('ALTER SYSTEM FLUSH %s is accepted', async (target) => {
    expect((await screen(`alter system flush ${target};`)).trim()).toBe('System altered.');
  });
  it('V$SQL_MONITOR keeps the statements that ask for it, not the whole cache', async () => {
    const seen = await screen("select /* plain81 */ count(*) from dba_objects;\nselect /*+ MONITOR */ /* mon81 */ count(*) from dba_objects;\nselect /*+ NO_MONITOR */ /* nomon81 */ count(*) from dba_objects;\nselect status || '|' || sql_text line from v$sql_monitor;");
    expect(seen.match(/^\S.*\|.*$/gm)).toEqual(['DONE (ALL ROWS)|select /*+ MONITOR */ /* mon81 */ count(*) from dba_objects']);
  });
  it('FLUSH REDO on a mounted database names a standby of LOG_ARCHIVE_DEST_n, in ARCHIVELOG mode', async () => {
    const mounted = (mode: string) => screen(`shutdown immediate\nstartup mount\nalter database ${mode};\nalter system flush redo to x;`);
    expect(await mounted('archivelog')).toContain('ORA-16474: target_db_name not found in the LOG_ARCHIVE_DEST_n parameter');
    expect(await mounted('noarchivelog')).toContain('ORA-00258: manual archiving in NOARCHIVELOG mode must identify log');
  });
  it('INSERT ... VALUES alone, CASE WHEN THEN', async () => {
    expect(await answer('insert into dual values;')).toBe('ORA-00936: missing expression');
    expect(await answer('select case when then 1 end from dual;')).toBe('ORA-00936: missing expression');
  });
  it('EXISTS without a parenthesis, UPDATE SET without =, ALTER TABLE ADD alone, MERGE USING alone', async () => {
    expect(await answer('select 1 from dual where exists;')).toBe('ORA-00906: missing left parenthesis');
    expect(await answer('update dual set dummy;')).toBe('ORA-00927: missing equal sign');
    expect(await answer('alter table dual add;')).toBe('ORA-00904: : invalid identifier');
    expect(await answer('merge into t using;')).toBe('ORA-00903: invalid table name');
  });
});
