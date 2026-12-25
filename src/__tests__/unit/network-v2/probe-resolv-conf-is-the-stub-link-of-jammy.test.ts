/**
 * /etc/resolv.conf of an Ubuntu 22.04 is a link to ../run/systemd/resolve/stub-resolv.conf (listing of the jammy cloud image; systemd v249 src/resolve/resolved-resolv-conf.c writes
 * the two files of /run/systemd/resolve). networkd, DHCP leases and Router Advertisements hand their servers to resolved; none of them writes /etc/resolv.conf.
 * Measured before the change: the file was an empty regular file, networkd and the DHCP client edited it under a heading systemd never writes ("managed by systemd-networkd"),
 * `resolvectl status` said `foreign`, and a saved topology whose operator replaced the link by a file was reopened through the link, into /run, and lost it.
 * Replaces the two fusion probes, whose premise (a daemon that merges its entries into a static file) does not exist on this release.
 * Discriminated in a worktree of the former state: 5 of 8 cases fall. The 3 that pass either way: the WITNESS (an ordinary file saved and reopened), the servers networkctl prints for
 * a leased link, and the link replaced by a file (it was a file before; the case guards the import, which now has to remove the link first).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';

const STATIC_FILE = 'sudo sh -c "rm /etc/resolv.conf; echo nameserver 9.9.9.9 > /etc/resolv.conf"';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.getInstance().clear();
});

async function leased(prepare: string | null = null): Promise<LinuxPC> {
  const router = new CiscoRouter('DHCP');
  const pc = new LinuxPC('linux-pc', 'PC1');
  router.configureInterface('GigabitEthernet0/0', new IPAddress('192.168.1.1'), new SubnetMask('255.255.255.0'));
  for (const line of ['enable', 'configure terminal', 'ip dhcp pool LAN', 'network 192.168.1.0 255.255.255.0', 'default-router 192.168.1.1', 'dns-server 10.3.3.10', 'domain-name acme.example', 'end']) {
    await router.executeCommand(line);
  }
  new Cable('c1').connect(router.getPort('GigabitEthernet0/0')!, pc.getPort('eth0')!);
  if (prepare !== null) await pc.executeCommand(prepare);
  await pc.executeCommand('sudo dhclient eth0');
  return pc;
}

describe('/etc/resolv.conf on an Ubuntu 22.04', () => {
  it('is the link to the stub file of resolved', async () => {
    const pc = new LinuxPC('linux-pc', 'PC1');
    expect(await pc.executeCommand('readlink /etc/resolv.conf')).toBe('../run/systemd/resolve/stub-resolv.conf');
    expect(await pc.executeCommand('grep -v ^# /etc/resolv.conf')).toBe('\nnameserver 127.0.0.53\noptions edns0 trust-ad\nsearch .');
    expect(await pc.executeCommand('resolvectl status')).toContain('resolv.conf mode: stub');
  });

  it('a lease reaches resolved, and the link stays a link', async () => {
    const pc = await leased();
    expect(await pc.executeCommand('grep -v ^# /run/systemd/resolve/resolv.conf')).toBe('\nnameserver 10.3.3.10\nsearch acme.example');
    expect(await pc.executeCommand('tail -3 /etc/resolv.conf')).toBe('nameserver 127.0.0.53\noptions edns0 trust-ad\nsearch acme.example');
  });

  it('a released lease is taken back from resolved', async () => {
    const pc = await leased();
    await pc.executeCommand('sudo dhclient -r eth0');
    expect(await pc.executeCommand('cat /run/systemd/resolve/resolv.conf')).toContain('# No DNS servers known.');
  });

  it('a static file is left as the operator wrote it', async () => {
    const pc = await leased(STATIC_FILE);
    expect(await pc.executeCommand('cat /etc/resolv.conf')).toBe('nameserver 9.9.9.9');
    expect(await pc.executeCommand('resolvectl status')).toContain('resolv.conf mode: foreign');
  });

  it('networkctl prints the servers of the link, whatever /etc/resolv.conf holds', async () => {
    const pc = await leased(STATIC_FILE);
    expect(await pc.executeCommand('networkctl status eth0')).toMatch(/DNS: 10\.3\.3\.10$/m);
  });
});

describe('a saved topology', () => {
  const reopened = async (saved: unknown) => {
    EquipmentRegistry.getInstance().clear();
    const { deviceInstances } = await importTopology(saved as Parameters<typeof importTopology>[0]);
    return [...deviceInstances.values()][0] as LinuxServer;
  };
  const saved = async (...commands: string[]) => {
    const server = new LinuxServer('linux-server', 'S', 0, 0);
    for (const command of commands) await server.executeCommand(command);
    return exportTopology('P', new Map([[server.getId(), server]]), []);
  };

  it('WITNESS: a file that never was a link comes back as written', async () => {
    const server = await reopened(await saved('echo hello > /etc/marker'));
    expect(await server.executeCommand('cat /etc/marker')).toBe('hello');
  });

  it('a link the operator replaced by a file comes back as a file', async () => {
    const server = await reopened(await saved('rm /etc/resolv.conf', 'echo nameserver 9.9.9.9 > /etc/resolv.conf'));
    expect(await server.executeCommand('cat /etc/resolv.conf')).toBe('nameserver 9.9.9.9');
    expect(await server.executeCommand('stat -c %F /etc/resolv.conf')).toBe('regular file');
  });

  it('a file written by the former networkd of the simulator gives way to the link', async () => {
    const topology = await saved('rm /etc/resolv.conf', 'printf "# This file is managed by systemd-networkd.\\n# Do not edit.\\nnameserver 10.0.0.1\\n" > /etc/resolv.conf');
    const server = await reopened(topology);
    expect(await server.executeCommand('readlink /etc/resolv.conf')).toBe('../run/systemd/resolve/stub-resolv.conf');
  });
});

describe('the resolver of a machine that starts', () => {
  const NETPLAN = 'network:\\n  version: 2\\n  ethernets:\\n    eth0:\\n      addresses: [10.0.0.2/24]\\n      nameservers: {search: [lab.lan], addresses: [10.0.0.1]}\\n';

  it('knows the servers netplan declares as soon as a saved topology is opened', async () => {
    const server = new LinuxServer('linux-server', 'S', 0, 0);
    await server.executeCommand(`printf '${NETPLAN}' > /etc/netplan/00-installer-config.yaml; netplan apply`);
    EquipmentRegistry.getInstance().clear();
    const { deviceInstances } = await importTopology(exportTopology('P', new Map([[server.getId(), server]]), []));
    const reopened = [...deviceInstances.values()][0] as LinuxServer;
    expect(await reopened.executeCommand('grep -v ^# /run/systemd/resolve/resolv.conf')).toBe('\nnameserver 10.0.0.1\nsearch lab.lan');
  });

  it('a name no server can answer for is a temporary failure, as res_search says of a SERVFAIL', async () => {
    const pc = new LinuxPC('linux-pc', 'PC1');
    expect(await pc.executeCommand('ping -c1 www.example.com')).toBe('ping: www.example.com: Temporary failure in name resolution');
    expect(await pc.executeCommand('ping -c1 intranet')).toBe('ping: intranet: Temporary failure in name resolution');
  });
});
