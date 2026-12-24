/**
 * The OS identity an Oracle client sends, as 19c records it, measured on ora19x (19.9.1; captures kept beside the
 * measurement scripts). A SQL*Plus session shows, in V$SESSION and SYS_CONTEXT('USERENV', ...), the client's OS user, its
 * host name, TERMINAL pts/0 and PROGRAM 'sqlplus@<client host> (TNS V1-V3)', over TCP and bequeath alike; an RMAN session
 * shows PROGRAM and MODULE 'rman@<client host> (TNS V1-V3)' (a dgmgrl session 'dgmgrl@<host> (TNS V1-V3)' for both), and
 * the SYS-format CONNECT record of the target's .aud file carries the same CLIENT USER and USERHOST; once rman exits no
 * session of it remains; root, outside the dba group, gets ORA-01017 for a bequeath `rman target /`, typed in a terminal
 * as much as in a script.
 *
 * The simulator sent 'oracle'@'localhost' 'sqlplus@localhost' for every remote Linux client (the client hook passed no OS
 * context), RMAN sent a hard-coded 'oracle'/'dba'/'rman' identity, its remote session stayed open after `exit`, and the
 * interactive rman applied no bequeath check at all.
 *
 * Discriminated with `git stash push -- src/database src/network src/terminal src/shell`: 4 of the 5 cases fail. The
 * WITNESS (a sqlplus typed in the database server's own terminal by oracle connects and reports oracle@srv-oracle) passes
 * either way: the interactive path already read the session user.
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
import { getOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { reinstallDefaultShells } from '@/shell';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

const ORACLE_IP = '10.0.0.20';
const ADUMP = '/u01/app/oracle/admin/ORCL/adump';

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
  resetAllOracleInstances();
  reinstallDefaultShells();
  __setSuperuserIsOsdba(false);
});

function buildLab(): { server: LinuxServer; client: LinuxPC; backup: LinuxServer } {
  const lan = new GenericSwitch('switch-generic', 'lan', 4, 0, 0);
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  const client = new LinuxPC('linux-pc', 'pc-dba', 0, 0);
  const backup = new LinuxServer('linux-server', 'srv-backup', 0, 0);
  new Cable('a').connect(server.getPort('eth0')!, lan.getPorts()[0]);
  new Cable('b').connect(client.getPort('eth0')!, lan.getPorts()[1]);
  new Cable('c').connect(backup.getPort('eth0')!, lan.getPorts()[2]);
  const mask = new SubnetMask('255.255.255.0');
  server.getPorts()[0].configureIP(new IPAddress(ORACLE_IP), mask);
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.50'), mask);
  backup.getPorts()[0].configureIP(new IPAddress('10.0.0.30'), mask);
  getOracleDatabase(server.id);
  return { server, client, backup };
}

const lines = (text: unknown): string[] => String(text).split('\n').map((line) => line.trim()).filter((line) => line !== '');

async function asOracle(server: LinuxServer, statements: string[]): Promise<string[]> {
  const body = ['SET LINESIZE 300 PAGESIZE 0 FEEDBACK OFF HEADING OFF', ...statements, 'EXIT'].join('\n').replaceAll('$', '\\$');
  return lines(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba <<'EOF'\n${body}\nEOF"`));
}

async function rmanSessionRows(server: LinuxServer): Promise<string[]> {
  return asOracle(server, ["SELECT program || '|' || module || '|' || osuser || '|' || machine FROM v$session WHERE program LIKE 'rman%';"]);
}

describe('the OS identity an Oracle client sends, as 19c records it', () => {
  it('a remote Linux sqlplus sends its OS user, host, terminal and program', async () => {
    const { server, client } = buildLab();
    await asOracle(server, ['CREATE USER zzc IDENTIFIED BY zzc;', 'GRANT CREATE SESSION, SELECT ANY DICTIONARY TO zzc;']);
    const query = [
      'SET LINESIZE 300 PAGESIZE 0 FEEDBACK OFF HEADING OFF',
      "SELECT osuser || '|' || machine || '|' || terminal || '|' || program || '|' || module FROM v$session WHERE sid = SYS_CONTEXT('USERENV', 'SID');",
      "SELECT SYS_CONTEXT('USERENV', 'OS_USER') || '|' || SYS_CONTEXT('USERENV', 'HOST') || '|' || SYS_CONTEXT('USERENV', 'TERMINAL') FROM dual;",
      'EXIT',
    ].join('\n');
    expect(lines(await client.executeCommand('whoami'))).toEqual(['user']);
    expect(lines(await client.executeCommand(`sqlplus -s zzc/zzc@${ORACLE_IP}:1521/ORCL <<'EOF'\n${query}\nEOF`))).toEqual([
      'user|pc-dba|pts/0|sqlplus@pc-dba (TNS V1-V3)|SQL*Plus',
      'user|pc-dba|pts/0',
    ]);
  });

  it('a remote rman sends its OS user, host and program, and the target audits the same CLIENT USER and USERHOST', async () => {
    const { server, backup } = buildLab();
    await backup.executeCommand(`cat > /tmp/who.rman <<'EOF'\nsql "create table rman_seen as select distinct program p, module m, osuser o, machine h from v$session where program like 'rman%'";\nexit;\nEOF`);
    await backup.executeCommand(`rman target sys/oracle@${ORACLE_IP}:1521/ORCL cmdfile=/tmp/who.rman`);
    expect(await asOracle(server, ["SELECT p || '|' || m || '|' || o || '|' || h FROM rman_seen;"])).toEqual([
      'rman@srv-backup (TNS V1-V3)|rman@srv-backup (TNS V1-V3)|root|srv-backup',
    ]);
    const records = String(await server.executeCommand(`grep -h -A3 "DATABASE USER:\\[3\\] 'SYS'" ${ADUMP}/*.aud`));
    expect(records).toContain("PRIVILEGE :[6] 'SYSDBA'\nCLIENT USER:[4] 'root'\nCLIENT TERMINAL:[5] 'pts/0'");
    expect(lines(await server.executeCommand(`grep -h "USERHOST:" ${ADUMP}/*.aud | sort -u`))).toContain("USERHOST:[10] 'srv-backup'");
  });

  it('no rman session remains once rman has exited', async () => {
    const { server, backup } = buildLab();
    await backup.executeCommand(`printf 'exit;\\n' | rman target sys/oracle@${ORACLE_IP}:1521/ORCL`);
    await backup.executeCommand(`printf 'exit;\\n' | rman target sys/oracle@${ORACLE_IP}:1521/ORCL`);
    expect(await rmanSessionRows(server)).toEqual([]);
  });

  it('root typing rman target / in a terminal of the database server is refused with ORA-01017', async () => {
    const { server } = buildLab();
    server.powerOn();
    const session = new LinuxTerminalSession('t', server);
    await session.init();
    const type = async (command: string): Promise<string[]> => {
      const before = session.lines.length;
      session.setInput(command);
      session.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
      await new Promise((resolve) => setTimeout(resolve, 400));
      return session.lines.slice(before + 1).map((line) => line.text);
    };
    expect(await type('whoami')).toEqual(['root']);
    const refused = await type('rman target /');
    expect(refused.slice(-3)).toEqual([
      'RMAN-00554: initialization of internal recovery manager package failed',
      'RMAN-04005: error from target database: ',
      'ORA-01017: invalid username/password; logon denied',
    ]);
    expect(refused.some((line) => line.startsWith('connected to target database'))).toBe(false);
    expect(session.getPrompt()).not.toContain('RMAN>');
  });

  it('WITNESS — oracle typing sqlplus / as sysdba in the server terminal connects and reports oracle@srv-oracle', async () => {
    const { server } = buildLab();
    server.powerOn();
    const session = new LinuxTerminalSession('t', server);
    await session.init();
    const type = async (command: string): Promise<string[]> => {
      const before = session.lines.length;
      session.setInput(command);
      session.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
      await new Promise((resolve) => setTimeout(resolve, 400));
      return session.lines.slice(before + 1).map((line) => line.text);
    };
    await type('su - oracle');
    await type('sqlplus -s / as sysdba');
    session.setInputBuf("SELECT SYS_CONTEXT('USERENV', 'OS_USER') || '@' || SYS_CONTEXT('USERENV', 'HOST') FROM dual;");
    const before = session.lines.length;
    session.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(session.lines.slice(before).map((line) => line.text.trim())).toContain('oracle@srv-oracle');
  });
});
