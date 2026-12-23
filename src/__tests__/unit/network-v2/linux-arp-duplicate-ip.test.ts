/*
 * A gratuitous ARP claiming an address another host already holds.
 *
 * The test used to demand a kernel line `IPv4: 10.0.0.1 duplicate arp reply received from <mac> on eth0` in /var/log/syslog of both hosts. No Linux writes
 * it: net/ipv4/arp.c at tag v5.15 (the kernel the simulator announces, 5.15.0-130) carries a single message, a pr_debug about a unicast probe in
 * NUD_INVALID, and IPv4 duplicate address detection belongs to the daemon that configured the address, off by default in systemd-networkd 249
 * (DuplicateAddressDetection= defaults to ipv6). The line was invented by PortActivityLogProjection, which no longer writes it.
 *
 * What stays true is the observation: the defender's stack sees the conflicting frame (host.arp.ip-conflict on its own bus, the WITNESS that the
 * lab does produce a conflict), and neither host's syslog carries a line about it. Measured before the change: the two silence cases fell (the
 * invented line was there); the witness and "two hosts on different IPs" pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

describe('Duplicate IPv4 announced by gratuitous ARP', () => {
  let pc: LinuxPC;
  let srv: LinuxServer;

  beforeEach(async () => {
    EquipmentRegistry.resetInstance();
    pc = new LinuxPC('linux-pc', 'pc1', 0, 0);
    srv = new LinuxServer('linux-server', 'srv1', 0, 0);
    const sw = new CiscoSwitch('switch-cisco', 'sw', 8, 0, 0);
    [pc, srv, sw].forEach((d) => d.powerOn());
    new Cable('c1').connect(pc.getPort('eth0')!, sw.getPort('FastEthernet0/1')!);
    new Cable('c2').connect(srv.getPort('eth0')!, sw.getPort('FastEthernet0/2')!);
    await pc.executeCommand('sudo ifconfig eth0 10.0.0.1');
  });

  async function claim(address: string): Promise<void> {
    await srv.executeCommand(`sudo ifconfig eth0 ${address}`);
    await srv.executeCommand(`arping -U -c 1 -I eth0 ${address}`);
  }

  it('WITNESS: the defender stack sees the conflicting announcement', async () => {
    const conflicts: Array<{ ip: string; foreignMac: string }> = [];
    pc.getBus().subscribe('host.arp.ip-conflict', (event) => conflicts.push(event.payload));
    await claim('10.0.0.1');
    const srvMac = (await srv.executeCommand('cat /sys/class/net/eth0/address')).trim().toLowerCase();
    expect(conflicts.map((c) => [c.ip, c.foreignMac.toLowerCase()])).toContainEqual(['10.0.0.1', srvMac]);
  });

  it('the defender kernel writes no line about the conflict', async () => {
    await claim('10.0.0.1');
    const log = await pc.executeCommand('cat /var/log/syslog');
    expect(log).toContain('kernel:');
    expect(log).not.toMatch(/10\.0\.0\.1/);
  });

  it('the announcing host writes no line about it either', async () => {
    await claim('10.0.0.1');
    const log = await srv.executeCommand('cat /var/log/syslog');
    expect(log).toContain('kernel:');
    expect(log).not.toMatch(/IPv4: 10\.0\.0\.1/);
  });

  it('two hosts on different IPs do NOT trigger conflict', async () => {
    await claim('10.0.0.2');
    const log = await pc.executeCommand('cat /var/log/syslog');
    expect(log).not.toMatch(/IPv4: 10\.0\.0\..*conflict|IPv4: 10\.0\.0\..*inactive/i);
  });
});
