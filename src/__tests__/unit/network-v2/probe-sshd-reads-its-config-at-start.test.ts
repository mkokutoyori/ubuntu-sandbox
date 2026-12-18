/**
 * sshd reads /etc/ssh/sshd_config every time it starts, not only on restart or reload. Measured on the simulator: the SSH server context was
 * rebuilt from the file on `linux.service.restarted` and `linux.service.reloaded` only, so `systemctl stop ssh`, an edit, then `systemctl start
 * ssh` kept the old policy, and a machine reopened through the Import button (its units stopped, its disk restored, its units started again)
 * served the policy it had before the disk was restored: the Linux security book's server, saved with `PermitRootLogin yes`, refused root
 * after the import until ssh was restarted by hand. OpenSSH 8.9 (sshd.c main) parses the configuration file at each launch.
 * Discriminated with git stash on src/network: 2 of the 3 cases fall; the witness (`systemctl restart ssh` applies the edit) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { linuxPair } from '../../support/linuxPair';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

async function rootOverSsh(): Promise<{ login: () => Promise<string>; server: ReturnType<typeof linuxPair>['b'] }> {
  const { a, b } = linuxPair();
  await b.executeCommand("echo 'root:Fenetre-Ouverte-7' | sudo chpasswd");
  await b.executeCommand("sudo sed -i 's/^#\\?PermitRootLogin .*/PermitRootLogin yes/' /etc/ssh/sshd_config");
  await b.executeCommand('sudo systemctl restart ssh');
  return { server: b, login: () => a.executeCommand('sshpass -p Fenetre-Ouverte-7 ssh -o StrictHostKeyChecking=no root@10.0.0.2 hostname') };
}

describe('sshd reads its configuration when it starts', () => {
  it('WITNESS: a restart applies the edited policy', async () => {
    const { server, login } = await rootOverSsh();
    expect(await login()).toMatch(/^B$/m);
    await server.executeCommand("sudo sed -i 's/^PermitRootLogin .*/PermitRootLogin no/' /etc/ssh/sshd_config");
    await server.executeCommand('sudo systemctl restart ssh');
    expect(await login()).toMatch(/Permission denied/);
  });

  it('stop, edit, start applies the edited policy', async () => {
    const { server, login } = await rootOverSsh();
    await server.executeCommand('sudo systemctl stop ssh');
    await server.executeCommand("sudo sed -i 's/^PermitRootLogin .*/PermitRootLogin no/' /etc/ssh/sshd_config");
    await server.executeCommand('sudo systemctl start ssh');
    expect(await login()).toMatch(/Permission denied/);
  });

  it('a policy written while sshd is stopped is the one it serves after starting', async () => {
    const { server, login } = await rootOverSsh();
    await server.executeCommand("sudo sed -i 's/^PermitRootLogin .*/PermitRootLogin no/' /etc/ssh/sshd_config");
    await server.executeCommand('sudo systemctl restart ssh');
    await server.executeCommand('sudo systemctl stop ssh');
    await server.executeCommand("sudo sed -i 's/^PermitRootLogin .*/PermitRootLogin yes/' /etc/ssh/sshd_config");
    await server.executeCommand('sudo systemctl start ssh');
    expect(await login()).toMatch(/^B$/m);
  });
});
