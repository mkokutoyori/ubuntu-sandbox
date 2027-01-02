/*
 * Cisco ASA 9.16: bridge groups in an Active/Standby pair, and what the standby unit does with the traffic that reaches it.
 * Authority: the 9.16 failover chapter (the Layer 2 bridge table is part of the copied state; the new active unit sends a multicast packet
 * per MAC address to the bridge group interfaces), official_docs/cisco/asa (failover wait-disable: up to 3000 ms for the mate, with bridge
 * groups or IPv6 duplicate address detection; show asp drop, fo-standby).
 * Measured on the parent tree: 5 of the 7 cases fall. Two pass either way: the mate that says it is standby (no wait to observe), and the
 * WITNESS, a routed IPv4 pair that never waits.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { ETHERTYPE_IPV4, ETHERTYPE_IPV6, type IPv4Packet, type IPv6Packet } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import type { Equipment } from '@/network/equipment/Equipment';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { framesReceivedOn } from '@/__tests__/support/wireWatch';
import { macOf } from '@/__tests__/support/asaBridgeLab';

const [INSIDE, OUTSIDE, LINK] = ['GigabitEthernet0/0', 'GigabitEthernet0/1', 'GigabitEthernet0/2'];
const BRIDGE = [
  'interface bvi 1', 'ip address 10.0.0.1 255.255.255.0 standby 10.0.0.3',
  `interface ${INSIDE}`, 'nameif inside', 'bridge-group 1', 'no shutdown', `interface ${OUTSIDE}`, 'nameif outside', 'bridge-group 1', 'no shutdown', 'exit',
  'access-list OPEN extended permit ip any any', 'access-group OPEN global',
];
const ROUTED = (...inside: string[]): string[] => [
  `interface ${INSIDE}`, 'nameif inside', 'ip address 10.0.0.1 255.255.255.0 standby 10.0.0.3', ...inside, 'no shutdown',
  `interface ${OUTSIDE}`, 'nameif outside', 'ip address 192.0.2.1 255.255.255.0 standby 192.0.2.3', 'no shutdown', 'exit',
  'access-list OPEN extended permit ip any any', 'access-group OPEN global',
];

let clock: VirtualTimeScheduler;

beforeEach(() => {
  restoreProductionDefaults();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

interface Cli { executeCommand(line: string): Promise<string> }

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) {
    last = String(await clock.advanceUntilSettled(device.executeCommand(line)));
    if (lines.length > 1 && /^ERROR|% (Invalid|Incomplete)/m.test(last)) throw new Error(`${line} -> ${last}`);
  }
  return last;
}

interface Pair { readonly one: AsaFirewall; readonly two: AsaFirewall; readonly pc: LinuxPC; readonly server: LinuxPC; readonly target: string }

async function pair({ transparent, data, extra = [] }: { transparent: boolean; data: readonly string[]; extra?: readonly string[] }): Promise<Pair> {
  const [one, two] = ['HQ-1', 'HQ-2'].map((name) => new AsaFirewall('firewall-cisco', name, 0, 0));
  const [lan, wan] = ['LAN', 'WAN'].map((name) => new GenericSwitch('switch-generic', name, 8, 0, 0));
  const [pc, server] = ['PC', 'SRV'].map((name) => new LinuxPC('linux-pc', name, 0, 0));
  const wire = (a: Equipment, pa: string, b: Equipment, pb: string): void => { new Cable(`${a.getName()}:${pa}`).connect(a.getPort(pa)!, b.getPort(pb)!); };
  wire(one, LINK, two, LINK);
  wire(one, INSIDE, lan, 'eth0'); wire(two, INSIDE, lan, 'eth1'); wire(pc, 'eth0', lan, 'eth2');
  wire(one, OUTSIDE, wan, 'eth0'); wire(two, OUTSIDE, wan, 'eth1'); wire(server, 'eth0', wan, 'eth2');
  const target = transparent ? '10.0.0.20' : '192.0.2.20';
  await type(pc, 'sudo ip link set eth0 up', 'sudo ip addr add 10.0.0.10/24 dev eth0', ...(transparent ? [] : ['sudo ip route add default via 10.0.0.1']));
  await type(server, 'sudo ip link set eth0 up', `sudo ip addr add ${target}/24 dev eth0`, ...(transparent ? [] : ['sudo ip route add default via 192.0.2.1']));
  for (const unit of [one, two]) await type(unit, 'enable', 'configure terminal', ...(transparent ? ['firewall transparent'] : []));
  const link = (role: string): string[] => [
    `failover lan unit ${role}`, `failover lan interface FOLINK ${LINK}`, `failover link FOLINK ${LINK}`,
    'failover interface ip FOLINK 10.99.0.1 255.255.255.252 standby 10.99.0.2', ...extra, 'failover',
  ];
  await type(one, ...data, ...link('primary'));
  clock.advance(20_000);
  await type(two, ...link('secondary'));
  clock.advance(12_000);
  return { one, two, pc, server, target };
}

const answers = async ({ pc, target }: Pair): Promise<boolean> => /1 received/.test(await type(pc, `ping -c 1 -W 1 ${target}`));

function untilTwoTakesOver(two: AsaFirewall): void {
  for (let waited = 0; waited < 300 && !two.failover().isActive(); waited++) clock.advance(100);
  expect(two.failover().isActive()).toBe(true);
}

describe('ASA failover: the MAC address table of a bridge group', () => {
  it('the standby unit receives the entries that the active one learns, and loses the ones it forgets', async () => {
    const lab = await pair({ transparent: true, data: BRIDGE });
    expect(await answers(lab)).toBe(true);
    await type(lab.two, 'clear mac-address-table');
    clock.advance(61_000);
    expect(await answers(lab)).toBe(true);
    clock.advance(2_000);
    const row = (host: LinuxPC, side: string): RegExp => new RegExp(`^${side} +${macOf(host).toCiscoString()} +dynamic +[45]`, 'm');
    const copied = await type(lab.two, 'show mac-address-table');
    expect(copied).toMatch(row(lab.pc, 'inside'));
    expect(copied).toMatch(row(lab.server, 'outside'));
    await type(lab.one, 'clear mac-address-table outside');
    clock.advance(1_000);
    expect(await type(lab.two, 'show mac-address-table')).not.toMatch(row(lab.server, 'outside'));
  });

  it('the new active unit makes the switches learn again where the hosts are', async () => {
    const lab = await pair({ transparent: true, data: BRIDGE });
    expect(await answers(lab)).toBe(true);
    clock.advance(2_000);
    const heard = framesReceivedOn(lab.pc, 'eth0');
    await type(lab.two, 'failover active');
    const announced = heard.filter(({ srcMAC, dstMAC }) => srcMAC.equals(macOf(lab.server)) && dstMAC.isGroup());
    expect(announced).toHaveLength(1);
    expect(heard.some(({ srcMAC }) => srcMAC.equals(macOf(lab.pc)))).toBe(false);
    expect(await answers(lab)).toBe(true);
  });
});

describe('ASA failover: the new active unit waits for its mate', () => {
  it('3 s without traffic when the mate says nothing, and no wait with failover wait-disable', async () => {
    for (const [extra, atOnce] of [[[], false], [['failover wait-disable'], true]] as const) {
      const lab = await pair({ transparent: true, data: BRIDGE, extra });
      expect(await answers(lab)).toBe(true);
      clock.advance(2_000);
      lab.one.powerOff();
      untilTwoTakesOver(lab.two);
      expect(await answers(lab)).toBe(atOnce);
      clock.advance(3_000);
      expect(await answers(lab)).toBe(true);
    }
  });

  it('a mate that says it is standby ends the wait', async () => {
    const lab = await pair({ transparent: true, data: BRIDGE });
    expect(await answers(lab)).toBe(true);
    clock.advance(2_000);
    await type(lab.one, 'no failover active');
    expect(lab.two.failover().isActive()).toBe(true);
    expect(await answers(lab)).toBe(true);
  });

  it('a routed pair waits for duplicate address detection, unless the interface does none', async () => {
    for (const [inside, atOnce] of [[['ipv6 address 2001:db8::1/64 standby 2001:db8::3'], false], [['ipv6 address 2001:db8::1/64 standby 2001:db8::3', 'ipv6 nd dad attempts 0'], true]] as const) {
      const lab = await pair({ transparent: false, data: ROUTED(...inside) });
      expect(await answers(lab)).toBe(true);
      clock.advance(2_000);
      lab.one.powerOff();
      untilTwoTakesOver(lab.two);
      expect(await answers(lab)).toBe(atOnce);
      clock.advance(3_000);
      expect(await answers(lab)).toBe(true);
    }
  });
});

describe('ASA failover: the standby unit', () => {
  it('forwards nothing that reaches it, in IPv4 as in IPv6, and counts it', async () => {
    const lab = await pair({ transparent: false, data: ROUTED('ipv6 address 2001:db8::1/64 standby 2001:db8::3').map((line) => (line.startsWith('ip address 192.0.2.1') ? `${line}\nipv6 address 2001:db8:9::1/64 standby 2001:db8:9::3` : line)).flatMap((line) => line.split('\n')) });
    await type(lab.server, 'sudo ip -6 addr add 2001:db8:9::20/64 dev eth0', 'sudo ip -6 route replace default via 2001:db8:9::1');
    await type(lab.pc, 'sudo ip route replace default via 10.0.0.3', 'sudo ip -6 addr add 2001:db8::10/64 dev eth0', 'sudo ip -6 route replace 2001:db8:9::/64 via 2001:db8::3');
    const heard = framesReceivedOn(lab.server, 'eth0');
    expect(await answers(lab)).toBe(false);
    expect(await type(lab.pc, 'ping -6 -c 1 -W 1 2001:db8:9::20')).toContain('0 received');
    expect(heard.filter(({ srcMAC, etherType }) => srcMAC.equals(lab.two.getPort(OUTSIDE)!.getMAC()) && [ETHERTYPE_IPV4, ETHERTYPE_IPV6].includes(etherType)).map(({ payload }) => (payload as IPv4Packet | IPv6Packet).sourceIP.toString()).filter((source) => /\.10$|::10$/.test(source))).toEqual([]);
    expect(await type(lab.two, 'show asp drop')).toMatch(/Dropped by standby unit \(fo-standby\) +\d/);
    await type(lab.pc, 'sudo ip -6 route replace 2001:db8:9::/64 via 2001:db8::1');
    expect(await type(lab.pc, 'ping -6 -c 1 -W 1 2001:db8:9::20')).toContain('1 received');
  });
});

describe('WITNESS', () => {
  it('a routed pair in IPv4 only passes traffic as soon as it takes over', async () => {
    const lab = await pair({ transparent: false, data: ROUTED() });
    expect(await answers(lab)).toBe(true);
    clock.advance(2_000);
    lab.one.powerOff();
    untilTwoTakesOver(lab.two);
    expect(await answers(lab)).toBe(true);
  });
});
