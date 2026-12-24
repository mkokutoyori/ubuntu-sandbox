/**
 * `dig @host name`: the server given by NAME is resolved by the machine's resolver (rule 1b) and the SERVER line of the statistics keeps the name in parentheses
 * (`;; SERVER: 10.0.1.10#53(ns1.bank.test) (UDP)`); a name that does not resolve is `dig: couldn't get address for 'host': not found` on stderr and ends dig before any query
 * (bin/dig/dig.c parse_args: getaddresses(lookup, name, NULL) then dighost.c getaddresses: fatal("couldn't get address for '%s': %s", ...), BIND 9.18.12). The simulator printed the
 * banner and `;; no servers could be reached` for any server that was not an IP literal. Not covered: the exit status of the failure (10).
 * Discriminated with git stash on src/network: the 2 cases fall; the witness (an IP literal) passes either way (checked).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters, MACAddress } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const vfsOf = (machine: LinuxPC | LinuxServer): VirtualFileSystem => (machine as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;

async function lab(): Promise<{ pc: LinuxPC }> {
  const pc = new LinuxPC('linux-pc', 'PC1');
  const server = new LinuxServer('linux-server', 'NS1');
  pc.configureInterface('eth0', new IPAddress('10.0.1.2'), new SubnetMask('255.255.255.0'));
  server.configureInterface('eth0', new IPAddress('10.0.1.10'), new SubnetMask('255.255.255.0'));
  new Cable('c1').connect(pc.getPort('eth0')!, server.getPort('eth0')!);
  vfsOf(server).writeFile('/etc/bind/named.conf', 'options { directory "/var/cache/bind"; recursion no; allow-query { any; }; };\nzone "bank.test" { type primary; file "/etc/bind/db.bank.test"; };\n', 0, 0, 0o022);
  vfsOf(server).writeFile('/etc/bind/db.bank.test', '$TTL 300\n@ IN SOA ns1.bank.test. root.bank.test. 1 3600 600 86400 300\n@ IN NS ns1.bank.test.\nns1 IN A 10.0.1.10\nwww IN A 10.0.1.80\n', 0, 0, 0o022);
  await server.executeCommand('systemctl start named');
  vfsOf(pc).writeFile('/etc/hosts', '127.0.0.1 localhost\n10.0.1.10 ns1.bank.test\n', 0, 0, 0o022);
  return { pc };
}

describe('dig @name', () => {
  it('WITNESS: an IP literal still works', async () => {
    const { pc } = await lab();
    expect((await pc.executeCommand('dig @10.0.1.10 www.bank.test +short')).trim()).toBe('10.0.1.80');
  });

  it('a server given by name is resolved and shown with its name', async () => {
    const { pc } = await lab();
    const output = await pc.executeCommand('dig @ns1.bank.test www.bank.test');
    expect(output).toContain('www.bank.test.\t\t300\tIN\tA\t10.0.1.80');
    expect(output).toContain(';; SERVER: 10.0.1.10#53(ns1.bank.test) (UDP)');
  });

  it('a name that does not resolve ends dig with the fatal message and no banner', async () => {
    const { pc } = await lab();
    expect((await pc.executeCommand('dig @nosuch.bank.test www.bank.test')).trim()).toBe("dig: couldn't get address for 'nosuch.bank.test': not found");
  });
});
