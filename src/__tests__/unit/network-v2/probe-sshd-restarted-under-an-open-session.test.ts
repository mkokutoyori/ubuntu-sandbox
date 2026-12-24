/**
 * MEASURED: when ssh was restarted while a session was open, the new listener was
 * registered under the pid of the session's own sshd, and closed with that session:
 * `systemctl is-active ssh` said active and port 22 refused everyone.
 * DISCRIMINATION: 1 of the 2 cases falls before; the other is the WITNESS (a restart
 * with no session open).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';

beforeEach(() => { EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); });

async function lab() {
  const [server, client] = [new LinuxServer('linux-server', 'SRV', 0, 0), new LinuxServer('linux-server', 'CLI', 0, 0)];
  new Cable('c').connect(server.getPort('eth0')!, client.getPort('eth0')!);
  await server.executeCommand("ip addr add 10.0.0.1/24 dev eth0; echo root:pw | chpasswd; sed -i 's/^#PermitRootLogin.*/PermitRootLogin yes/' /etc/ssh/sshd_config; systemctl restart ssh");
  await client.executeCommand('ip addr add 10.0.0.2/24 dev eth0');
  return { server, ssh: (command: string) => client.executeCommand(`sshpass -p pw ssh -o StrictHostKeyChecking=no root@10.0.0.1 '${command}'`) };
}

describe('sshd', () => {
  it('WITNESS: still answers after a restart', async () => {
    const { server, ssh } = await lab();
    await server.executeCommand('systemctl restart ssh');
    expect(await ssh('hostname')).toContain('SRV');
  });

  it('still answers after a restart asked from inside a session', async () => {
    const { server, ssh } = await lab();
    await ssh('systemctl restart ssh');
    expect(await server.executeCommand('ss -tln | grep -c :22')).toContain('2');
    expect(await ssh('hostname')).toContain('SRV');
  });
});
