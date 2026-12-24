/**
 * The operating system audit trail as 19c writes it, measured on ora19x (19.9.1, non-CDB ORCLCDB) with
 * `audit_sys_operations=TRUE` and `audit_trail` set to DB then OS; the captures are kept beside the measurement scripts.
 *
 * One file per dedicated server process, `<audit_file_dest>/<INSTANCE>_ora_<spid>_<YYYYMMDDHHMMSS><microseconds><6 random
 * digits>.aud`, whose spid is V$PROCESS.SPID. Its header is the one a trace file carries: `Audit file <path>`, the release
 * banner, `Build label:`, `ORACLE_HOME:`, the uname fields separated by a tab, `Instance name:`, `Redo thread mounted by
 * this instance: 1`, `Oracle process number: <V$PROCESS.PID>`, `Unix process pid: <spid>, image: oracle@<host>` followed by
 * ` (TNS V1-V3)` for a bequeath server and by nothing for a server the listener spawned.
 *
 * A record starts with `%a %b %d %T %Y +00:00` and `LENGTH`, the byte count of its lines, each with its newline, plus one.
 * An administrative session writes the SYS format, `LABEL:[n] 'value'` one per line: `CONNECT` (ACTION NUMBER 100) for
 * SYSDBA, SYSOPER, SYSBACKUP, SYSDG and SYSKM alike, `DATABASE USER '/'` for an OS-authenticated bequeath connection and the
 * typed name over TCP, `CLIENT ADDRESS` empty on bequeath and `(ADDRESS=(PROTOCOL=tcp)(HOST=..)(PORT=..))` over TCP; then
 * every top-level statement, ACTION being the text as sent (no `;`) and ACTION NUMBER its AUDIT_ACTIONS code. A refused
 * TCP administrative login writes `PRIVILEGE NONE` and `STATUS 1017`. Under `audit_trail=OS` an ordinary session writes the
 * standard format, one line of `KEY:[n] "value"`: LOGON with `COMMENT$TEXT "Authenticated by: DATABASE;AUTHENTICATED
 * IDENTITY: <user>"` (plus `; Client address: ...` over TCP), `PRIV$USED 5` when it succeeds, a SESSIONID taken from the
 * audit sequence even when it fails, and a LOGOFF line carrying LOGOFF$PREAD/LREAD/LWRITE/DEAD and SESSIONCPU.
 *
 * A local `/ as sysdba` (SYSOPER, SYSBACKUP alike) by an OS user of oinstall outside dba is refused with ORA-01017, whether a password
 * file exists or not and with remote_login_passwordfile EXCLUSIVE or NONE; its server process writes a full header and a CONNECT
 * record with `DATABASE USER '/'`, `PRIVILEGE 'NONE'`, the OS user and `STATUS '1017'`; DBA_AUDIT_TRAIL keeps nothing of it, even
 * under AUDIT SESSION, and UNIFIED_AUDIT_TRAIL keeps an ORA_LOGON_FAILURES row whose DBUSERNAME is empty.
 *
 * Neither a logon nor a logoff writes a line to the alert log (0 such lines in 21 176 lines of the 19c alert log); an
 * administrative connection leaves no LOGON or LOGOFF row in UNIFIED_AUDIT_TRAIL even after
 * DBMS_AUDIT_MGMT.FLUSH_UNIFIED_AUDIT_TRAIL, where a failed ordinary logon does (ORA_LOGON_FAILURES). AUDIT_ACTIONS has 239
 * rows; 129 is BECOME USER. V$PROCESS slot 1 is the PSEUDO row; ORADEBUG SETOSPID/SETORAPID answer as captured.
 *
 * The simulator refused the local OS user outside dba with ORA-01031 and an AUD$ row, and wrote one `<sid>_ora_<SID>_<n>.aud` file per audited statement, named after the session id, with a header
 * of its own, recorded SYS logons in DBA_AUDIT_TRAIL and in UNIFIED_AUDIT_TRAIL, never wrote a CONNECT record for
 * SYSOPER, SYSBACKUP, SYSDG or SYSKM, carried only `asSysdba` over Oracle Net so that a remote `as sysbackup` became an
 * ordinary login, wrote invented `Logon:`/`Logoff:`/`Failed logon:` alert lines, and listed 124 AUDIT_ACTIONS rows.
 *
 * Discriminated with `git stash push -- src/database src/adapters src/network src/terminal`: 14 of the 15 cases fail.
 * One passes either way: the WITNESS that an ordinary failed logon reaches UNIFIED_AUDIT_TRAIL through ORA_LOGON_FAILURES.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { getOracleDatabase } from '@/terminal/commands/database';

const ORACLE_IP = '10.0.0.20';
const CLIENT_IP = '10.0.0.50';
const ADUMP = '/u01/app/oracle/admin/ORCL/adump';

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
});

function buildServer(): LinuxServer {
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  getOracleDatabase(server.id);
  return server;
}

function buildLab(): { server: LinuxServer; client: LinuxPC } {
  const lan = new GenericSwitch('switch-generic', 'lan', 4, 0, 0);
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  const client = new LinuxPC('linux-pc', 'pc-dba', 0, 0);
  new Cable('a').connect(server.getPort('eth0')!, lan.getPorts()[0]);
  new Cable('b').connect(client.getPort('eth0')!, lan.getPorts()[1]);
  server.getPorts()[0].configureIP(new IPAddress(ORACLE_IP), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress(CLIENT_IP), new SubnetMask('255.255.255.0'));
  getOracleDatabase(server.id);
  return { server, client };
}

const shell = (host: LinuxServer | LinuxPC, command: string): Promise<string> =>
  host.executeCommand(command).then(String);

async function sysdba(server: LinuxServer, lines: string[]): Promise<string[]> {
  const body = ['SET LINESIZE 300 PAGESIZE 0 FEEDBACK OFF HEADING OFF', ...lines, 'EXIT'].join('\n');
  const out = await shell(server, `sqlplus -s / as sysdba <<'EOF'\n${body}\nEOF`);
  return out.split('\n').map(line => line.trim()).filter(line => line !== '');
}

async function clearTrail(server: LinuxServer): Promise<void> {
  await shell(server, `rm -f ${ADUMP}/*`);
}

async function auditFiles(server: LinuxServer): Promise<{ name: string; text: string }[]> {
  const names = (await shell(server, `ls ${ADUMP}`)).split(/\s+/).filter(name => name.endsWith('.aud')).sort();
  const files: { name: string; text: string }[] = [];
  for (const name of names) files.push({ name, text: await shell(server, `cat ${ADUMP}/${name}`) });
  return files;
}

function records(text: string): string[][] {
  return text.split('\n\n').slice(1).map(block => block.split('\n').filter(line => line !== '')).filter(block => block.length > 0);
}

function lengthHolds(record: string[]): boolean {
  const declared = Number(/^LENGTH ?: ?['"](\d+)['"]$/.exec(record[1])?.[1]);
  const body = record.slice(2);
  return declared === body.reduce((sum, line) => sum + new TextEncoder().encode(line).length + 1, 0) + 1;
}

const field = (record: string[], label: string): string | undefined =>
  record.find(line => line.startsWith(`${label}[`))?.replace(/^[^[]*\[\d+\] '/, '').replace(/'$/, '');

describe('the OS audit trail as 19c writes it', () => {
  it('WITNESS — an ordinary failed logon reaches UNIFIED_AUDIT_TRAIL through ORA_LOGON_FAILURES', async () => {
    const server = buildServer();
    await shell(server, `printf 'EXIT\\n' | sqlplus -s nobody/wrong`);
    const rows = await sysdba(server, ["SELECT dbusername || ' ' || return_code FROM unified_audit_trail WHERE action_name = 'LOGON';"]);
    expect(rows).toContain('NOBODY 1017');
  });

  it('one file per server process, named <INSTANCE>_ora_<V$PROCESS.SPID>_<timestamp>.aud', async () => {
    const server = buildServer();
    await clearTrail(server);
    const [spid] = await sysdba(server, ["SELECT p.spid FROM v$process p, v$session s WHERE p.addr = s.paddr AND s.sid = SYS_CONTEXT('USERENV','SID');"]);
    const files = await auditFiles(server);
    expect(files.map(file => file.name)).toHaveLength(1);
    expect(files[0].name).toMatch(new RegExp(`^ORCL_ora_${spid}_\\d{26}\\.aud$`));
  });

  it('the header is the trace header: banner, build label, uname, instance, Oracle process number and pid', async () => {
    const server = buildServer();
    await clearTrail(server);
    const [identity] = await sysdba(server, ["SELECT p.pid || ' ' || p.spid FROM v$process p, v$session s WHERE p.addr = s.paddr AND s.sid = SYS_CONTEXT('USERENV','SID');"]);
    const [orapid, spid] = identity.split(' ');
    const [file] = await auditFiles(server);
    const release = (await shell(server, 'uname -r')).trim();
    const version = (await shell(server, 'uname -v')).trim();
    expect(file.text.split('\n').slice(0, 16)).toEqual([
      `Audit file ${ADUMP}/${file.name}`,
      'Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production',
      'Version 19.3.0.0.0',
      'Build label:    RDBMS_19.3.0.0.0DBRU_LINUX.X64_190417',
      'ORACLE_HOME:    /u01/app/oracle/product/19c/dbhome_1',
      'System name:\tLinux',
      'Node name:\tsrv-oracle',
      `Release:\t${release}`,
      `Version:\t${version}`,
      'Machine:\tx86_64',
      'Instance name: ORCL',
      'Redo thread mounted by this instance: 1',
      `Oracle process number: ${orapid}`,
      `Unix process pid: ${spid}, image: oracle@srv-oracle (TNS V1-V3)`,
      '',
      expect.stringMatching(/^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{2}:\d{2}:\d{2} \d{4} [+-]\d{2}:\d{2}$/),
    ]);
  });

  it('a SYSDBA session writes CONNECT then each top-level statement as sent, with its action number and status', async () => {
    const server = buildServer();
    await clearTrail(server);
    await sysdba(server, ['SELECT 1 FROM dual;', 'CREATE TABLE audited_t (id NUMBER);', 'SELECT * FROM no_such_table;']);
    const [file] = await auditFiles(server);
    const all = records(file.text);
    expect(all.every(lengthHolds)).toBe(true);
    const summary = all.map(record => `${field(record, 'ACTION :')} | ${field(record, 'ACTION NUMBER:')} | ${field(record, 'STATUS:')}`);
    expect(summary[0]).toBe('CONNECT | 100 | 0');
    expect(summary).toContain('SELECT 1 FROM dual | 3 | 0');
    expect(summary).toContain('CREATE TABLE audited_t (id NUMBER) | 1 | 0');
    expect(summary).toContain('SELECT * FROM no_such_table | 3 | 942');
    expect(field(all[0], 'DATABASE USER:')).toBe('/');
    expect(field(all[0], 'PRIVILEGE :')).toBe('SYSDBA');
    expect(field(all[0], 'SESSIONID:')).toBe('4294967295');
    expect(field(all[0], 'CLIENT ADDRESS:')).toBe('');
  });

  it('SYSOPER, SYSBACKUP, SYSDG and SYSKM each write their CONNECT record', async () => {
    const server = buildServer();
    await clearTrail(server);
    for (const role of ['sysoper', 'sysbackup', 'sysdg', 'syskm']) await shell(server, `printf 'EXIT\\n' | sqlplus -s / as ${role}`);
    const connects = (await auditFiles(server)).map(file => records(file.text)[0]);
    expect(connects.map(record => `${field(record, 'ACTION :')} ${field(record, 'DATABASE USER:')} ${field(record, 'PRIVILEGE :')} ${field(record, 'ACTION NUMBER:')}`).sort()).toEqual([
      'CONNECT / SYSBACKUP 100', 'CONNECT / SYSDG 100', 'CONNECT / SYSKM 100', 'CONNECT / SYSOPER 100',
    ]);
  });

  it('over Oracle Net the typed user and the client address are recorded, and the image has no (TNS V1-V3)', async () => {
    const { server, client } = buildLab();
    await clearTrail(server);
    await shell(client, `printf 'SELECT 1 FROM dual;\\nEXIT\\n' | sqlplus -s sys/oracle@${ORACLE_IP}:1521/ORCL as sysdba`);
    const [file] = await auditFiles(server);
    expect(file.text).toMatch(/^Unix process pid: \d+, image: oracle@srv-oracle$/m);
    const connect = records(file.text)[0];
    expect(field(connect, 'DATABASE USER:')).toBe('SYS');
    expect(field(connect, 'CLIENT ADDRESS:')).toMatch(new RegExp(`^\\(ADDRESS=\\(PROTOCOL=tcp\\)\\(HOST=${CLIENT_IP.replace(/\./g, '\\.')}\\)\\(PORT=[1-9]\\d*\\)\\)$`));
  });

  it('a remote "as sysbackup" crosses Oracle Net as SYSBACKUP', async () => {
    const { server, client } = buildLab();
    await sysdba(server, ['CREATE USER bkp IDENTIFIED BY bkp;', 'GRANT SYSBACKUP TO bkp;']);
    await clearTrail(server);
    const out = await shell(client, `printf 'SHOW USER\\nEXIT\\n' | sqlplus -s bkp/bkp@${ORACLE_IP}:1521/ORCL as sysbackup`);
    expect(out).toContain('USER is "SYSBACKUP"');
    const [file] = await auditFiles(server);
    const connect = records(file.text)[0];
    expect(`${field(connect, 'DATABASE USER:')} ${field(connect, 'PRIVILEGE :')}`).toBe('BKP SYSBACKUP');
  });

  it('a refused administrative login over Oracle Net writes PRIVILEGE NONE and STATUS 1017', async () => {
    const { server, client } = buildLab();
    await clearTrail(server);
    await shell(client, `printf 'EXIT\\n' | sqlplus -s sys/wrong@${ORACLE_IP}:1521/ORCL as sysdba`);
    const [file] = await auditFiles(server);
    const [connect] = records(file.text);
    expect(`${field(connect, 'ACTION :')} ${field(connect, 'DATABASE USER:')} ${field(connect, 'PRIVILEGE :')} ${field(connect, 'STATUS:')}`)
      .toBe('CONNECT SYS NONE 1017');
  });

  it('a local OS user outside dba: ORA-01017, CONNECT with PRIVILEGE NONE, no AUD$ row, an ORA_LOGON_FAILURES row with no DBUSERNAME', async () => {
    const server = buildServer();
    await sysdba(server, ['AUDIT SESSION;']);
    await shell(server, 'groupadd dba; useradd -m intern');
    await clearTrail(server);
    const out = await shell(server, `printf 'show user\\nexit\\n' | sudo -iu intern sqlplus -s / as sysdba`);
    expect(out.split('\n').slice(0, 2)).toEqual(['ERROR:', 'ORA-01017: invalid username/password; logon denied']);
    const [file] = await auditFiles(server);
    expect(file.text).toMatch(/^Unix process pid: \d+, image: oracle@srv-oracle \(TNS V1-V3\)$/m);
    const connect = records(file.text)[0];
    expect(connect.slice(2)).toEqual([
      "ACTION :[7] 'CONNECT'", "DATABASE USER:[1] '/'", "PRIVILEGE :[4] 'NONE'", "CLIENT USER:[6] 'intern'",
      expect.stringMatching(/^CLIENT TERMINAL:\[\d+\] '.*'$/), "STATUS:[4] '1017'", expect.stringMatching(/^DBID:\[\d+\] '\d+'$/),
      "SESSIONID:[10] '4294967295'", "USERHOST:[10] 'srv-oracle'", "CLIENT ADDRESS:[0] ''", "ACTION NUMBER:[3] '100'",
    ]);
    const rows = await sysdba(server, [
      "SELECT COUNT(*) FROM dba_audit_trail WHERE os_username = 'intern';",
      "SELECT NVL(dbusername, '-') || ' ' || return_code || ' ' || unified_audit_policies FROM unified_audit_trail WHERE os_username = 'intern';",
    ]);
    expect(rows).toEqual(['0', '- 1017 ORA_LOGON_FAILURES']);
  });

  it('under audit_trail=OS an ordinary session writes the standard format, failed logon included', async () => {
    const server = buildServer();
    await sysdba(server, [
      'CREATE USER zzc IDENTIFIED BY zzc;', 'GRANT CREATE SESSION TO zzc;', 'AUDIT SESSION;',
      'ALTER SYSTEM SET audit_trail=OS SCOPE=SPFILE;', 'SHUTDOWN IMMEDIATE', 'STARTUP',
    ]);
    await clearTrail(server);
    await shell(server, `printf 'EXIT\\n' | sqlplus -s zzc/wrong`);
    await shell(server, `printf 'SELECT 1 FROM dual;\\nEXIT\\n' | sqlplus -s zzc/zzc`);
    const lines = (await auditFiles(server)).flatMap(file => records(file.text)).map(record => record[2]);
    const failed = lines.find(line => line.includes('RETURNCODE:[4] "1017"'));
    const logon = lines.find(line => line.includes('ACTION:[3] "100"') && line.includes('RETURNCODE:[1] "0"'));
    const logoff = lines.find(line => line.includes('ACTION:[3] "101"'));
    expect(failed).toMatch(/^SESSIONID:\[\d+\] "[1-9]\d*" ENTRYID:\[1\] "1" STATEMENT:\[1\] "1" USERID:\[3\] "ZZC" /);
    expect(failed).toContain('COMMENT$TEXT:[54] "Authenticated by: DATABASE;AUTHENTICATED IDENTITY: ZZC"');
    expect(failed).not.toContain('PRIV$USED');
    expect(logon).toContain('PRIV$USED:[1] "5" CURRENT_USER:[3] "ZZC"');
    expect(logoff?.split(' ').filter(word => word.endsWith(':') || /^[A-Z$]+:\[/.test(word)).map(word => word.replace(/:\[.*/, ''))).toEqual([
      'SESSIONID', 'ENTRYID', 'USERID', 'ACTION', 'RETURNCODE', 'LOGOFF$PREAD', 'LOGOFF$LREAD', 'LOGOFF$LWRITE', 'LOGOFF$DEAD',
      'DBID', 'SESSIONCPU',
    ]);
    const trail = await sysdba(server, ["SELECT COUNT(*) FROM dba_audit_trail WHERE username = 'ZZC';"]);
    expect(trail).toEqual(['0']);
  });

  it('under audit_trail=DB the same logon fills DBA_AUDIT_TRAIL: comment, OS process, logoff statistics, no file', async () => {
    const server = buildServer();
    await sysdba(server, ['CREATE USER zzc IDENTIFIED BY zzc;', 'GRANT CREATE SESSION TO zzc;', 'AUDIT SESSION;']);
    await clearTrail(server);
    await shell(server, `printf 'EXIT\\n' | sqlplus -s zzc/wrong`);
    await shell(server, `printf 'SELECT 1 FROM dual;\\nEXIT\\n' | sqlplus -s zzc/zzc`);
    expect((await auditFiles(server)).filter(file => !file.text.includes("'SYSDBA'"))).toEqual([]);
    const rows = await sysdba(server, [
      "SELECT returncode || '|' || sessionid || '|' || comment_text || '|' || NVL2(os_process, 'spid', 'none') || '|' || NVL2(logoff_lread, 'lread', 'none') FROM dba_audit_trail WHERE username = 'ZZC' AND action_name = 'LOGON' ORDER BY returncode;",
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(/^0\|[1-9]\d*\|Authenticated by: DATABASE;AUTHENTICATED IDENTITY: ZZC\|spid\|lread$/);
    expect(rows[1]).toMatch(/^1017\|[1-9]\d*\|Authenticated by: DATABASE;AUTHENTICATED IDENTITY: ZZC\|spid\|none$/);
  });

  it('no logon, logoff or failed logon line in the alert log', async () => {
    const server = buildServer();
    await sysdba(server, ['CREATE USER zzc IDENTIFIED BY zzc;', 'GRANT CREATE SESSION TO zzc;']);
    await shell(server, `printf 'EXIT\\n' | sqlplus -s zzc/wrong; printf 'EXIT\\n' | sqlplus -s zzc/zzc; printf 'EXIT\\n' | sqlplus -s / as sysoper`);
    const alert = await shell(server, 'cat /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log');
    expect(alert).toContain('Starting ORACLE instance');
    expect(alert).not.toMatch(/Logon: user=|Logoff: user=|Failed logon|Failed SYS\w+ logon/);
  });

  it('an administrative connection leaves no LOGON or LOGOFF row in UNIFIED_AUDIT_TRAIL', async () => {
    const server = buildServer();
    for (const role of ['sysdba', 'sysoper', 'sysbackup']) await shell(server, `printf 'EXIT\\n' | sqlplus -s / as ${role}`);
    const rows = await sysdba(server, ["SELECT COUNT(*) FROM unified_audit_trail WHERE action_name IN ('LOGON', 'LOGOFF');"]);
    expect(rows).toEqual(['0']);
  });

  it('AUDIT_ACTIONS has the 239 rows of 19c', async () => {
    const server = buildServer();
    const rows = await sysdba(server, [
      'SELECT COUNT(*) FROM audit_actions;',
      "SELECT action || ' ' || name FROM audit_actions WHERE action IN (0, 129, 138, 139, 305) ORDER BY action;",
    ]);
    expect(rows).toEqual(['239', '0 UNKNOWN', '129 BECOME USER', '138 DATABASE STARTUP', '139 DATABASE SHUTDOWN', '305 ALTER PUBLIC DATABASE LINK']);
  });

  it('V$PROCESS slot 1 is PSEUDO and ORADEBUG SETOSPID/SETORAPID answer as captured', async () => {
    const server = buildServer();
    const [pmon, processes] = await sysdba(server, ["SELECT spid FROM v$process WHERE pname = 'PMON';", "SELECT value FROM v$parameter WHERE name = 'processes';"]);
    const rows = await sysdba(server, [
      "SELECT pid || ' ' || NVL(spid, '-') || ' ' || program FROM v$process WHERE pid = 1;",
      `ORADEBUG SETOSPID ${pmon}`,
      'ORADEBUG SETOSPID 99999',
      'ORADEBUG SETORAPID 999',
      'ORADEBUG SETORAPID 1',
      'ORADEBUG SETORAPID',
    ]);
    expect(rows).toEqual([
      '1 - PSEUDO',
      `Oracle pid: 2, Unix process pid: ${pmon}, image: oracle@srv-oracle (PMON)`,
      'ORA-00072: process "99999" is not active',
      `ORA-00071: process number must be between 1 and ${Number(processes) - 1}`,
      'ORA-00072: process "Unix process pid: 0, image: PSEUDO" is not active',
      'ORA-00073: command SETORAPID takes between 1 and 2 argument(s)',
    ]);
  });
});
