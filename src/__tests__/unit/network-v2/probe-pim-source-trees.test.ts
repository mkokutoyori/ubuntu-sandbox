/*
 * PIM sparse mode with a source and a rendezvous point on different routers: Register, Register-Stop, (S,G) join, switch to the source
 * tree, prune of the source on the shared tree. Protocol: PIM-SM (RFC 7761); the bytes of the Register-Stop are those of a real capture
 * (pim-wire-real-capture), the Register is read back by the printer ported from print-pim.c.
 * Before the change no Register existed: a source behind another router than the rendezvous point reached nobody, every case fell
 * but the witness (the source behind the rendezvous point itself).
 * While a last hop moves from the shared tree to the source tree one packet can arrive by both: the counts are taken before or after the move.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import type { LinuxPC } from '@/network/devices/LinuxPC';
import { decodeEthernetFrame } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import type { EthernetFrame, IPv4Packet } from '@/network/core/types';
import type { Equipment } from '@/network/equipment/Equipment';
import { Cable } from '@/network/hardware/Cable';
import { pimPayloadBytes } from '@/network/pim/PimWire';
import type { PimPacket } from '@/network/pim/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { framesSentOn } from '../../support/wireWatch';
import { hostBehind, resetLab } from '../../support/asaTunnelLab';

const GROUP = '239.1.1.1';
const [E0, E1, E2] = ['GigabitEthernet0/0', 'GigabitEthernet0/1', 'GigabitEthernet0/2'];
let clock: VirtualTimeScheduler;

beforeEach(() => {
  resetLab();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function seconds(count: number): Promise<void> {
  for (let at = 0; at < count; at++) {
    clock.advance(1000);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
}

async function router(name: string, addresses: Readonly<Record<string, string>>, ...lines: string[]): Promise<CiscoRouter> {
  const made = new CiscoRouter(name);
  const ports = Object.entries(addresses).flatMap(([port, address]) => [`interface ${port}`, `ip address ${address} 255.255.255.0`, 'ip pim sparse-mode', 'no shutdown', 'exit']);
  for (const line of ['enable', 'configure terminal', 'ip multicast-routing', ...ports, 'ip pim rp-address 10.12.0.2', 'router ospf 1', 'network 10.0.0.0 0.255.255.255 area 0', 'exit', ...lines, 'end']) await made.executeCommand(line);
  return made;
}

async function lab(...lastHop: string[]) {
  const first = await router('FIRST', { [E0]: '10.1.0.1', [E1]: '10.12.0.1', [E2]: '10.13.0.1' });
  const point = await router('POINT', { [E0]: '10.12.0.2', [E1]: '10.23.0.2' });
  const last = await router('LAST', { [E0]: '10.3.0.1', [E1]: '10.23.0.3', [E2]: '10.13.0.3' }, ...lastHop);
  new Cable('a').connect(first.getPort(E1)!, point.getPort(E0)!);
  new Cable('b').connect(point.getPort(E1)!, last.getPort(E1)!);
  new Cable('c').connect(first.getPort(E2)!, last.getPort(E2)!);
  const source = await hostBehind('SRC', first.getPort(E0)!, '10.1.0');
  const receiver = await hostBehind('RCV', last.getPort(E0)!, '10.3.0');
  await seconds(60);
  return { first, point, last, source, receiver };
}

const seen = (device: Equipment, port: string) => {
  const frames = framesSentOn(device, port);
  const packets = (): IPv4Packet[] => frames.map(({ payload }) => payload as IPv4Packet).filter(({ type }) => type === 'ipv4');
  return {
    data: (): number => packets().filter(({ destinationIP, protocol }) => destinationIP.toString() === GROUP && protocol === 1).length,
    pim: (kind: string): PimPacket[] => packets().map(({ payload }) => payload as PimPacket).filter((payload) => payload?.type === 'pim' && payload.messageType === kind),
    frames: (): EthernetFrame[] => frames,
  };
};

async function send(host: LinuxPC, count: number): Promise<void> {
  await Promise.all([host.executeCommand(`sudo ping -c ${count} -W 1 -t 16 ${GROUP}`), seconds(count + 3)]);
}

describe('a source behind another router than the rendezvous point', () => {
  it('witness: the source behind the rendezvous point reaches the member', async () => {
    const { point, last, receiver } = await lab();
    const near = await hostBehind('NEAR', point.getPort(E2)!, '10.2.0');
    for (const line of ['configure terminal', `interface ${E2}`, 'ip address 10.2.0.1 255.255.255.0', 'ip pim sparse-mode', 'no shutdown', 'end']) await point.executeCommand(line);
    receiver.getIgmpHostAgent().join('eth0', GROUP);
    await seconds(3);
    const watched = seen(last as unknown as Equipment, E0);
    await send(near, 3);
    expect(watched.data()).toBe(3);
  });

  it('registers, reaches the member once per packet, and is stopped', async () => {
    const { first, point, last, source, receiver } = await lab('ip pim spt-threshold infinity');
    receiver.getIgmpHostAgent().join('eth0', GROUP);
    await seconds(3);
    const [out, back, delivered] = [seen(first as unknown as Equipment, E1), seen(point as unknown as Equipment, E0), seen(last as unknown as Equipment, E0)];
    await send(source, 5);
    expect(delivered.data()).toBe(5);
    expect(out.pim('register').length).toBeGreaterThan(0);
    expect(back.pim('register-stop').length).toBeGreaterThan(0);
    expect(out.data()).toBeGreaterThan(0);
    expect(await point.executeCommand('show ip mroute')).toContain(`(10.1.0.10, ${GROUP})`);
    const registered = out.pim('register').length;
    await send(source, 5);
    expect(out.pim('register')).toHaveLength(registered);
    expect(delivered.data()).toBe(10);
  });

  it('is stopped at once when nobody listens, then reaches a member that comes later', async () => {
    const { first, last, source, receiver } = await lab();
    const out = seen(first as unknown as Equipment, E1);
    await send(source, 3);
    expect(out.pim('register')).toHaveLength(1);
    expect(out.data()).toBe(0);
    receiver.getIgmpHostAgent().join('eth0', GROUP);
    await seconds(3);
    await send(source, 3);
    const delivered = seen(last as unknown as Equipment, E0);
    await send(source, 3);
    expect(delivered.data()).toBe(3);
  });

  it('moves to the direct path of the source, and leaves the shared one', async () => {
    const { first, point, last, source, receiver } = await lab();
    receiver.getIgmpHostAgent().join('eth0', GROUP);
    await seconds(3);
    await send(source, 4);
    const [direct, shared, delivered] = [seen(first as unknown as Equipment, E2), seen(point as unknown as Equipment, E1), seen(last as unknown as Equipment, E0)];
    await send(source, 4);
    expect(delivered.data()).toBe(4);
    expect(direct.data()).toBe(4);
    expect(shared.data()).toBe(0);
    expect(await last.executeCommand('show ip mroute')).toMatch(new RegExp(`\\(10\\.1\\.0\\.10, ${GROUP}\\)[\\s\\S]*Incoming interface: ${E2}`));
  });

  it('asks again with a null register, and forgets a source that stopped', async () => {
    const { first, source } = await lab();
    const out = seen(first as unknown as Equipment, E1);
    await send(source, 1);
    await seconds(60);
    expect(out.pim('register').filter(({ register }) => register!.isNull)).toHaveLength(1);
    await seconds(220);
    expect(await first.executeCommand('show ip mroute')).not.toContain('10.1.0.10');
  });

  it('writes the bytes a real capture shows', async () => {
    const { first, source } = await lab();
    const out = seen(first as unknown as Equipment, E1);
    await send(source, 1);
    const frame = out.frames().find(({ payload }) => ((payload as IPv4Packet).payload as PimPacket)?.messageType === 'register')!;
    expect(decodeEthernetFrame(frame, 'eth0', 'out', new Date(0))).toBeTruthy();
    const stop = { type: 'pim', version: 2, messageType: 'register-stop', reserved: 0, checksum: 0, options: [], senderIp: '', registerStop: { group: '239.1.2.3', source: '192.168.20.10' } } as PimPacket;
    expect(pimPayloadBytes(stop).map((byte) => byte.toString(16).padStart(2, '0')).join('')).toBe('2200162801000020ef0102030100c0a8140a');
  });
});
