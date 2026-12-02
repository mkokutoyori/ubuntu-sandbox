/**
 * Probe — VRRP on a Catalyst (official_docs Catalyst 9600: VRRP configured on
 * routed interfaces as well as SVIs). Two defects: the Master elected on an
 * SVI never answered an ICMP echo to its virtual address nor took frames sent
 * to the virtual MAC (the router side did, via ownsVip/ownsVirtualMac; the
 * SVI plane never asked), and `vrrp` was refused on a routed port. A routed
 * port is an SVI over an internal VLAN, so the same agent serves it and the
 * views name the port (`Fa0/1`), in `show vrrp brief` and in running-config.
 * Discriminated with `git stash push -q -- src/network`: 5 of 5 cases fall on
 * the base. Pass either way: none.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

async function lab(routed: boolean) {
  const sw = new CiscoSwitch('switch-cisco', 'SW', 8, 0, 0);
  sw.powerOn();
  const host = new LinuxPC('linux-pc', 'A');
  new Cable('c1').connect(host.getPorts()[0], sw.getPort('FastEthernet0/1')!);
  const interfaceLines = routed
    ? ['interface FastEthernet0/1', 'no switchport', 'ip address 10.1.0.1 255.255.255.0', 'no shutdown']
    : ['interface Vlan1', 'ip address 10.1.0.1 255.255.255.0', 'no shutdown'];
  for (const line of ['enable', 'configure terminal', 'ip routing', ...interfaceLines, 'vrrp 10 ip 10.1.0.254', 'vrrp 10 priority 120', 'end']) {
    await sw.executeCommand(line);
  }
  await host.executeCommand('sudo ip addr add 10.1.0.10/24 dev eth0');
  return { sw, host };
}

describe('VRRP master on a Catalyst', () => {
  it('answers ICMP echo sent to the virtual address on an SVI', async () => {
    const { host } = await lab(false);
    expect(await host.executeCommand('ping -c1 -W1 10.1.0.254')).toMatch(/1 received/);
  });

  it('accepts the group on a routed port', async () => {
    const { sw } = await lab(true);
    expect(await sw.executeCommand('show vrrp brief')).toMatch(/^Fa0\/1\s+10\s+120\s+3000\s+N\s+Y\s+Master\s+10\.1\.0\.1\s+10\.1\.0\.254$/m);
  });

  it('answers ICMP echo sent to the virtual address on a routed port', async () => {
    const { host } = await lab(true);
    expect(await host.executeCommand('ping -c1 -W1 10.1.0.254')).toMatch(/1 received/);
  });

  it('renders the group under the routed port in running-config', async () => {
    const { sw } = await lab(true);
    const out = await sw.executeCommand('show running-config interface FastEthernet0/1');
    expect(out).toContain(' vrrp 10 ip 10.1.0.254');
    expect(out).toContain(' vrrp 10 priority 120');
  });

  it('still refuses a plain switchport', async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW', 8, 0, 0);
    for (const line of ['enable', 'configure terminal', 'interface FastEthernet0/2']) await sw.executeCommand(line);
    expect(await sw.executeCommand('vrrp 10 ip 10.9.0.254')).toContain('VRRP is valid on SVI (Vlan) and routed interfaces only.');
  });
});
