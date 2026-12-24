/**
 * AUDIT_SYSLOG_LEVEL and UNIFIED_AUDIT_SYSTEMLOG, measured on a 19c 19.9 non-CDB with a datagram socket listening on /dev/log and the
 * same scripts typed in SQL*Plus; the texts, the LENGTH and the split of a long ACTION are those of the captured datagrams.
 * AUDITABLE_SYSTEM_ACTIONS and the names CREATE AUDIT POLICY accepts come from the same database.
 *
 * 10 of the 11 cases fail before the change. The case that passes either way is the witness that the .aud files are written and syslog
 * stays empty while the parameter is not set.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const SYS = '/ as sysdba';
const ADUMP = '/u01/app/oracle/admin/ORCL/adump';

let server: LinuxServer;

const sql = (logon: string, ...lines: string[]): Promise<string> => server.executeCommand(
  `su - oracle -c "sqlplus -s ${logon}" <<'E'\nset lines 200 pages 0 trims on feed off\n${lines.join('\n')}\nE`);

const restartWith = (...settings: string[]): Promise<string> =>
  sql(SYS, ...settings.map(setting => `alter system set ${setting} scope=spfile;`), 'shutdown immediate', 'startup');

const syslog = async (pattern: string): Promise<string[]> =>
  (await server.executeCommand(`grep -a '${pattern}' /var/log/syslog`)).split('\n').filter(line => line !== '');

const messages = async (pattern: string): Promise<string[]> => (await syslog(pattern)).map(line => line.replace(/^.*?\]: /, ''));

const bodyLength = (message: string): number => message.replace(/^LENGTH ?: ['"]\d+['"] /, '').length;
const announced = (message: string): number => Number(/^LENGTH ?: ['"](\d+)/.exec(message)![1]);

beforeEach(async () => {
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ORA');
  await server.executeCommand('echo exit | sqlplus -s / as sysdba');
});

describe('AUDIT_SYSLOG_LEVEL', () => {
  it('nothing reaches syslog by default, the .aud files do', async () => {
    await sql(SYS, 'create user u8 identified by u8;');
    expect(await syslog('Oracle Audit')).toEqual([]);
    expect(await server.executeCommand(`cat ${ADUMP}/*.aud`)).toContain('create user u8 identified by *');
  });

  it('the operations of SYS go to syslog on one line, with the server process, and no longer to a file', async () => {
    await restartWith("audit_syslog_level='local1.warning'");
    await sql(SYS, 'create user u8 identified by u8;');
    const lines = await syslog('create user u8');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/ ORA Oracle Audit\[\d+\]: LENGTH : '\d+' ACTION :\[30\] 'create user u8 identified by \*' DATABASE USER:\[1\] '\/' PRIVILEGE :\[6\] 'SYSDBA' CLIENT USER:\[6\] 'oracle' CLIENT TERMINAL:\[\d+\] '[^']*' STATUS:\[1\] '0' DBID:\[\d+\] '\d+' SESSIONID:\[10\] '4294967295' USERHOST:\[3\] 'ORA' CLIENT ADDRESS:\[0\] '' ACTION NUMBER:\[2\] '51' ?$/);
    expect(await server.executeCommand(`cat ${ADUMP}/*.aud`)).not.toContain('create user u8');
  });

  it('LENGTH counts the body with its trailing space, and a long ACTION is split at 494 bytes', async () => {
    await restartWith("audit_syslog_level='local1.warning'");
    await sql(SYS, `select '${'x'.repeat(400)}' from dual;`);
    const parts = await messages('xxxxxxxxxx');
    expect(parts).toHaveLength(2);
    expect(announced(parts[0])).toBe(494);
    expect(parts[1]).toMatch(/^LENGTH : '\d{3}' ACTION :\[\d{3}\] 'x+' from dual' DATABASE USER/);
    expect(parts.map(part => /ACTION :\[(\d+)\] '(.*)' DATABASE USER/.exec(part)!).map(([, size, text]) => [Number(size) === text.length, text]).map(([exact]) => exact)).toEqual([true, true]);
    for (const part of parts) expect(announced(part) - bodyLength(part.trimEnd())).toBe(1);
  });

  it('AUDIT_TRAIL=OS sends the records of the AUDIT options too, LENGTH two above the body', async () => {
    await restartWith("audit_trail='OS'", "audit_syslog_level='local1.warning'");
    await sql(SYS, 'create user u9 identified by u9 quota unlimited on users;', 'grant create session, create table to u9;', 'audit session;', 'audit table by u9;');
    await sql('u9/u9', 'create table t (a number);');
    const records = await messages('USERID:\\[2\\] "U9"');
    expect(records.map(record => /ACTION:\[\d+\] "(\d+)"/.exec(record)![1])).toEqual(['100', '1', '101']);
    expect(records[1]).toMatch(/^LENGTH: "\d+" SESSIONID:\[\d+\] "\d+" ENTRYID:\[1\] "2" STATEMENT:\[\d+\] "\d+" USERID:\[2\] "U9" USERHOST:\[3\] "ORA" TERMINAL:\[\d+\] "[^"]*" ACTION:\[1\] "1" RETURNCODE:\[1\] "0" OBJ\$CREATOR:\[2\] "U9" OBJ\$NAME:\[1\] "T" OS\$USERID:\[6\] "oracle" DBID:\[\d+\] "\d+" PRIV\$USED:\[2\] "40" CURRENT_USER:\[2\] "U9"$/);
    for (const record of records) expect(announced(record) - bodyLength(record)).toBe(2);
  });

  it('a facility or a level syslog does not know is refused, by ALTER SYSTEM and by STARTUP', async () => {
    for (const value of ['foo.bar', 'local1', 'local8.info', 'authpriv.info', 'user.warn', 'user.error', '13']) {
      expect(await sql(SYS, `alter system set audit_syslog_level='${value}' scope=spfile;`))
        .toContain('*\nERROR at line 1:\nORA-32017: failure in updating SPFILE\nORA-32028: Syslog facility or level not recognized');
    }
    expect(await sql(SYS, "alter system set audit_syslog_level='local1.warning';")).toContain('ORA-02095: specified initialization parameter cannot be modified');
    await server.executeCommand("printf \"*.db_name='ORCL'\\n*.audit_syslog_level='foo.bar'\\n\" > /tmp/bad.ora");
    expect(await sql(SYS, 'shutdown abort', 'startup nomount pfile=/tmp/bad.ora')).toContain('ORA-32028: Syslog facility or level not recognized');
  });

  it('the value is kept in capitals by the spfile and by the instance', async () => {
    await restartWith("audit_syslog_level='Local1.Debug'");
    expect(await sql(SYS, "select value from v$spparameter where name = 'audit_syslog_level';", "select value from v$parameter where name = 'audit_syslog_level';"))
      .toMatch(/LOCAL1\.DEBUG\s+LOCAL1\.DEBUG/);
    expect((await syslog('Oracle Audit')).length).toBeGreaterThan(0);
  });
});

describe('UNIFIED_AUDIT_SYSTEMLOG', () => {
  it('every row of UNIFIED_AUDIT_TRAIL is sent with its numbers, and stays in the view', async () => {
    await restartWith("unified_audit_systemlog='local2.info'");
    await sql(SYS, 'create user u7 identified by u7;', 'create table u7.t (a number);', "exec dbms_session.set_identifier('me');", 'create audit policy pz actions select on u7.t, create table;', 'audit policy pz;');
    const sent = await syslog('Oracle Unified Audit');
    expect(sent[0]).toMatch(/ ORA Oracle Unified Audit\[\d+\]: LENGTH: '\d+' TYPE:"4" DBID:"\d+" SESID:"\d+" CLIENTID:"" ENTRYID:"1" STMTID:"\d+" DBUSER:"SYS" CURUSER:"SYS" ACTION:"51" RETCODE:"0" SCHEMA:"" OBJNAME:"U7" ?$/);
    expect(sent.slice(1).map(line => /CLIENTID:"(\w*)".* ACTION:"(\d+)" RETCODE:"0" SCHEMA:"(\w*)" OBJNAME:"(\w+)"/.exec(line)!.slice(1).join('|'))).toEqual(['|1|U7|T', 'me|229|SYS|PZ', 'me|30|SYS|PZ']);
    for (const message of await messages('Oracle Unified Audit')) expect(announced(message) - bodyLength(message.trimEnd())).toBe(1);
    expect(await sql(SYS, "select action_name||'|'||client_identifier from unified_audit_trail where client_identifier is not null order by entry_id;")).toMatch(/CREATE AUDIT POLICY\|me\s+AUDIT\|me/);
  });

  it('once a process has sent a unified record, its other records carry the same identity', async () => {
    await restartWith("unified_audit_systemlog='local3.notice'", "audit_syslog_level='user.info'");
    await sql(SYS, 'select 7 from dual;', 'create user u7 identified by u7;', 'select 8 from dual;');
    expect((await syslog('select 7 from dual'))[0]).toContain(' Oracle Audit[');
    expect((await syslog('select 8 from dual'))[0]).toContain(' Oracle Unified Audit[');
  });

  it('refuses the same values as AUDIT_SYSLOG_LEVEL', async () => {
    expect(await sql(SYS, "alter system set unified_audit_systemlog='foo.bar' scope=spfile;")).toContain('ORA-32017: failure in updating SPFILE\nORA-32028: Syslog facility or level not recognized');
  });
});

describe('the actions a unified policy names', () => {
  it('AUDITABLE_SYSTEM_ACTIONS holds the 261 rows of 19c with their numbers', async () => {
    expect((await sql(SYS, "select type||' '||component||' '||count(*) from auditable_system_actions group by type, component order by type;")).split('\n').map(line => line.trim()).filter(Boolean)).toEqual([
      '4 Standard 172', '6 XS 50', '7 Database Vault 13', '8 Label Security 18', '10 Datapump 3', '11 Direct path API 2', '13 Protocol 3',
    ]);
    expect(await sql(SYS, "select action from auditable_system_actions where component = 'Standard' and name = 'CREATE AUDIT POLICY';")).toContain('229');
    expect(await sql(SYS, "select action from auditable_system_actions where component = 'Label Security' and name = 'ENABLE POLICY';")).toContain('5');
  });

  it('an action of a component is ORA-00956 when the component does not have it, ORA-46373 when the component does not exist', async () => {
    expect(await sql(SYS, 'create audit policy pn actions component=datapump foo;')).toContain(`\n${' '.repeat(50)}*\nERROR at line 1:\nORA-00956: missing or invalid auditing option`);
    expect(await sql(SYS, 'create audit policy pn actions component=foo bar;')).toContain("\n*\nERROR at line 1:\nORA-46373: Audit policy 'PN' must have at least one audit option.");
    expect(await sql(SYS, 'create audit policy pn actions foo;')).toContain(`\n${' '.repeat(31)}*\nERROR at line 1:\nORA-46356: missing or invalid action audit option.`);
    expect(await sql(SYS, 'set feed on', 'create audit policy pn actions component=xs all;', 'create audit policy pm actions read directory, alter library;')).toMatch(/Audit policy created\.[\s\S]*Audit policy created\./);
  });
});
