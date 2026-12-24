/**
 * Probe — VRF-lite on a Catalyst (official_docs Catalyst 9600:
 * `vrf definition`, `rd`, `route-target`, `address-family ipv4`,
 * `vrf forwarding`, `show ip route vrf`). Interface membership is enforced by
 * the SVI plane: a connected route in a VRF is looked up only for packets that
 * arrived on a member of the same VRF, the global table loses the member
 * interface, and `show ip route vrf NAME` lists only its members. Per-VRF
 * static routes and route leaking between VRFs are not built (TODO.md).
 * Discriminated with `git stash push -q -- src/network`: 4 of 7 cases fall on
 * the base. Pass either way: the witness that two plain (global) routed
 * subnets reach each other, the same-VRF reach and the member answering its own
 * host (the base keeps no VRF at all, so nothing there can contradict them).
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

async function lab(vrfs: { a?: string; b?: string }) {
  const sw = new CiscoSwitch('switch-cisco', 'SW', 8, 0, 0);
  sw.powerOn();
  const hosts = [new LinuxPC('linux-pc', 'A'), new LinuxPC('linux-pc', 'B')];
  hosts.forEach((host, i) => new Cable(`c${i}`).connect(host.getPorts()[0], sw.getPort(`FastEthernet0/${i + 1}`)!));
  const lines = ['enable', 'configure terminal', 'ip routing'];
  for (const name of new Set([vrfs.a, vrfs.b].filter((v): v is string => v !== undefined))) {
    lines.push(`vrf definition ${name}`, `rd 65000:${name === 'RED' ? 1 : 2}`, 'route-target export 65000:1', 'address-family ipv4', 'exit-address-family', 'exit');
  }
  const port = (n: number, vrf: string | undefined, net: number) => [
    `interface FastEthernet0/${n}`, 'no switchport', ...(vrf === undefined ? [] : [`vrf forwarding ${vrf}`]),
    `ip address 10.${net}.0.1 255.255.255.0`, 'no shutdown', 'exit',
  ];
  lines.push(...port(1, vrfs.a, 1), ...port(2, vrfs.b, 2), 'end');
  for (const line of lines) await sw.executeCommand(line);
  await hosts[0].executeCommand('sudo ip addr add 10.1.0.10/24 dev eth0; sudo ip route add default via 10.1.0.1');
  await hosts[1].executeCommand('sudo ip addr add 10.2.0.10/24 dev eth0; sudo ip route add default via 10.2.0.1');
  return { sw, hosts };
}

describe('VRF-lite on a Catalyst', () => {
  it('witness: two global routed subnets reach each other', async () => {
    const { hosts } = await lab({});
    expect(await hosts[0].executeCommand('ping -c1 -W1 10.2.0.10')).toMatch(/1 received/);
  });

  it('two interfaces in different VRFs cannot reach each other', async () => {
    const { hosts } = await lab({ a: 'RED', b: 'BLUE' });
    expect(await hosts[0].executeCommand('ping -c1 -W1 10.2.0.10')).toMatch(/0 received|100% packet loss|Unreachable/);
  });

  it('two interfaces in the same VRF reach each other', async () => {
    const { hosts } = await lab({ a: 'RED', b: 'RED' });
    expect(await hosts[0].executeCommand('ping -c1 -W1 10.2.0.10')).toMatch(/1 received/);
  });

  it('a member interface still answers its own host inside the VRF', async () => {
    const { hosts } = await lab({ a: 'RED', b: 'BLUE' });
    expect(await hosts[0].executeCommand('ping -c1 -W1 10.1.0.1')).toMatch(/1 received/);
  });

  it('show ip route vrf lists only the members of that VRF', async () => {
    const { sw } = await lab({ a: 'RED', b: 'BLUE' });
    const red = await sw.executeCommand('show ip route vrf RED');
    expect(red).toContain('Routing Table: RED');
    expect(red).toMatch(/C\s+10\.1\.0\.0\/24 is directly connected, Fa?s?t?E?t?h?e?r?n?e?t?0\/1/);
    expect(red).not.toContain('10.2.0.0');
  });

  it('the global table no longer carries a VRF member', async () => {
    const { sw } = await lab({ a: 'RED', b: 'BLUE' });
    expect(await sw.executeCommand('show ip route')).not.toContain('10.1.0.0');
  });

  it('renders the membership and the VRF attributes in running-config', async () => {
    const { sw } = await lab({ a: 'RED', b: 'BLUE' });
    const config = await sw.executeCommand('show running-config');
    expect(config).toContain('vrf definition RED');
    expect(config).toContain(' rd 65000:1');
    expect(await sw.executeCommand('show running-config interface FastEthernet0/1')).toContain(' vrf forwarding RED');
  });
});
