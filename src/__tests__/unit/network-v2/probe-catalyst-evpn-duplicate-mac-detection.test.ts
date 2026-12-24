/*
 * Probe: EVPN duplicate MAC detection on a Catalyst (RFC 7432 section 15.1). A MAC that keeps moving between two switches is a loop or a
 * duplicate address; after M moves inside N seconds the switch flags it duplicate, stops advertising it and stops installing the remote one,
 * until the recovery time passes. The algorithm and the defaults are those of FRRouting stable/9.1 (read from GitHub, the open-source
 * implementation of the RFC): bgpd/bgp_evpn_private.h `EVPN_DAD_DEFAULT_MAX_MOVES 5` (its own comment: default from RFC 7432), `EVPN_DAD_DEFAULT_TIME 180`,
 * `EVPN_DAD_DEFAULT_AUTO_RECOVERY_TIME 1800`, and zebra/zebra_evpn_mac.c `zebra_evpn_dup_addr_detect_for_mac` (a counter reset when the window
 * passes, the MAC flagged at the M-th move). Differences, stated: FRR makes the freeze optional and off by default, here it is always
 * on (the RFC's purpose), and a move counts when the switch supersedes or takes over a MAC, whichever side it comes from. No IOS XE
 * command or syslog text is sourced (the Catalyst 9600 17.15 reference in the repository has none), so none is invented: the knobs are
 * constants, the observation is the `evpn.mac.duplicate` event and the Logger warning.
 *
 * Measured before the change: 2 of 3 cases fall (no detection, the MAC keeps being advertised); the witness (one move: the MAC is
 * advertised) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

async function cfg(sw: CiscoSwitch, lines: readonly string[]): Promise<void> {
  for (const line of ['enable', 'configure terminal', ...lines, 'end']) await sw.executeCommand(line);
}

const fabric = (own: string, peer: string): string[] => [
  'vlan 10', 'exit',
  'interface Vlan1', `ip address ${own} 255.255.255.0`, 'no shutdown', 'exit',
  'router bgp 65000', `neighbor ${peer} remote-as 65000`, 'address-family l2vpn evpn', `neighbor ${peer} activate`, 'exit-address-family', 'exit',
  'l2vpn evpn instance 101 vlan-based', 'encapsulation vxlan', 'exit',
  'vlan configuration 10', 'member evpn-instance 101 vni 10101', 'exit',
  'interface nve1', 'source-interface Vlan1', 'host-reachability protocol bgp', 'member vni 10101 ingress-replication', 'exit',
  'interface FastEthernet0/2', 'switchport mode access', 'switchport access vlan 10', 'exit',
  'interface FastEthernet0/3', 'switchport mode access', 'switchport access vlan 10', 'exit',
];

async function lab() {
  const a = new CiscoSwitch('switch-cisco', 'A', 6);
  const b = new CiscoSwitch('switch-cisco', 'B', 6);
  const host = new LinuxPC('linux-pc', 'H', 0, 0);
  for (const device of [a, b, host]) device.powerOn();
  new Cable('ab').connect(a.getPort('FastEthernet0/1') as never, b.getPort('FastEthernet0/1') as never);
  await cfg(a, fabric('10.0.0.1', '10.0.0.2'));
  await cfg(b, fabric('10.0.0.2', '10.0.0.1'));
  await host.executeCommand('sudo ip link set eth0 up');
  await host.executeCommand('sudo ip addr add 10.10.10.1/24 dev eth0');
  const mac = host.getPorts()[0].getMAC().toString().toLowerCase();
  let cable: Cable | null = null;
  const settle = async (): Promise<void> => {
    await host.executeCommand('ping -c 1 10.10.10.9');
    for (const sw of [a, b, a, b]) await sw.executeCommand('show bgp l2vpn evpn summary');
  };
  const moveTo = async (sw: CiscoSwitch): Promise<void> => {
    cable?.disconnect();
    cable = new Cable('h');
    cable.connect(host.getPorts()[0], sw.getPort('FastEthernet0/2') as never);
    await settle();
  };
  return { a, b, mac, moveTo };
}

describe('EVPN duplicate MAC detection', () => {
  it('witness: after a single move the MAC is advertised by the switch that holds it', async () => {
    const { a, mac, moveTo } = await lab();
    await moveTo(a);
    const advertised = (await a.executeCommand('show bgp l2vpn evpn route-type 2')).split('\n')
      .filter((line) => line.includes('[2][10.0.0.1:101]') && line.includes(mac));
    expect(advertised.length).toBeGreaterThan(0);
  });

  it('a MAC that keeps moving between the switches is flagged duplicate after repeated moves', async () => {
    const { a, b, mac, moveTo } = await lab();
    for (let round = 0; round < 10; round += 1) await moveTo(round % 2 === 0 ? a : b);
    expect(a.isDuplicateMac(10101, mac) || b.isDuplicateMac(10101, mac)).toBe(true);
  }, 120_000);

  it('a duplicate MAC is no longer advertised by the switch that flagged it', async () => {
    const { a, b, mac, moveTo } = await lab();
    for (let round = 0; round < 10; round += 1) await moveTo(round % 2 === 0 ? a : b);
    const flagged = a.isDuplicateMac(10101, mac) ? a : b;
    const own = flagged === a ? '10.0.0.1' : '10.0.0.2';
    const advertised = (await flagged.executeCommand('show bgp l2vpn evpn route-type 2')).split('\n')
      .filter((line) => line.includes(`[2][${own}:101]`) && line.includes(mac));
    expect(advertised).toHaveLength(0);
  }, 120_000);
});
