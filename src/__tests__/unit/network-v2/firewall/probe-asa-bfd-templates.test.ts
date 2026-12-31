/*
 * BFD of the ASA beyond `bfd interval`: echo, slow timers, templates, maps (several hops), authentication, drop counters and the filtered views.
 * Authority: ASA command reference (bfd echo, bfd interval, bfd map, bfd slow-timers, bfd-template, authentication, echo, clear bfd counters, show bfd drops|map|
 * neighbors|summary), IOS XE 17.15 command reference for the details view and the pace of the control packets under echo, mp-cr-book for `interval`, RFC 5880 (not reachable
 * from here, applied from its published layout, digests recomputed with node:crypto) for the authentication section.
 * On the previous sources 8 of the 9 cases fall; the witness (a plain single-hop session) passes either way.
 */
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters, type IPv4Packet, type UDPPacket } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import type { BfdPacket } from '@/network/bfd/types';
import { bfdControlBytes } from '@/network/bfd/BfdWire';

interface Cli { executeCommand(line: string): Promise<string> }

const REFUSED = /ERROR: %/;
let clock: VirtualTimeScheduler;

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function configured(device: Cli, ...lines: string[]): Promise<void> {
  for (const line of lines) expect(await device.executeCommand(line), line).not.toMatch(/ERROR|% Invalid|% Incomplete/);
}

async function seconds(count: number): Promise<void> {
  for (let at = 0; at < count * 10; at++) {
    clock.advance(100);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

function datagrams(device: AsaFirewall | CiscoRouter, port: number): UDPPacket[] {
  const seen: UDPPacket[] = [];
  device.getBus().subscribe('port.frame.tx-requested', ((event: { payload: { frame: { payload: IPv4Packet } } }) => {
    const udp = event.payload.frame.payload?.payload as UDPPacket | undefined;
    if (udp?.type === 'udp' && udp.destinationPort === port) seen.push(udp);
  }) as never);
  return seen;
}

const outside = (address: string, ...bfd: string[]): string[] => ['interface GigabitEthernet0/0', 'nameif outside', `ip address ${address} 255.255.255.0`, 'no shutdown', ...bfd, 'exit'];
const peering = (own: number, peer: string, theirs: number, ...more: string[]): string[] => [`router bgp ${own}`, 'address-family ipv4 unicast', `neighbor ${peer} remote-as ${theirs}`, ...more.map((line) => `neighbor ${peer} ${line}`), 'exit-address-family', 'exit'];

async function facingIos(asaBfd: readonly string[], iosBfd: readonly string[] = ['bfd interval 100 min_rx 100 multiplier 3']) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const router = new CiscoRouter('R1', 0, 0);
  const hub = new GenericSwitch('switch-generic', 'SW', 8);
  const [first, second] = hub.getPorts();
  new Cable('a').connect(fw.getPort('GigabitEthernet0/0')!, first);
  new Cable('b').connect(router.getPort('GigabitEthernet0/0')!, second);
  await configured(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.1.2 255.255.255.0', ...iosBfd, 'no shutdown', 'exit',
    'router bgp 65002', 'neighbor 10.0.1.1 remote-as 65001', 'neighbor 10.0.1.1 fall-over bfd', 'end');
  await configured(fw, 'enable', 'configure terminal', ...outside('10.0.1.1', ...asaBfd), ...peering(65001, '10.0.1.2', 65002, 'fall-over bfd'));
  await seconds(20);
  return { fw, router };
}

async function twoAsas(left: readonly string[], right: readonly string[], template = 'single-hop') {
  const [one, two] = [new AsaFirewall('firewall-cisco', 'HQ', 0, 0), new AsaFirewall('firewall-cisco', 'BR', 0, 0)];
  new Cable('a').connect(one.getPort('GigabitEthernet0/0')!, two.getPort('GigabitEthernet0/0')!);
  for (const [fw, own, peer, asn, theirs, lines] of [[one, '10.0.1.1', '10.0.1.2', 65001, 65002, left], [two, '10.0.1.2', '10.0.1.1', 65002, 65001, right]] as const) {
    await configured(fw, 'enable', 'configure terminal', `bfd-template ${template} fast`, 'interval min-tx 100 min-rx 100 multiplier 3', ...lines, 'exit',
      ...outside(own, 'bfd template fast'), ...peering(asn, peer, theirs, 'fall-over bfd'));
  }
  await seconds(5);
  return { one, two };
}

async function throughRouter() {
  const [one, two] = [new AsaFirewall('firewall-cisco', 'HQ', 0, 0), new AsaFirewall('firewall-cisco', 'BR', 0, 0)];
  const router = new CiscoRouter('R1', 0, 0);
  new Cable('a').connect(one.getPort('GigabitEthernet0/0')!, router.getPort('GigabitEthernet0/0')!);
  new Cable('b').connect(two.getPort('GigabitEthernet0/0')!, router.getPort('GigabitEthernet0/1')!);
  await configured(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.1.254 255.255.255.0', 'no shutdown', 'interface GigabitEthernet0/1', 'ip address 10.0.2.254 255.255.255.0', 'no shutdown', 'end');
  for (const [fw, own, gateway, peer, asn, theirs] of [[one, '10.0.1.1', '10.0.1.254', '10.0.2.1', 65001, 65002], [two, '10.0.2.1', '10.0.2.254', '10.0.1.1', 65002, 65001]] as const) {
    const [here, there] = [own, peer].map((address) => address.replace(/\.1$/, '.0'));
    await configured(fw, 'enable', 'configure terminal', 'bfd-template multi-hop far', 'interval both 100 multiplier 3', 'authentication sha-1 0 cisco key-id 10', 'exit',
      `bfd map ipv4 ${there}/24 ${own}/32 far`, ...outside(own), `route outside ${there} 255.255.255.0 ${gateway}`, ...peering(asn, peer, theirs, 'ebgp-multihop 5', 'fall-over bfd'));
  }
  await seconds(140);
  return { one, two, router };
}

describe('BFD of the ASA: echo, templates, maps, authentication', () => {
  it('witness: a plain session comes up and paces itself on the interval', async () => {
    const { fw } = await facingIos(['bfd interval 100 min_rx 100 multiplier 3'], ['bfd interval 100 min_rx 100 multiplier 3', 'no bfd echo']);
    expect(await type(fw, 'show bfd neighbors')).toMatch(/\n10\.0\.1\.1 +10\.0\.1\.2 +\d+\/\d+ +1 +300 \(3 \) +Up +outside$/);
  });

  it('loops echo packets through the neighbour and slows the control packets down', async () => {
    const { fw, router } = await facingIos(['bfd interval 100 min_rx 100 multiplier 3', 'bfd echo']);
    const [echoes, controls] = [datagrams(fw, 3785), datagrams(fw, 3784)];
    const looped = datagrams(router, 3785);
    await seconds(10);
    expect(echoes.length).toBeGreaterThan(80);
    expect(looped.length).toBeGreaterThan(80);
    expect(controls.length).toBeLessThanOrEqual(12);
    const details = await type(fw, 'show bfd neighbors details');
    expect(details).toContain('Session state is UP and using echo function with 100 ms interval.');
    expect(details).toContain('MinTxInt: 1000000, MinRxInt: 1000000, Multiplier: 3');
    await type(router, 'configure terminal', 'interface GigabitEthernet0/0', 'no bfd echo', 'end');
    await seconds(3);
    expect(await type(fw, 'show bfd neighbors details')).toContain('Session state is UP and not using echo function.');
  });

  it('finds the failure by the echo, long before the slow control packets would', async () => {
    const { fw, router } = await facingIos(['bfd interval 100 min_rx 100 multiplier 3', 'bfd echo']);
    await configured(fw, 'bfd slow-timers 30000');
    await seconds(2);
    expect(await type(fw, 'show bfd neighbors details')).toContain('MinTxInt: 30000000, MinRxInt: 30000000, Multiplier: 3');
    router.getPort('GigabitEthernet0/0')!.setUp(false);
    await seconds(1);
    expect(await type(fw, 'show bfd neighbors details')).toMatch(/Session state is DOWN and not using echo function\.\nLocal Diag: 2,/);
  });

  it('signs the control packets, and refuses those of a neighbour that has another key', async () => {
    const good = await twoAsas(['authentication meticulous-sha-1 0 cisco key-id 10'], ['authentication meticulous-sha-1 cisco key-id 10']);
    expect(await type(good.one, 'show bfd summary')).toMatch(/Total +1 +1 +0$/);
    const sent = datagrams(good.one, 3784);
    await seconds(1);
    const packet = sent.at(-1)!.payload as BfdPacket;
    expect(sent.at(-1)!.length).toBe(8 + 24 + 28);
    const bytes = Uint8Array.from(bfdControlBytes(packet));
    expect([...bytes.slice(24, 28)]).toEqual([5, 28, 10, 0]);
    const keyed = Uint8Array.from(bytes);
    keyed.fill(0, 32); keyed.set(Buffer.from('cisco'), 32);
    expect(Buffer.from(bytes.slice(32)).toString('hex')).toBe(createHash('sha1').update(keyed).digest('hex'));
    const bad = await twoAsas(['authentication md5 0 cisco key-id 10'], ['authentication md5 0 other key-id 10']);
    expect(await type(bad.one, 'show bfd summary')).toMatch(/Total +1 +0 +1$/);
    expect(await type(bad.one, 'show bfd drops')).toMatch(/\nAuthen failed {17}[1-9]\d* +0 +0 +0$/);
  });

  it('follows a neighbour several hops away through a map, and loses it with the path', async () => {
    const { one, router } = await throughRouter();
    const line = /\n10\.0\.1\.1 +10\.0\.2\.1 +\d+\/\d+ +1 +300 \(3 \) +Up$/;
    expect(await type(one, 'show bfd neighbors')).toMatch(line);
    expect(await type(one, 'show bfd neighbors multihop-ipv4 10.0.2.1')).toMatch(line);
    for (const view of ['ipv4 10.0.2.1', 'interface outside', 'multihop-ipv4 10.0.2.9', 'ipv6 2001:db8::1']) expect(await type(one, `show bfd neighbors ${view}`), view).toBe('');
    expect(await type(one, 'show bfd map')).toBe('Destination: 10.0.2.0/24\n Source: 10.0.1.1/32\n Template: far\n Authentication(Type): sha-1');
    expect(await type(one, 'show bgp summary')).toMatch(/\n10\.0\.2\.1 +4 +65002 .* \d+ *$/m);
    const far = datagrams(one, 4784);
    await seconds(1);
    expect(far.length).toBeGreaterThan(8);
    router.getPort('GigabitEthernet0/1')!.setUp(false);
    await seconds(2);
    expect(await type(one, 'show bfd summary client')).toMatch(/^Client +Session +Up +Down\nBGP +1 +0 +1\nTotal +1 +0 +1$/);
    expect(await type(one, 'show bgp summary')).not.toMatch(/\n10\.0\.2\.1 +4 +65002 .* \d+ *$/m);
    await configured(one, 'no bfd map ipv4 10.0.2.0/24 10.0.1.1/32 far');
    expect(await type(one, 'show bfd neighbors')).toBe('');
  });

  it('counts the packets it drops and forgets them on request', async () => {
    const { fw } = await facingIos([]);
    expect(await type(fw, 'show bfd drops')).toMatch(/^BFD Drop Statistics\n {30}IPV4 IPV6 IPV4-M IPV6-M\nInvalid TTL {19}0 {4}0 {4}0 {6}0\nBFD Not Configured {12}[1-9]\d* +0 +0 +0\n/);
    await configured(fw, 'clear bfd counters ipv4 10.0.1.9');
    expect(await type(fw, 'show bfd drops')).toMatch(/Configured +[1-9]/);
    await configured(fw, 'clear bfd counters outside');
    expect(await type(fw, 'show bfd drops')).toMatch(/Configured +0/);
  });

  it('filters the neighbours it shows', async () => {
    const { fw } = await facingIos(['bfd interval 100 min_rx 100 multiplier 3']);
    for (const view of ['', ' client bgp', ' interface outside', ' ipv4 10.0.1.2']) expect(await type(fw, `show bfd neighbors${view}`), view).toContain('10.0.1.2');
    for (const view of [' ipv4 10.0.1.9', ' multihop-ipv4 10.0.1.2', ' multihop-ipv6 2001:db8::1']) expect(await type(fw, `show bfd neighbors${view}`), view).toBe('');
    expect(await type(fw, 'show bfd neighbors interface nowhere')).toMatch(REFUSED);
    expect(await type(fw, 'show bfd summary session')).toMatch(/^Protocol +Session +Up +Down\nIPV4 +1 +1 +0\nTotal +1 +1 +0$/);
  });

  it('writes its configuration back and removes it', async () => {
    const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
    const lines = ['bfd-template single-hop node1', ' interval microseconds min-tx 100000 min-rx 200000 multiplier 5', ' authentication md5 cisco key-id 7', ' echo', 'bfd-template multi-hop far', ' interval both 100', 'bfd slow-timers 14000',
      'bfd map ipv4 10.11.11.0/24 10.36.42.5/32 far', 'bfd map ipv6 2001:db8::/32 2001:db9::1/128 far'];
    await configured(fw, 'enable', 'configure terminal', ...lines.map((line) => line.trim()), ...outside('10.0.1.1', 'bfd template node1'));
    const running = await type(fw, 'show running-config');
    expect(running).toContain(lines.join('\n'));
    expect(running).toContain(' bfd template node1');
    const again = new AsaFirewall('firewall-cisco', 'HQ2', 0, 0);
    await again.replayConfig(running);
    expect(await type(again, 'enable', 'show running-config')).toContain(lines.join('\n'));
    await configured(fw, 'no bfd-template single-hop node1', 'no bfd map ipv6 2001:db8::/32 2001:db9::1/128 far', 'no bfd slow-timers', 'interface GigabitEthernet0/0', 'no bfd template node1', 'exit');
    expect(await type(fw, 'show running-config')).not.toMatch(/node1|2001|slow-timers/);
    await configured(fw, 'clear configure all');
    expect(await type(fw, 'show running-config')).not.toMatch(/bfd/);
  });

  it('refuses what the reference does not allow', async () => {
    const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
    await configured(fw, 'enable', 'configure terminal');
    for (const line of ['bfd slow-timers 999', 'bfd slow-timers 30001', 'bfd map ipv4 10.0.0.0/33 10.0.0.1/32 t', 'bfd map ipv4 10.0.0.0 10.0.0.1/32 t', 'no bfd map ipv4 10.0.0.0/8 10.0.0.1/32 t', 'no bfd-template multi-hop t', 'bfd echo']) expect(await type(fw, line), line).toMatch(REFUSED);
    await configured(fw, 'bfd-template multi-hop t');
    for (const line of ['echo', 'interval both 49', 'interval min-tx 100', 'interval both 100 multiplier 2', 'authentication md5 1abc key-id 1', 'authentication md5 8 abc key-id 1', 'authentication md5 abc', 'authentication md5 abc key-id 256', `authentication md5 ${'a'.repeat(18)} key-id 1`, 'bfd-template single-hop t']) {
      expect(await type(fw, line), line).toMatch(/ERROR: %/);
    }
  });
});
