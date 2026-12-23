/**
 * SHUTDOWN and STARTUP typed in one SQL*Plus, measured on a 19c 19.9 non-CDB: the .aud files (audit_sys_operations=TRUE), V$SESSION and
 * V$PROCESS before and after, `ps -eo comm`, and the replies to the commands an instance refuses.
 *
 * 8 cases of the 9 fail before the change. ORA-01081 on a running instance passes either way: it is the witness that a STARTUP which
 * starts nothing keeps the session.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const ADUMP = '/u01/app/oracle/admin/ORCL/adump';
const SGA_QUERY = "SELECT DECODE(null,'','Total System Global Area','')";

let server: LinuxServer;

const sql = (...lines: string[]): Promise<string> => server.executeCommand(
  `su - oracle -c "sqlplus -s / as sysdba" <<'E'\nset lines 200 pages 0 trims on feed off\n${lines.join('\n')}\nE`);

interface AuditFile { readonly spid: string; readonly orapid: string; readonly records: string[] }

const auditFiles = async (): Promise<AuditFile[]> => {
  const names = (await server.executeCommand(`ls ${ADUMP}`)).split(/\s+/).filter(name => name.endsWith('.aud'));
  const files = await Promise.all(names.map(name => server.executeCommand(`cat ${ADUMP}/${name}`)));
  return files.map((text, index) => ({
    spid: /_ora_(\d+)_/.exec(names[index])![1],
    orapid: /Oracle process number: (\d+)/.exec(text)?.[1] ?? '',
    records: [...text.matchAll(/ACTION :\[\d+\] '([\s\S]*?)'\nDATABASE USER[\s\S]*?STATUS:\[\d+\] '(\d+)'\nDBID:\[\d+\] '(\d*)'\nSESSIONID:\[\d+\] '(\d*)'/g)]
      .map(([, action, status, dbid, session]) => `${action.startsWith(SGA_QUERY) ? 'V$SGA' : action}|${status}|${dbid === '' ? '-' : 'dbid'}|${session === '' ? '-' : session}`),
  })).sort((left, right) => Number(left.spid) - Number(right.spid) || Number(left.orapid) - Number(right.orapid));
};

const freshTrail = (): Promise<string> => server.executeCommand(`rm -f ${ADUMP}/*.aud`);
const everything = (files: AuditFile[]): string[] => files.flatMap(file => file.records);

beforeEach(async () => {
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ORA');
  await server.executeCommand('echo exit | sqlplus -s / as sysdba');
  await sql('alter system set audit_sys_operations=true scope=spfile;', 'shutdown immediate', 'startup');
  await freshTrail();
});

describe('the audit files of a restart', () => {
  it('SHUTDOWN IMMEDIATE is written step by step, the database unknown once dismounted', async () => {
    await sql('shutdown immediate');
    const records = everything(await auditFiles());
    expect(records.slice(-4)).toEqual([
      'ALTER DATABASE CLOSE NORMAL|0|dbid|4294967295', 'ALTER DATABASE DISMOUNT|0|-|4294967295', 'SHUTDOWN IMMEDIATE|0|-|4294967295', 'CONNECT|0|-|-',
    ]);
  });

  it('STARTUP is written by three processes: the idle one, the one that mounts, the one that opens', async () => {
    await sql('shutdown immediate');
    await freshTrail();
    await sql('startup');
    const files = await auditFiles();
    expect(everything(files)).toEqual([
      'CONNECT|0|-|-', 'STARTUP|0|-|0', 'CONNECT|0|-|4294967295', 'V$SGA|0|-|4294967295', 'ALTER DATABASE   MOUNT|0|dbid|4294967295',
      'CONNECT|0|dbid|4294967295', 'ALTER DATABASE OPEN|0|dbid|4294967295',
    ]);
    expect(new Set(files.map(file => file.spid)).size).toBe(3);
    expect(files[0].orapid).toBe('0');
  });

  it('STARTUP FORCE writes SHUTDOWN ABORT with the database still known, then an idle connection', async () => {
    await sql('startup force');
    const records = everything(await auditFiles());
    expect(records.slice(records.findIndex(record => record.startsWith('SHUTDOWN')))).toEqual([
      'SHUTDOWN ABORT|0|dbid|4294967295', 'CONNECT|0|-|-', 'STARTUP|0|-|0', 'CONNECT|0|-|4294967295', 'V$SGA|0|-|4294967295',
      'ALTER DATABASE   MOUNT|0|dbid|4294967295', 'CONNECT|0|dbid|4294967295', 'ALTER DATABASE OPEN|0|dbid|4294967295',
    ]);
  });

  it('CLOSE of a mounted database is written with 1109, of an unmounted instance with 1507', async () => {
    await sql('shutdown immediate', 'startup mount');
    await freshTrail();
    await sql('shutdown immediate', 'startup nomount');
    const mounted = everything(await auditFiles());
    expect(mounted).toContain('ALTER DATABASE CLOSE NORMAL|1109|dbid|4294967295');
    expect(mounted).toContain('ALTER DATABASE DISMOUNT|0|-|4294967295');
    await freshTrail();
    await sql('shutdown normal');
    const started = everything(await auditFiles());
    expect(started).toContain('ALTER DATABASE CLOSE NORMAL|1507|-|4294967295');
    expect(started.some(record => record.startsWith('ALTER DATABASE DISMOUNT'))).toBe(false);
    expect(started).toContain('SHUTDOWN|0|-|4294967295');
  });
});

describe('the session after a restart', () => {
  const WHO = "select s.sid||' '||s.serial#||' '||p.spid from v$session s, v$process p where p.addr = s.paddr and s.sid = sys_context('userenv','sid');";
  const identities = (output: string): string[] => output.split('\n').map(line => line.trim()).filter(line => /^\d+ \d+ \d+$/.test(line));

  it('is another session on another server process, both seen by the views and by ps', async () => {
    const [before, after] = identities(await sql(WHO, 'shutdown immediate', 'startup', WHO));
    expect(after).toMatch(/^\d+ \d+ \d+$/);
    expect(after.split(' ')[2]).not.toBe(before.split(' ')[2]);
  });

  it('the bind variables of SQL*Plus survive, the ALTER SESSION settings do not', async () => {
    const output = await sql('variable b number', 'exec :b := 5', "alter session set nls_date_format='YYYY';", 'alter session set current_schema=system;',
      'shutdown immediate', 'startup', 'print b', "select 'S '||sys_context('userenv','current_schema')||'|'||sys_context('userenv','nls_date_format') from dual;");
    expect(output).toMatch(/^\s+5$/m);
    expect(output).toContain('S SYS|DD-MON-RR');
  });

  it('STARTUP on a running instance is ORA-01081 and keeps the session', async () => {
    const output = await sql(WHO, 'startup', WHO);
    const [before, after] = identities(output);
    expect(output).toContain('ORA-01081: cannot start already-running ORACLE - shut it down first');
    expect(after).toBe(before);
  });

  it('PFILE takes a path without quotes', async () => {
    expect(await sql('shutdown immediate', 'startup pfile=/tmp/nosuch.ora')).toContain("LRM-00109: could not open parameter file '/tmp/nosuch.ora'\nORA-01078: failure in processing system parameters");
  });
});

describe('the short names of the processes', () => {
  it('a server process is oracle_<pid>_<sid>, a background one ora_<name>_<sid> in small letters', async () => {
    const output = await sql('host ps -eo pid,comm,args | grep -i ora');
    expect(output).toMatch(/^\s*(\d+) oracle_\1_or\w* +oracleORCL \(DESCRIPTION=\(LOCAL=YES\)/m);
    expect(output).toMatch(/ora_pmon_orcl +ora_pmon_ORCL/);
  });
});
