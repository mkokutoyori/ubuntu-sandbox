/**
 * Probe — a RADIUS server answers a client that is NOT on its own link
 * through its gateway (RFC 2865 §3: the reply goes back to the request's
 * source address; IP routing decides the next hop), and radtest/radclient
 * exist on a LinuxPC once freeradius-utils is installed (the clients moved
 * from LinuxServer to LinuxMachine, they were not Server-specific).
 * Discriminated with `git stash push -q -- src/network`: 3 of 3 cases fall on
 * the base (no radtest on a PC; the server ARPed the off-link client itself).
 * Pass either way: none.
 */
import { describe, it, expect } from 'vitest';
import { createDevice } from '@/network/devices/DeviceFactory';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { type Cli, taper } from './fortigateBatteryHarness';

async function lab() {
  const fw = createDevice('firewall-fortinet', 0, 0) as unknown as Cli;
  const pc = new LinuxPC('linux-pc', 'PC');
  const radius = new LinuxServer('linux-server', 'RAD');
  pc.powerOn();
  radius.powerOn();
  new Cable('c1').connect(pc.getPort('eth0') as never, fw.getPort('port1') as never);
  new Cable('c2').connect(radius.getPort('eth0') as never, fw.getPort('wan1') as never);
  await taper(fw, [
    'config system interface',
    'edit port1', 'set mode static', 'set ip 192.168.7.1 255.255.255.0', 'next',
    'edit wan1', 'set mode static', 'set ip 10.7.0.1 255.255.255.0', 'next', 'end',
    'config firewall policy', 'edit 1', 'set srcintf "port1"', 'set dstintf "wan1"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set action accept', 'set service "ALL"', 'next', 'end',
  ]);
  await taper(pc as unknown as Cli, ['sudo ip link set eth0 up', 'sudo ip addr add 192.168.7.10/24 dev eth0', 'sudo ip route add default via 192.168.7.1']);
  await taper(radius as unknown as Cli, ['sudo ip link set eth0 up', 'sudo ip addr add 10.7.0.50/24 dev eth0', 'sudo ip route add default via 10.7.0.1']);
  await radius.executeCommand('printf \'client lab {\\n\\tipaddr = 192.168.7.0/24\\n\\tsecret = S3cret\\n}\\n\' > /etc/freeradius/3.0/clients.conf');
  await radius.executeCommand('printf \'bob Cleartext-Password := "BobPassword"\\n\' > /etc/freeradius/3.0/users');
  await radius.executeCommand('systemctl restart freeradius');
  return { pc, radius };
}

describe('RADIUS across a gateway', () => {
  it('radtest on a PC reaches the server and gets Access-Accept', async () => {
    const { pc } = await lab();
    expect(await pc.executeCommand('radtest bob BobPassword 10.7.0.50 1812 S3cret')).toContain('Received Access-Accept');
  });

  it('a wrong password is answered with Access-Reject', async () => {
    const { pc } = await lab();
    expect(await pc.executeCommand('radtest bob wrong 10.7.0.50 1812 S3cret')).toContain('Received Access-Reject');
  });

  it('radclient acct is answered with an Accounting-Response', async () => {
    const { pc } = await lab();
    const out = await pc.executeCommand('radclient -r 1 10.7.0.50:1813 acct S3cret <<EOF\nAcct-Status-Type = Start\nAcct-Session-Id = "S1"\nUser-Name = "bob"\nEOF');
    expect(out).toMatch(/Accounting-Response/);
  });
});
