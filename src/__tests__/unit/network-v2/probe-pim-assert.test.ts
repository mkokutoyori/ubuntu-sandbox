/*
 * PIM Assert: two routers that forward the same group on the same segment elect one forwarder (RFC 7761 section 4.6), on real frames.
 * Topology and expected views of the first lab: Cisco "Understand the PIM Assert Mechanism" (document 212595, IOS XE 16.4.1), scenario 2:
 * R3 joins the shared tree through R1 and the source tree through R2; R1 asserts with the RP tree bit, R2 without it, and R2 wins.
 * ASA: "Troubleshoot ASA Multicast Common Problems" (document 115804), the ASA gives way to the metric it hears; the counters are those of
 * "show pim traffic"; the winner flag is not shown by an ASA (CSCvy60096).
 * On the previous sources 6 of the 8 cases fall.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { Hub } from '@/network/devices/Hub';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import type { Port } from '@/network/hardware/Port';
import { pimPayloadBytes } from '@/network/pim/PimWire';
import type { PimPacket } from '@/network/pim/types';
import { hostBehind } from '../../support/asaTunnelLab';
import { E0, E1, E2, packetsSentOn, seconds, startMulticastLab, type } from '../../support/multicastLab';

const GROUP = '239.1.1.1';
const INFINITE = { preference: 0x7fffffff, metric: 0xffffffff };
beforeEach(startMulticastLab);

async function router(name: string, rendezvousPoint: string, addresses: Readonly<Record<string, string>>, ...lines: string[]): Promise<CiscoRouter> {
  const made = new CiscoRouter(name);
  const ports = Object.entries(addresses).flatMap(([port, address]) => [`interface ${port}`, `ip address ${address} 255.255.255.0`, 'ip pim sparse-mode', 'no shutdown', 'exit']);
  await type(made, 'enable', 'configure terminal', 'ip multicast-routing', ...ports, `ip pim rp-address ${rendezvousPoint}`, ...lines, 'end');
  return made;
}

function segment(name: string, ...ports: readonly Port[]): void {
  const hub = new Hub(name, ports.length + 1);
  ports.forEach((port, at) => { new Cable(`${name}${at}`).connect(hub.getPorts()[at], port); });
}

async function station(name: string, network: string): Promise<LinuxPC> {
  const pc = new LinuxPC('linux-pc', name, 0, 0);
  await type(pc, `sudo ip addr add ${network}.10/24 dev eth0`, 'sudo ip link set eth0 up');
  return pc;
}

const seen = (device: unknown, port: string) => {
  const packets = packetsSentOn(device, port);
  return {
    data: (): number => packets().filter(({ destinationIP, protocol }) => destinationIP.toString() === GROUP && protocol === 1).length,
    asserts: (): NonNullable<PimPacket['assert']>[] => packets().flatMap(({ payload }) => ((payload as PimPacket)?.type === 'pim' ? (payload as PimPacket).assert ?? [] : [])),
  };
};

async function send(host: LinuxPC, count: number): Promise<void> {
  await Promise.all([host.executeCommand(`sudo ping -c ${count} -W 1 -t 16 ${GROUP}`), seconds(count + 3)]);
}

async function twoTrees() {
  const back = ['ip route 10.1.0.0 255.255.255.0', 'ip route 10.100.0.0 255.255.255.0'];
  const top = await router('TOP', '10.100.0.1', { [E0]: '10.1.0.1', [E1]: '10.11.0.1', [E2]: '10.12.0.1' }, 'interface Loopback0', 'ip address 10.100.0.1 255.255.255.0', 'ip pim sparse-mode', 'exit');
  const r1 = await router('R1', '10.100.0.1', { [E1]: '10.11.0.2', [E0]: '10.3.0.1' }, ...back.map((route) => `${route} 10.11.0.1`));
  const r2 = await router('R2', '10.100.0.1', { [E1]: '10.12.0.2', [E0]: '10.3.0.2' }, ...back.map((route) => `${route} 10.12.0.1`));
  const r3 = await router('R3', '10.100.0.1', { [E0]: '10.3.0.3', [E1]: '10.34.0.3' }, `${back[0]} 10.3.0.2`, `${back[1]} 10.3.0.1`);
  const r4 = await router('R4', '10.100.0.1', { [E1]: '10.34.0.4', [E0]: '10.4.0.1' }, 'ip route 0.0.0.0 0.0.0.0 10.34.0.3');
  new Cable('t1').connect(top.getPort(E1)!, r1.getPort(E1)!);
  new Cable('t2').connect(top.getPort(E2)!, r2.getPort(E1)!);
  new Cable('d').connect(r3.getPort(E1)!, r4.getPort(E1)!);
  segment('LAN', r1.getPort(E0)!, r2.getPort(E0)!, r3.getPort(E0)!);
  const source = await hostBehind('SRC', top.getPort(E0)!, '10.1.0');
  const receiver = await hostBehind('RCV', r4.getPort(E0)!, '10.4.0');
  await seconds(60);
  receiver.getIgmpHostAgent().join('eth0', GROUP);
  await seconds(3);
  return { r1, r2, r3, r4, source, receiver };
}

describe('two routers with a different tree on the same segment', () => {
  it('elects the one on the source tree, and the receiver gets one copy', async () => {
    const { r1, r2, r3, r4, source } = await twoTrees();
    const [shared, direct] = [seen(r1, E0), seen(r2, E0)];
    await send(source, 5);
    expect(shared.asserts()[0]).toEqual({ group: GROUP, source: '10.1.0.10', onSharedTree: true, preference: 1, metric: 0 });
    expect(direct.asserts()).toContainEqual({ group: GROUP, source: '10.1.0.10', onSharedTree: false, preference: 1, metric: 0 });
    const [late, lateDirect, delivered] = [seen(r1, E0), seen(r2, E0), seen(r4, E0)];
    await send(source, 5);
    expect([late.data(), lateDirect.data(), delivered.data()]).toEqual([0, 5, 5]);
    expect(await type(r2, 'show ip mroute')).toMatch(new RegExp(`\\(10\\.1\\.0\\.10, ${GROUP}\\)[^(]*\n    ${E0}, Forward[^\n]*, A(\n|$)`));
    expect(await type(r1, 'show ip mroute')).toMatch(new RegExp(`\\(\\*, ${GROUP}\\)[^(]*\n    ${E0}, Forward[^\n]*, A(\n|$)`));
    expect(await type(r3, 'show ip mroute')).toMatch(new RegExp(`\\(10\\.1\\.0\\.10, ${GROUP}\\)[^(]*flags: T[^(]*RPF nbr 10\\.3\\.0\\.2`));
  });
});

async function sameTree(asaAddress: string, routerAddress: string, distance = 1, ...settings: string[]) {
  const [point, above] = ['10.1.0.1', '10.11.0.254'];
  const top = await router('TOP', point, { [E0]: point, [E1]: above });
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  await type(fw, 'enable', 'configure terminal', `interface ${E0}`, 'nameif inside', 'security-level 0', 'ip address 10.11.0.1 255.255.255.0', 'no shutdown', `interface ${E1}`, 'nameif outside', `ip address ${asaAddress} 255.255.255.0`, 'no shutdown', 'exit',
    `route inside 10.1.0.0 255.255.255.0 ${above} ${distance}`, 'same-security-traffic permit inter-interface', 'access-list ANY extended permit ip any any', 'access-group ANY in interface inside', 'access-group ANY in interface outside', 'multicast-routing', `pim rp-address ${point}`, ...settings);
  const beside = await router('R2', point, { [E0]: '10.11.0.2', [E1]: routerAddress }, `ip route 10.1.0.0 255.255.255.0 ${above}`);
  const below = await router('R3', point, { [E1]: '10.2.0.3', [E0]: '10.5.0.1' }, `ip route 0.0.0.0 0.0.0.0 ${asaAddress}`, `interface ${E1}`, 'ip pim dr-priority 0', 'exit');
  const near = await station('NEAR', '10.2.0');
  segment('UP', top.getPort(E1)!, fw.getPort(E0)!, beside.getPort(E0)!);
  segment('LAN', fw.getPort(E1)!, beside.getPort(E1)!, below.getPort(E1)!, near.getPort('eth0')!);
  const [source, receiver] = [await hostBehind('SRC', top.getPort(E0)!, '10.1.0'), await hostBehind('RCV', below.getPort(E0)!, '10.5.0')];
  await seconds(60);
  return { fw, beside, below, source, receiver, near };
}

async function bothForward(lab: Awaited<ReturnType<typeof sameTree>>): Promise<void> {
  lab.receiver.getIgmpHostAgent().join('eth0', GROUP);
  lab.near.getIgmpHostAgent().join('eth0', GROUP);
  await seconds(3);
}

describe('an ASA and a router on the same segment', () => {
  it('witness: alone to be asked, the ASA forwards and nobody asserts', async () => {
    const lab = await sameTree('10.2.0.1', '10.2.0.2');
    lab.receiver.getIgmpHostAgent().join('eth0', GROUP);
    await seconds(3);
    const [asa, other] = [seen(lab.fw, E1), seen(lab.beside, E1)];
    await send(lab.source, 4);
    expect([asa.data(), other.data(), asa.asserts().length + other.asserts().length]).toEqual([4, 0, 0]);
  });

  it('the ASA gives way to the higher address, and says so in its counters', async () => {
    const lab = await sameTree('10.2.0.1', '10.2.0.2');
    await bothForward(lab);
    await send(lab.source, 5);
    const [asa, other, delivered] = [seen(lab.fw, E1), seen(lab.beside, E1), seen(lab.below, E0)];
    await send(lab.source, 5);
    expect([asa.data(), other.data(), delivered.data()]).toEqual([0, 5, 5]);
    expect(await type(lab.fw, 'show pim traffic')).toMatch(/\nAssert +[1-9]\d* +[1-9]\d*\n/);
    expect(await type(lab.fw, 'show mroute')).not.toMatch(/, A(\n|$)/);
    expect(await type(lab.below, 'show ip mroute')).toMatch(new RegExp(`\\(10\\.1\\.0\\.10, ${GROUP}\\)[^(]*RPF nbr 10\\.2\\.0\\.2`));
  });

  it('the ASA keeps the segment when its address is the higher one, whoever the designated router is', async () => {
    const lab = await sameTree('10.2.0.9', '10.2.0.2', 1, `interface ${E1}`, 'pim dr-priority 0', 'exit');
    await bothForward(lab);
    await send(lab.source, 5);
    const [asa, other, delivered] = [seen(lab.fw, E1), seen(lab.beside, E1), seen(lab.below, E0)];
    await send(lab.source, 5);
    expect([asa.data(), other.data(), delivered.data()]).toEqual([5, 0, 5]);
    expect(await type(lab.beside, 'show ip mroute')).toMatch(new RegExp(`\\(\\*, ${GROUP}\\)[^(]*Outgoing interface list:\n    Null`));
  });

  it('the distance of the route to the source comes before the address', async () => {
    const lab = await sameTree('10.2.0.9', '10.2.0.2', 5, `interface ${E1}`, 'pim dr-priority 0', 'exit');
    await bothForward(lab);
    const early = seen(lab.fw, E1);
    await send(lab.source, 5);
    expect(early.asserts().map(({ preference }) => preference)).toContain(5);
    const [asa, other] = [seen(lab.fw, E1), seen(lab.beside, E1)];
    await send(lab.source, 5);
    expect([asa.data(), other.data()]).toEqual([0, 5]);
  });

  it('the loser takes the segment back as soon as the winner withdraws', async () => {
    const lab = await sameTree('10.2.0.1', '10.2.0.2');
    await bothForward(lab);
    await send(lab.source, 4);
    const winner = seen(lab.beside, E1);
    await type(lab.beside, 'configure terminal', `interface ${E0}`, 'shutdown', 'end');
    await seconds(3);
    expect(winner.asserts()).toContainEqual({ group: GROUP, source: '10.1.0.10', onSharedTree: true, ...INFINITE });
    const asa = seen(lab.fw, E1);
    await send(lab.source, 4);
    expect(asa.data()).toBe(4);
  });

  it('the loser takes the segment back once the winner is no longer heard', async () => {
    const lab = await sameTree('10.2.0.1', '10.2.0.2');
    await bothForward(lab);
    await send(lab.source, 4);
    await type(lab.beside, 'configure terminal', `interface ${E1}`, 'shutdown', 'end');
    const asa = seen(lab.fw, E1);
    await send(lab.source, 4);
    expect(asa.data()).toBe(0);
    await seconds(110);
    await send(lab.source, 4);
    expect(asa.data()).toBe(4);
  });
});

describe('the message', () => {
  it('has the fields of RFC 7761 section 4.9.6', () => {
    const packet = { type: 'pim', version: 2, messageType: 'assert', reserved: 0, checksum: 0, options: [], senderIp: '10.3.0.1', assert: { group: GROUP, source: '10.1.0.10', onSharedTree: true, preference: 110, metric: 20 } } as PimPacket;
    const hex = pimPayloadBytes(packet).map((byte) => byte.toString(16).padStart(2, '0')).join('');
    expect(hex.slice(0, 4)).toBe('2500');
    expect(hex.slice(8)).toBe(['01000020ef010101', '01000a01000a', '8000006e', '00000014'].join(''));
  });
});
