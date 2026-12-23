/**
 * SQL*Loader (`sqlldr`) measured against the Oracle 19c Utilities guide (command-line parameters, control file
 * contents, field list, conventional and direct path loads; exit codes EX_SUCC 0 / EX_FAIL 1 / EX_WARN 2 / EX_FTL 3).
 * The log-file and message pages answer 404 from this environment: the log layout and the SQL*Loader-NNN numbers
 * other than the ones the pages quote are unsourced and only pinned loosely here.
 *
 * Measured before the change: no `sqlldr` command existed (command not found), so AUDIT DIRECT_PATH LOAD was accepted
 * and nothing could ever be recorded, and the unified DIRECT_LOAD component had no producer. 9 of the 10 cases fall before the change. The one that passes either way is
 * `does not record the rows of a direct path load as INSERT statements` (a count of zero, vacuous without sqlldr): it is guarded by
 * the witness `audit options unaffected by a conventional load`, which shows that the same lab does record an INSERT
 * when the load is conventional.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

let counter = 0;

function lab() {
  const srv = new LinuxServer('linux-server', `sl${++counter}`, 100, 100);
  const sh = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']).subShell;
  const sql = (text: string): string => sh.processLine(text).output.join('\n');
  sql('ALTER SESSION SET CURRENT_SCHEMA = system;');
  sql('CREATE TABLE emp (id NUMBER NOT NULL, name VARCHAR2(20), hired DATE);');
  sql('COMMIT;');
  sql('CREATE USER loader IDENTIFIED BY loader;');
  sql('GRANT CREATE SESSION, INSERT ANY TABLE, SELECT ANY TABLE, DELETE ANY TABLE TO loader;');
  const write = (path: string, content: string) => srv.writeFileFromEditor(path, content);
  const read = (path: string) => srv.readFileForEditor(path);
  const sqlldr = async (args: string): Promise<{ output: string; exitCode: number }> => {
    const result = await srv.executeCommand(`sqlldr ${args}; echo "rc=$?"`);
    const match = /rc=(\d+)\s*$/.exec(result);
    return { output: result.replace(/rc=\d+\s*$/, ''), exitCode: Number(match?.[1] ?? -1) };
  };
  return { srv, sql, write, read, sqlldr };
}

const CONTROL = `LOAD DATA
INFILE '/tmp/emp.dat'
BADFILE '/tmp/emp.bad'
APPEND
INTO TABLE system.emp
FIELDS TERMINATED BY ',' OPTIONALLY ENCLOSED BY '"'
TRAILING NULLCOLS
(id, name)
`;

describe('SQL*Loader', () => {
  it('loads a delimited data file into a table', async () => {
    const l = lab();
    l.write('/tmp/emp.ctl', CONTROL);
    l.write('/tmp/emp.dat', '1,"Smith, J"\n2,Jones\n3,\n');
    const run = await l.sqlldr('userid=system/oracle control=/tmp/emp.ctl log=/tmp/emp.log');
    expect(run.output).toContain('3 Rows successfully loaded.');
    expect(run.exitCode).toBe(0);
    expect(l.sql('SELECT COUNT(*) FROM emp;')).toMatch(/\n\s+3\s*$/);
    expect(l.sql("SELECT name FROM emp WHERE id = 1;")).toContain('Smith, J');
    expect(l.read('/tmp/emp.log')).toContain('Control File:');
  });

  it('rejects the records the database refuses, writes the bad file and exits with the warning status', async () => {
    const l = lab();
    l.write('/tmp/emp.ctl', CONTROL);
    l.write('/tmp/emp.dat', '1,A\nxx,B\n,C\n');
    const run = await l.sqlldr('userid=system/oracle control=/tmp/emp.ctl log=/tmp/emp.log bad=/tmp/emp.bad');
    expect(run.output).toContain('1 Row successfully loaded.');
    expect(run.output).toContain('2 Rows not loaded due to data errors.');
    expect(run.exitCode).toBe(2);
    expect(l.read('/tmp/emp.bad')).toBe('xx,B\n,C\n');
    expect(l.read('/tmp/emp.log')).toContain('ORA-01722');
    expect(l.read('/tmp/emp.log')).toContain('ORA-01400');
  });

  it('reads fixed positions and BEGINDATA', async () => {
    const l = lab();
    l.write('/tmp/p.ctl', `LOAD DATA\nINFILE *\nINTO TABLE system.emp\n(id POSITION(1:3) INTEGER EXTERNAL, name POSITION(5:12) CHAR)\nBEGINDATA\n101 Alice\n102 Bob\n`);
    const run = await l.sqlldr('userid=system/oracle control=/tmp/p.ctl log=/tmp/p.log');
    expect(run.output).toContain('2 Rows successfully loaded.');
    expect(l.sql('SELECT name FROM emp WHERE id = 102;')).toContain('Bob');
  });

  it('honours INSERT on a non empty table, TRUNCATE and WHEN', async () => {
    const l = lab();
    l.sql("INSERT INTO emp (id) VALUES (9);");
    l.sql('COMMIT;');
    l.write('/tmp/i.ctl', CONTROL.replace('APPEND', 'INSERT'));
    l.write('/tmp/emp.dat', '1,A\n');
    const refused = await l.sqlldr('userid=system/oracle control=/tmp/i.ctl log=/tmp/i.log');
    expect(refused.output).toContain('SQL*Loader-601');
    expect(refused.exitCode).toBe(1);
    l.write('/tmp/t.ctl', CONTROL.replace('APPEND', 'TRUNCATE'));
    await l.sqlldr('userid=system/oracle control=/tmp/t.ctl log=/tmp/t.log');
    expect(l.sql('SELECT COUNT(*) FROM emp;')).toMatch(/\n\s+1\s*$/);
    expect(l.sql('SELECT COUNT(*) FROM emp WHERE id = 9;')).toContain('0');
    l.write('/tmp/w.ctl', `LOAD DATA\nINFILE *\nAPPEND\nINTO TABLE system.emp WHEN (1:1) = 'A'\nFIELDS TERMINATED BY ','\n(tag FILLER, id)\nBEGINDATA\nA,5\nB,6\n`);
    const when = await l.sqlldr('userid=system/oracle control=/tmp/w.ctl log=/tmp/w.log');
    expect(when.output).toContain('1 Row successfully loaded.');
    expect(when.output).toContain('1 Row not loaded because all WHEN clauses were failed.');
  });

  it('refuses a bad control file, a missing control file and a bad password with the documented exit statuses', async () => {
    const l = lab();
    l.write('/tmp/bad.ctl', 'GARBAGE');
    expect((await l.sqlldr('userid=system/oracle control=/tmp/bad.ctl')).exitCode).toBe(1);
    const missing = await l.sqlldr('userid=system/oracle control=/tmp/none.ctl');
    expect(missing.output).toContain('SQL*Loader-500');
    expect(missing.exitCode).toBe(3);
    l.write('/tmp/emp.ctl', CONTROL);
    const denied = await l.sqlldr('userid=loader/wrong control=/tmp/emp.ctl');
    expect(denied.output).toContain('ORA-01017');
    expect(denied.exitCode).toBe(3);
  });

  it('prints the usage when called with no argument', async () => {
    const l = lab();
    expect((await l.sqlldr('')).output).toContain('Usage: SQLLDR keyword=value');
  });
});

describe('AUDIT DIRECT_PATH LOAD', () => {
  async function audited(auditSql: string, args: string) {
    const l = lab();
    l.write('/tmp/emp.ctl', CONTROL);
    l.write('/tmp/emp.dat', '1,A\n2,B\n');
    l.sql(auditSql);
    await l.sqlldr(args);
    return l;
  }

  it('records a direct path load, and only a direct path load', async () => {
    const direct = await audited('AUDIT DIRECT_PATH LOAD;', 'userid=loader/loader control=/tmp/emp.ctl log=/tmp/emp.log direct=true');
    expect(direct.sql("SELECT COUNT(*) FROM dba_audit_trail WHERE username = 'LOADER' AND action_name = 'DIRECT PATH LOAD';")).toMatch(/\n\s+1\s*$/);
    const conventional = await audited('AUDIT DIRECT_PATH LOAD;', 'userid=loader/loader control=/tmp/emp.ctl log=/tmp/emp.log');
    expect(conventional.sql("SELECT COUNT(*) FROM dba_audit_trail WHERE action_name = 'DIRECT PATH LOAD';")).toContain('0');
  });

  it('does not record the rows of a direct path load as INSERT statements', async () => {
    const direct = await audited('AUDIT INSERT TABLE;', 'userid=loader/loader control=/tmp/emp.ctl log=/tmp/emp.log direct=true');
    expect(direct.sql("SELECT COUNT(*) FROM dba_audit_trail WHERE username = 'LOADER' AND action_name = 'INSERT';")).toContain('0');
  });

  it('audit options unaffected by a conventional load (witness)', async () => {
    const conventional = await audited('AUDIT INSERT TABLE;', 'userid=loader/loader control=/tmp/emp.ctl log=/tmp/emp.log');
    expect(conventional.sql("SELECT COUNT(*) FROM dba_audit_trail WHERE username = 'LOADER' AND action_name = 'INSERT';")).toMatch(/\n\s+[1-9]\d*\s*$/);
  });

  it('feeds the unified DIRECT_LOAD component with the number of columns loaded', async () => {
    const l = lab();
    l.write('/tmp/emp.ctl', CONTROL);
    l.write('/tmp/emp.dat', '1,A\n');
    l.sql('CREATE AUDIT POLICY dl_pol ACTIONS COMPONENT = DIRECT_LOAD LOAD;');
    l.sql('AUDIT POLICY dl_pol;');
    await l.sqlldr('userid=loader/loader control=/tmp/emp.ctl log=/tmp/emp.log direct=true');
    const rows = l.sql("SELECT direct_path_num_columns_loaded FROM unified_audit_trail WHERE audit_type = 'Direct path API' AND action_name = 'LOAD';");
    expect(rows).toContain('2');
  });
});
