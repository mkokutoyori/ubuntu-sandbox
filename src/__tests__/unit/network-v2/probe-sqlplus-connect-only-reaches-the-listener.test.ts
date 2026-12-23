/*
 * Reference: SQL*Plus 19c with a connect identifier and no SQL on its input (`sqlplus -S user/pass@host:port/service`): the client connects before it reads its input, so the
 * listener's refusal reaches the user whether or not a statement follows — ORA-12514 for a service the listener does not know, ORA-01017 for a wrong password, ORA-12541 when
 * nothing listens on the port; with the right credentials and -S nothing is printed. The statement-carrying form already did this over the wire.
 * Before this change a connect-only call on a Linux machine never left the host: it answered "ORA-12162: TNS:net service name is incorrectly specified" and
 * "SP2-0157: unable to CONNECT to ORACLE after 3 attempts" whatever the service, so a probe of the listener from a client (battery 03, case 141) could not see ORA-12514.
 *
 * Measured against the commit before (git stash push -- src/network): 5 cases, 4 fall, 1 passes either way: the WITNESS (the same call with a statement on stdin already
 * reached the listener and printed ORA-12514).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { Cable } from '@/network/hardware/Cable';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.clear();
});

async function lab() {
  const client = new LinuxPC('linux-pc', 'PC1');
  const server = new LinuxServer('linux-server', 'DB1');
  client.powerOn();
  server.powerOn();
  new Cable('c1').connect(client.getPort('eth0')!, server.getPort('eth0')!);
  await client.executeCommand('sudo ip link set eth0 up');
  await client.executeCommand('sudo ip addr add 10.0.9.1/24 dev eth0');
  await server.executeCommand('sudo ip link set eth0 up');
  await server.executeCommand('sudo ip addr add 10.0.9.2/24 dev eth0');
  await server.executeCommand('systemctl start oracle-ohasd');
  return { client, server };
}

describe('witness', () => {
  it('WITNESS the same call with a statement on stdin reaches the listener and gets ORA-12514', async () => {
    const { client } = await lab();
    expect(await client.executeCommand('echo "select 1 from dual;" | sqlplus -S system/oracle@10.0.9.2:1521/NO_SUCH_SERVICE')).toMatch(/ORA-12514: TNS:listener does not currently know of service requested in connect\ndescriptor/);
  });
});

describe('connect only', () => {
  it('an unknown service is ORA-12514', async () => {
    const { client } = await lab();
    expect(await client.executeCommand('sqlplus -S system/oracle@10.0.9.2:1521/NO_SUCH_SERVICE')).toMatch(/ORA-12514/);
  });

  it('a wrong password is ORA-01017', async () => {
    const { client } = await lab();
    expect(await client.executeCommand('sqlplus -S system/not_the_password@10.0.9.2:1521/ORCL')).toMatch(/ORA-01017/);
  });

  it('a port nobody listens on is ORA-12541', async () => {
    const { client } = await lab();
    expect(await client.executeCommand('sqlplus -S system/oracle@10.0.9.2:1599/ORCL')).toMatch(/ORA-12541/);
  });

  it('the right credentials print nothing under -S, and the same on the server itself', async () => {
    const { client, server } = await lab();
    expect(await client.executeCommand('sqlplus -S system/oracle@10.0.9.2:1521/ORCL')).toBe('');
    expect(await server.executeCommand('sqlplus -S system/oracle@10.0.9.2:1521/NO_SUCH_SERVICE')).toMatch(/ORA-12514/);
  });
});
