/**
 * Measured on Oracle 19c EE 19.9 (container ora19, non-CDB), batteries b178/b179.
 * DBMS_ERRLOG.CREATE_ERROR_LOG builds ERR$_<table> (five ORA_ERR_ columns, then every
 * column as VARCHAR2(4000), RAW as RAW(2000); a CLOB is ORA-20069). INSERT ... LOG ERRORS
 * [INTO t] [(tag)] [REJECT LIMIT n|UNLIMITED] logs each failing row (autonomously: the log
 * rows survive the statement failure and a ROLLBACK) and raises the row's own error once
 * more than n rows failed; a failed INSERT ... SELECT leaves none of its rows behind.
 * 12 of 13 cases fail before the fix; the WITNESS (a plain insert) passes either way.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', ...lines);
const base = (...lines: string[]) => lab('create table e (id number primary key, v varchar2(5) not null, n number(3), r raw(4), dt date);', "exec dbms_errlog.create_error_log('E');", ...lines);

describe('19c DML error logging', () => {
  it('WITNESS: a plain insert works in the same lab', async () => {
    expect(await lab('create table e (id number);', 'insert into e values (1);')).toContain('1 row created.');
  });
  it('CREATE_ERROR_LOG builds the error table', async () => {
    const out = await base("select column_name || ' ' || data_type || ' ' || data_length from user_tab_columns where table_name = 'ERR$_E' order by column_id;");
    for (const line of ['ORA_ERR_NUMBER$ NUMBER 22', 'ORA_ERR_MESG$ VARCHAR2 2000', 'ORA_ERR_ROWID$ UROWID 4000', 'ORA_ERR_OPTYP$ VARCHAR2 2', 'ORA_ERR_TAG$ VARCHAR2 2000', 'ID VARCHAR2 4000', 'R RAW 2000', 'DT VARCHAR2 4000']) expect(out).toContain(line);
  });
  it('a second CREATE_ERROR_LOG is ORA-00955 with the package stack', async () => {
    const out = await base("exec dbms_errlog.create_error_log('E');");
    expect(out).toContain('ORA-00955: name is already used by an existing object');
    expect(out).toContain('ORA-06512: at "SYS.DBMS_ERRLOG", line 460');
  });
  it('a CLOB column is ORA-20069', async () => {
    const out = await lab('create table c (id number, c clob);', "exec dbms_errlog.create_error_log('C');");
    expect(out).toContain('ORA-20069: Unsupported column type(s) found: C');
  });
  it('failing rows are logged with number, message, tag and operation', async () => {
    const out = await base("insert into e values (1,'a',1,null,null);", "insert into e values (1,'b',2,null,null) log errors into err$_e ('t1') reject limit 5;", "insert into e values (2,null,2,null,null) log errors into err$_e ('t2') reject limit 5;", "insert into e values (3,'toolong',2,null,null) log errors reject limit 5;", "select ora_err_number$ || ora_err_optyp$ || '|' || ora_err_tag$ || '|' || id from err$_e order by 1;");
    expect(out).toContain('1I|t1|1');
    expect(out).toContain('1400I|t2|2');
    expect(out).toContain('12899I||3');
    expect(out).toContain('0 rows created.');
  });
  it('REJECT LIMIT 0 on an INSERT ... SELECT raises the row error and keeps nothing but the log', async () => {
    const out = await base("insert into e select 1, 'ok', 1, null, null from dual;", "insert into e select level + 10, case when level = 3 then null else 'ok' end, level, null, null from dual connect by level <= 5 log errors into err$_e ('sel') reject limit 0;", "select 'E' || count(*) from e;", "select 'L' || count(*) from err$_e;");
    expect(out).toContain('ORA-01400: cannot insert NULL into ("C##Z_T"."E"."V")');
    expect(out).toContain('E1');
    expect(out).toContain('L1');
  });
  it('REJECT LIMIT 1 tolerates one failure and raises on the second', async () => {
    const out = await base("insert into e select level + 20, case when mod(level,2)=0 then null else 'ok' end, level, null, null from dual connect by level <= 6 log errors into err$_e ('lim') reject limit 1;", "select 'E' || count(*) from e;", "select 'L' || count(*) from err$_e;");
    expect(out).toContain('ORA-01400');
    expect(out).toContain('E0');
    expect(out).toContain('L2');
  });
  it('logged rows survive a ROLLBACK', async () => {
    const out = await base("insert into e select level + 20, case when mod(level,2)=0 then null else 'ok' end, level, null, null from dual connect by level <= 6 log errors into err$_e ('lim') reject limit 1;", 'rollback;', "select 'L' || count(*) from err$_e;");
    expect(out).toContain('L2');
  });
  it('REJECT LIMIT UNLIMITED inserts the good rows', async () => {
    const out = await base("insert into e select level + 30, case when mod(level,2)=0 then null else 'ok' end, level, null, null from dual connect by level <= 6 log errors into err$_e ('unl') reject limit unlimited;", "select 'E' || count(*) from e;");
    expect(out).toContain('3 rows created.');
    expect(out).toContain('E3');
  });
  it('an unknown error table is ORA-00942 under its name', async () => {
    const out = await base("insert into e values (50,'a',1,null,null) log errors into nosuch reject limit 5;");
    expect(out).toContain('ORA-00942: table or view does not exist');
    const statement = "insert into e values (50,'a',1,null,null) log errors into nosuch reject limit 5";
    expect(out).toContain(`${statement}\n${' '.repeat(statement.indexOf('nosuch'))}*`);
  });
  it('a negative reject limit is ORA-30645', async () => {
    expect(await base("insert into e values (53,'a',1,null,null) log errors reject limit -1;")).toContain('ORA-30645: reject limit out of range');
  });
  it('a tag may be an expression', async () => {
    const out = await base("insert into e values (51,'a',1,null,null) log errors into err$_e ('a'||'b') reject limit 5;");
    expect(out).toContain('1 row created.');
  });
  it('a failed INSERT ... SELECT leaves none of its rows', async () => {
    const out = await lab('create table e (id number primary key, v varchar2(5) not null);', "insert into e select level, case when level = 3 then null else 'ok' end from dual connect by level <= 5;", "select 'E' || count(*) from e;");
    expect(out).toContain('ORA-01400');
    expect(out).toContain('E0');
  });
});
