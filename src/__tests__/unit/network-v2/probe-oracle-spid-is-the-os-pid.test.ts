/**
 * V$PROCESS.SPID is the operating system process identifier (Oracle Database Reference, V$PROCESS: "SPID — Operating
 * system process identifier"); on ora19x (19.9.1) `ps -p <spid>` shows ora_pmon_ORCLCDB for PMON's SPID and the
 * dedicated server for a session's SPID, and the alert log names processes by that same number (ospid).
 *
 * The simulator gave every Oracle process two identities: the instance numbered them from its own counter (1000, 1001,
 * ...), which V$PROCESS, the alert log, the trace names and SYS_GUID read, while the machine spawned a second process for
 * `ps` under another pid and kept a table from one number to the other. A V$PROCESS.SPID looked up with `ps -p` matched
 * nothing, and `kill <spid>` hit another process or none. The listener had a third pid, the last background pid plus one,
 * read by nothing but an event payload.
 *
 * Killing a session's dedicated server with `kill -9` on ora19x: the client's next statement answers
 * `ORA-03135: connection lost contact` / `Process ID: <spid>` / `Session ID: <sid> Serial number: <serial>`, the one after
 * `ERROR:` / `ORA-03114: not connected to ORACLE`, and the alert log gains no line. The simulator wrote an alert line of its
 * own and the client went on answering queries.
 *
 * Discriminated with `git stash push -- src/database src/adapters src/terminal/commands/database.ts
 * src/network/devices/LinuxServer.ts src/network/devices/linux/LinuxCommandExecutor.ts`: 6 of the 9 cases fail.
 * Three pass either way:
 * - the WITNESS that ps lists PMON under the oracle user;
 * - the dedicated server leaving ps at logoff, which the mapping table also handled;
 * - kill -9 of the pid ps shows ending that session, which the mapping table translated.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { getOracleDatabase } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

function buildServer(): LinuxServer {
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  getOracleDatabase(server.id);
  return server;
}

async function sys(server: LinuxServer, lines: string[]): Promise<string[]> {
  const body = ['SET LINESIZE 300 PAGESIZE 0 FEEDBACK OFF HEADING OFF', ...lines, 'EXIT'].join('\n');
  const out = String(await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${body}\nEOF`));
  return out.split('\n').map(line => line.trim()).filter(line => line !== '');
}

const shell = (server: LinuxServer, command: string): string => server.executeShellCommandSync(command);

function psPidOf(server: LinuxServer, pattern: RegExp): number[] {
  return shell(server, 'ps -eo pid,user,args').split('\n').filter(line => pattern.test(line)).map(line => Number(line.trim().split(/\s+/)[0]));
}

function liveSession(server: LinuxServer): { spid: () => string; sidSerial: () => string; run: (sql: string) => string[] } {
  const { subShell } = SqlPlusSubShell.create(server, ['-s', '/', 'as', 'sysdba']);
  subShell.processLine('SET PAGESIZE 0 FEEDBACK OFF HEADING OFF');
  const run = (sql: string): string[] => subShell.processLine(sql).output.join('\n').split('\n').map(line => line.trim()).filter(line => line !== '');
  return {
    run,
    spid: () => run("SELECT p.spid FROM v$process p, v$session s WHERE p.addr = s.paddr AND s.sid = SYS_CONTEXT('USERENV','SID');")[0],
    sidSerial: () => run("SELECT sid || ' ' || serial# FROM v$session WHERE sid = SYS_CONTEXT('USERENV','SID');")[0],
  };
}

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
});

describe('V$PROCESS.SPID is the pid ps shows', () => {
  it('WITNESS: ps lists ora_pmon_ORCL under the oracle user', () => {
    const server = buildServer();
    expect(shell(server, 'ps -eo user,args')).toMatch(/^oracle\s+ora_pmon_ORCL$/m);
  });

  it('the SPID of PMON, SMON and LGWR is the pid of ora_<name>_ORCL in ps', async () => {
    const server = buildServer();
    const rows = await sys(server, ["SELECT pname || ' ' || spid FROM v$process WHERE pname IN ('PMON','SMON','LGWR') ORDER BY pname;"]);
    expect(rows).toEqual(['LGWR', 'PMON', 'SMON'].map(name => `${name} ${psPidOf(server, new RegExp(`ora_${name.toLowerCase()}_ORCL$`))[0]}`));
  });

  it('the SPID of a live session is the pid of its dedicated server in ps', () => {
    const server = buildServer();
    const session = liveSession(server);
    expect(psPidOf(server, /oracleORCL \(DESCRIPTION=\(LOCAL=YES\)/)).toEqual([Number(session.spid())]);
  });

  it('the dedicated server leaves ps when the session logs off', () => {
    const server = buildServer();
    const { subShell } = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']);
    subShell.dispose();
    expect(psPidOf(server, /LOCAL=YES/)).toEqual([]);
  });

  it('kill -9 of the pid ps shows ends that session', () => {
    const server = buildServer();
    const session = liveSession(server);
    const [pid] = psPidOf(server, /oracleORCL \(DESCRIPTION=\(LOCAL=YES\)/);
    shell(server, `kill -9 ${pid}`);
    expect(getOracleDatabase(server.id).instance.getServerProcesses()).toEqual([]);
  });

  it('the client of a killed bequeath server reads ORA-03135 with that pid, then ORA-03114, and the alert log says nothing', () => {
    const server = buildServer();
    const session = liveSession(server);
    const [sid, serial] = session.sidSerial().split(' ');
    const [pid] = psPidOf(server, /oracleORCL \(DESCRIPTION=\(LOCAL=YES\)/);
    const alert = (): string => shell(server, 'cat /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log');
    const before = alert();
    shell(server, `kill -9 ${pid}`);
    expect(session.run('SELECT 1 FROM dual;')).toEqual([
      'SELECT 1 FROM dual', '*', 'ERROR at line 1:', 'ORA-03135: connection lost contact', `Process ID: ${pid}`, `Session ID: ${sid} Serial number: ${serial}`,
    ]);
    expect(session.run('SELECT 2 FROM dual;')).toEqual(['ERROR:', 'ORA-03114: not connected to ORACLE']);
    expect(alert().slice(before.length)).toBe('');
  });

  it('kill of a background process by its SPID is seen by PMON under that ospid, and the restarted one is in ps', async () => {
    const server = buildServer();
    const [before] = await sys(server, ["SELECT spid FROM v$process WHERE pname = 'MMNL';"]);
    shell(server, `kill -9 ${before}`);
    const [after] = await sys(server, ["SELECT spid FROM v$process WHERE pname = 'MMNL';"]);
    expect(shell(server, 'cat /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log')).toContain(`Process termination detected (ospid: ${before})`);
    expect(after).not.toBe(before);
    expect(psPidOf(server, /ora_mmnl_ORCL$/)).toEqual([Number(after)]);
  });

  it('SYS_GUID carries the pid ps shows for the server process', () => {
    const server = buildServer();
    const session = liveSession(server);
    const [guid] = session.run('SELECT SYS_GUID() FROM dual;');
    const [pid] = psPidOf(server, /oracleORCL \(DESCRIPTION=\(LOCAL=YES\)/);
    expect(parseInt(guid.slice(12, 16), 16)).toBe(pid & 0xffff);
  });

  it('after SHUTDOWN and STARTUP the new background processes are in ps under their SPID', async () => {
    const server = buildServer();
    await sys(server, ['SHUTDOWN IMMEDIATE', 'STARTUP']);
    const [pmon] = await sys(server, ["SELECT spid FROM v$process WHERE pname = 'PMON';"]);
    expect(psPidOf(server, /ora_pmon_ORCL$/)).toEqual([Number(pmon)]);
  });
});
