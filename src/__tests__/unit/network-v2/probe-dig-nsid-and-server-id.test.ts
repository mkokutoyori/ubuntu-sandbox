/**
 * EDNS NSID (RFC 5001): `dig +nsid` sends an empty NSID option and prints the answer under the OPT pseudosection as `; NSID: 6e 73 31 ("ns1")` (lib/dns/message.c
 * dns_message_pseudosectiontotext, BIND 9.18.12: each byte as %02x followed by a space, then the printable form between parentheses and quotes); named answers it with the
 * `server-id` option (`none` by default, `hostname`, or a string), a query without the option getting nothing. The option was accepted by neither side.
 * Discriminated with git stash on src/network: 3 of the 4 cases fall; the witness (no +nsid, no server-id) passes either way.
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

async function lab(option: string): Promise<LinuxPC> {
  const pc = new LinuxPC('linux-pc', 'PC1');
  const server = new LinuxServer('linux-server', 'NS1');
  pc.configureInterface('eth0', new IPAddress('10.0.1.2'), new SubnetMask('255.255.255.0'));
  server.configureInterface('eth0', new IPAddress('10.0.1.10'), new SubnetMask('255.255.255.0'));
  new Cable('c1').connect(pc.getPort('eth0')!, server.getPort('eth0')!);
  vfsOf(server).writeFile('/etc/bind/named.conf', `options { directory "/var/cache/bind"; recursion no; allow-query { any; }; ${option} };\nzone "bank.test" { type primary; file "/etc/bind/db.bank.test"; };\n`, 0, 0, 0o022);
  vfsOf(server).writeFile('/etc/bind/db.bank.test', '$TTL 300\n@ IN SOA ns1.bank.test. root.bank.test. 1 3600 600 86400 300\n@ IN NS ns1.bank.test.\nns1 IN A 10.0.1.10\nwww IN A 10.0.1.80\n', 0, 0, 0o022);
  await server.executeCommand('systemctl start named');
  return pc;
}

describe('NSID', () => {
  it('WITNESS: without +nsid nothing is printed, with no server-id nothing is answered', async () => {
    expect(await (await lab('server-id "ns1";')).executeCommand('dig @10.0.1.10 www.bank.test')).not.toContain('NSID');
    expect(await (await lab('')).executeCommand('dig @10.0.1.10 www.bank.test +nsid')).not.toContain('NSID');
  });

  it('server-id "ns1" is answered as hexadecimal bytes and text', async () => {
    expect(await (await lab('server-id "ns1";')).executeCommand('dig @10.0.1.10 www.bank.test +nsid')).toContain('; NSID: 6e 73 31 ("ns1")');
  });

  it('server-id hostname answers the host name of the server', async () => {
    expect(await (await lab('server-id hostname;')).executeCommand('dig @10.0.1.10 www.bank.test +nsid')).toContain('; NSID: 4e 53 31 ("NS1")');
  });

  it('the NSID line sits in the OPT pseudosection right after the EDNS line, and the COOKIE line follows it', async () => {
    const output = await (await lab('server-id "ns1";')).executeCommand('dig @10.0.1.10 www.bank.test +nsid');
    expect(output).toMatch(/;; OPT PSEUDOSECTION:\n; EDNS: version: 0, flags:; udp: \d+\n; NSID: 6e 73 31 \("ns1"\)\n; COOKIE: [0-9a-f]{48} \(good\)\n;; QUESTION SECTION:/);
  });
});
