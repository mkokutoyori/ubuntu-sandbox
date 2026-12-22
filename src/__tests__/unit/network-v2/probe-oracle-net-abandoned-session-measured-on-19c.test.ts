/**
 * What becomes of a session whose client disappears, measured on ora19x (19.9.1; captures kept beside the measurement
 * scripts): after `kill -9` of a remote sqlplus, its V$SESSION row is gone within seconds; the row it had inserted without
 * COMMIT is rolled back; under AUDIT SESSION the audit trail closes the session with action 102, LOGOFF BY CLEANUP, and the
 * LOGOFF$ statistics; a BEFORE LOGOFF ON DATABASE trigger fires for a client that leaves with EXIT and not for the killed one.
 *
 * The simulator's Oracle Net service saw the socket close and told nobody: the session stayed in V$SESSION with its
 * transaction and its locks until the instance stopped.
 *
 * The simulator does not run the body of a system trigger, so the firing is read from the trigger registry's count.
 *
 * Discriminated with `git stash push -- src/database src/network`: 4 of the 5 cases fail. The WITNESS (a client that sends
 * Logoff commits, is audited LOGOFF and fires the trigger) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { HostCapableDevice } from '@/network';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import type { OracleNetSession } from '@/network/oracle-net/OracleNetClient';
import { callOverOracleNet, executeOverOracleNet, logonOverOracleNet } from '@/network/oracle-net/OracleNetSqlClient';
import { OracleNetCallId, OracleNetCallStatus } from '@/network/oracle-net/wire/OracleNetCall';
import { getOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';
import { resolveOracleConnectTarget } from '@/terminal/commands/oracleNet';

const ORACLE_IP = '10.0.0.20';

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
  resetAllOracleInstances();
});

async function sysdba(server: LinuxServer, statements: string[]): Promise<string[]> {
  const body = ['SET LINESIZE 300 PAGESIZE 0 FEEDBACK OFF HEADING OFF', ...statements, 'EXIT'].join('\n');
  const out = String(await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${body}\nEOF`));
  return out.split('\n').map((line) => line.trim()).filter((line) => line !== '');
}

async function buildLab(): Promise<{ server: LinuxServer; client: LinuxPC }> {
  const lan = new GenericSwitch('switch-generic', 'lan', 4, 0, 0);
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  const client = new LinuxPC('linux-pc', 'pc-app', 0, 0);
  new Cable('a').connect(server.getPort('eth0')!, lan.getPorts()[0]);
  new Cable('b').connect(client.getPort('eth0')!, lan.getPorts()[1]);
  server.getPorts()[0].configureIP(new IPAddress(ORACLE_IP), new SubnetMask('255.255.255.0'));
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.50'), new SubnetMask('255.255.255.0'));
  getOracleDatabase(server.id);
  await sysdba(server, [
    'CREATE USER zzc IDENTIFIED BY zzc;',
    'GRANT CREATE SESSION, CREATE TABLE, UNLIMITED TABLESPACE TO zzc;',
    'CREATE TABLE zzc.orders (n NUMBER);',
    'INSERT INTO zzc.orders VALUES (1);',
    'COMMIT;',
    'AUDIT SESSION;',
    'CREATE OR REPLACE TRIGGER zzc.logoff_witness BEFORE LOGOFF ON zzc.SCHEMA BEGIN NULL; END;',
    '/',
  ]);
  return { server, client };
}

function connectAsZzc(client: LinuxPC): OracleNetSession {
  const target = resolveOracleConnectTarget(client as unknown as HostCapableDevice, `${ORACLE_IP}:1521/ORCL`, getOracleDatabase);
  if (target.ok === false) throw new Error(target.error);
  const session = target.session!;
  const answer = logonOverOracleNet(session, {
    username: 'zzc', password: 'zzc',
    identity: { osUser: 'user', osGroup: 'user', hostname: 'pc-app', terminal: 'pts/0', program: 'sqlplus@pc-app (TNS V1-V3)' },
  });
  expect(answer.status).toBe(OracleNetCallStatus.Ok);
  return session;
}

const sessionsOfZzc = (server: LinuxServer): Promise<string[]> => sysdba(server, ["SELECT COUNT(*) FROM v$session WHERE username = 'ZZC';"]);

const logoffFirings = (server: LinuxServer): number | undefined =>
  getOracleDatabase(server.id).instance.systemTriggers.byName('ZZC', 'LOGOFF_WITNESS')?.fireCount;

describe('a client that disappears without logging off, as 19c treats it', () => {
  it('its session leaves V$SESSION as soon as the connection closes', async () => {
    const { server, client } = await buildLab();
    const session = connectAsZzc(client);
    expect(await sessionsOfZzc(server)).toEqual(['1']);
    session.close();
    expect(await sessionsOfZzc(server)).toEqual(['0']);
  });

  it('its uncommitted work is rolled back and its row locks are released', async () => {
    const { server, client } = await buildLab();
    const session = connectAsZzc(client);
    expect(executeOverOracleNet(session, 'INSERT INTO zzc.orders VALUES (2)').status).toBe(OracleNetCallStatus.Ok);
    expect(executeOverOracleNet(session, 'UPDATE zzc.orders SET n = 10 WHERE n = 1').status).toBe(OracleNetCallStatus.Ok);
    session.close();
    expect(await sysdba(server, ['SELECT n FROM zzc.orders FOR UPDATE NOWAIT;', 'SELECT COUNT(*) FROM v$lock WHERE type = \'TM\' AND sid <> SYS_CONTEXT(\'USERENV\', \'SID\');'])).toEqual(['1', '0']);
  });

  it('the audit trail closes it with action 102, LOGOFF BY CLEANUP, and its logoff time', async () => {
    const { server, client } = await buildLab();
    connectAsZzc(client).close();
    expect(await sysdba(server, ["SELECT action || ' ' || action_name FROM dba_audit_trail WHERE username = 'ZZC' ORDER BY action;"]))
      .toEqual(['100 LOGON', '102 LOGOFF BY CLEANUP']);
    expect(await sysdba(server, ["SELECT action_name || ' ' || NVL2(logoff_time, 'closed', 'open') FROM dba_audit_session WHERE username = 'ZZC' ORDER BY action_name DESC;"]))
      .toEqual(['LOGON closed', 'LOGOFF BY CLEANUP closed']);
  });

  it('a BEFORE LOGOFF trigger does not fire for it', async () => {
    const { server, client } = await buildLab();
    connectAsZzc(client).close();
    expect(await sessionsOfZzc(server)).toEqual(['0']);
    expect(logoffFirings(server)).toBe(0);
  });

  it('WITNESS — a client that logs off commits, is audited LOGOFF and fires the trigger', async () => {
    const { server, client } = await buildLab();
    const session = connectAsZzc(client);
    executeOverOracleNet(session, 'INSERT INTO zzc.orders VALUES (2)');
    callOverOracleNet(session, { call: OracleNetCallId.Logoff, body: {} });
    session.close();
    expect(await sessionsOfZzc(server)).toEqual(['0']);
    expect(await sysdba(server, ['SELECT COUNT(*) FROM zzc.orders;'])).toEqual(['2']);
    expect(logoffFirings(server)).toBe(1);
    expect(await sysdba(server, ["SELECT action_name FROM dba_audit_trail WHERE username = 'ZZC' AND action_name LIKE 'LOGOFF%';"])).toEqual(['LOGOFF']);
  });
});
