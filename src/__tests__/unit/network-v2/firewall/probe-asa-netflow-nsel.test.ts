/*
 * NetFlow Secure Event Logging of the ASA: flow-create, flow-denied, flow-teardown and flow-update events as NetFlow v9 datagrams.
 * Authority: Cisco ASA NetFlow Implementation Guide (fields, types, lengths, templates, event codes) and the ASA command
 * reference (flow-export destination, template timeout-rate, delay flow-create, active refresh-interval, event-type, show
 * flow-export counters).
 * On the previous sources 6 of the 7 cases fall; the witness (the ping crosses the firewall) passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters, type EthernetFrame, type IPv4Packet, type UDPPacket } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { netflowV9Bytes } from '@/network/netflow/NetFlowWire';
import type { NetFlowV9Packet } from '@/network/netflow/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Cli { executeCommand(line: string): Promise<string> }

const REFUSED = /ERROR: %/;
let clock: VirtualTimeScheduler;

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function meanwhile<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => { done = true; });
  while (!done) {
    clock.advance(200);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
  return run;
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const EXPORT = ['flow-export destination outside 10.2.0.10 2055', 'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'class class-default', 'flow-export event-type all destination 10.2.0.10', 'exit', 'exit'];

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const [pc, server] = ['PC', 'SRV'].map((name) => new LinuxPC('linux-pc', name, 0, 0));
  const datagrams: NetFlowV9Packet[] = [];
  const wire = new Cable('b');
  new Cable('a').connect(fw.getPort('GigabitEthernet0/0')!, pc.getPort('eth0')!);
  wire.connect(fw.getPort('GigabitEthernet0/1')!, server.getPort('eth0')!);
  const { transmit } = wire;
  wire.transmit = function (this: Cable, ...args: Parameters<Cable['transmit']>) {
    const frame = args.find((each) => (each as EthernetFrame | undefined)?.payload !== undefined) as EthernetFrame | undefined;
    const udp = (frame?.payload as IPv4Packet | undefined)?.payload as UDPPacket | undefined;
    if (udp?.destinationPort === 2055) datagrams.push(udp.payload as NetFlowV9Packet);
    return transmit.apply(this, args);
  };
  await type(pc, 'sudo ip addr add 10.1.0.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.1.0.1');
  await type(server, 'sudo ip addr add 10.2.0.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.2.0.1');
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.1.0.1 255.255.255.0', 'no shutdown', 'interface GigabitEthernet0/1', 'nameif outside', 'ip address 10.2.0.1 255.255.255.0', 'no shutdown', 'exit', ...settings);
  return { fw, pc, server, datagrams };
}

const read = (bytes: readonly number[], at: number, length: number): number => bytes.slice(at, at + length).reduce((value, byte) => value * 256 + byte, 0);

function decoded(datagrams: readonly NetFlowV9Packet[]): Map<number, number[]>[] {
  const templates = new Map<number, { readonly type: number; readonly length: number }[]>();
  return datagrams.flatMap((datagram) => {
    const bytes = netflowV9Bytes(datagram);
    expect(read(bytes, 0, 2)).toBe(9);
    const id = read(bytes, 20, 2);
    if (id === 0) {
      for (let at = 24; at < 20 + read(bytes, 22, 2);) {
        const count = read(bytes, at + 2, 2);
        templates.set(read(bytes, at, 2), Array.from({ length: count }, (_, each) => ({ type: read(bytes, at + 4 + each * 4, 2), length: read(bytes, at + 6 + each * 4, 2) })));
        at += 4 + count * 4;
      }
      return [];
    }
    let at = 24;
    return [new Map(templates.get(id)!.map(({ type: field, length }) => { const value = bytes.slice(at, at + length); at += length; return [field, value]; }))];
  });
}

const value = (record: Map<number, number[]>, field: number): number => read(record.get(field) ?? [], 0, record.get(field)?.length ?? 0);
const events = (datagrams: readonly NetFlowV9Packet[]): number[] => decoded(datagrams).map((record) => value(record, 233));

describe('NetFlow secure event logging', () => {
  it('witness: the ping crosses the firewall', async () => {
    const { pc } = await lab('policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit');
    expect(await meanwhile(type(pc, 'ping -c 1 -W 1 10.2.0.10'))).toContain(' 0% packet loss');
  });

  it('sends its templates, then a creation and a teardown that a collector can decode', async () => {
    const { fw, pc, datagrams } = await lab(...EXPORT);
    await meanwhile(type(pc, 'ping -c 1 -W 1 10.2.0.10'));
    clock.advance(10_000);
    await type(fw, 'show conn');
    clock.advance(60_000);
    const records = decoded(datagrams);
    expect(records.map((record) => value(record, 233))).toEqual([1, 2]);
    const [created, torn] = records;
    expect(created.get(8)).toEqual([10, 1, 0, 10]);
    expect(created.get(12)).toEqual([10, 2, 0, 10]);
    expect(value(created, 4)).toBe(1);
    expect(value(created, 176)).toBe(8);
    expect([value(created, 10), value(created, 14)]).toEqual([1, 2]);
    expect(value(created, 33002)).toBe(0);
    expect(value(torn, 148)).toBe(value(created, 148));
    expect(value(torn, 33002)).toBeGreaterThan(2000);
    expect(value(torn, 231)).toBeGreaterThan(0);
    expect(value(torn, 232)).toBe(value(torn, 231));
    expect(value(torn, 152)).toBe(value(created, 152));
    expect(await type(fw, 'show flow-export counters')).toMatch(/^destination: outside 10\.2\.0\.10 2055\n {2}Statistics:\n {4}packets sent +3\n {2}Errors:\n/);
  });

  it('shows the translated address of the flow', async () => {
    const { pc, datagrams } = await lab('object network IN', 'subnet 10.1.0.0 255.255.255.0', 'nat (inside,outside) dynamic interface', 'exit', ...EXPORT);
    await meanwhile(type(pc, 'ping -c 1 -W 1 10.2.0.10'));
    expect(decoded(datagrams)[0].get(225)).toEqual([10, 2, 0, 1]);
  });

  it('reports what an access list refuses', async () => {
    const { pc, datagrams } = await lab('access-list NO extended deny icmp any any', 'access-group NO in interface inside', ...EXPORT);
    await meanwhile(type(pc, 'ping -c 1 -W 1 10.2.0.10'));
    const [denied] = decoded(datagrams);
    expect(value(denied, 233)).toBe(3);
    expect(value(denied, 33002)).toBe(1001);
    expect(denied.get(33000)!.slice(0, 4)).not.toEqual([0, 0, 0, 0]);
  });

  it('delays the creation and replaces it by one teardown when the flow is short', async () => {
    const { fw, pc, datagrams } = await lab('flow-export delay flow-create 30', ...EXPORT);
    await meanwhile(type(pc, 'ping -c 1 -W 1 10.2.0.10'));
    clock.advance(20_000);
    await type(fw, 'show conn');
    clock.advance(60_000);
    expect(events(datagrams)).toEqual([2]);
    expect(await type(fw, 'flow-export delay flow-create 60')).toMatch(/^WARNING: The current delay flow-create value/);
  });

  it('only sends the events and the traffic that the policy names', async () => {
    const { pc, datagrams } = await lab('flow-export destination outside 10.2.0.10 2055', 'access-list OTHER extended permit tcp any any', 'class-map C', 'match access-list OTHER', 'exit',
      'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'class C', 'flow-export event-type flow-create destination 10.2.0.10', 'exit', 'exit');
    await meanwhile(type(pc, 'ping -c 1 -W 1 10.2.0.10'));
    expect(events(datagrams)).toEqual([]);
    expect(datagrams).toHaveLength(1);
  });

  it('renders and refuses its configuration', async () => {
    const { fw } = await lab(...EXPORT, 'flow-export template timeout-rate 5', 'flow-export active refresh-interval 2', 'flow-export delay flow-create 10');
    expect((await type(fw, 'show running-config flow-export')).split('\n')).toEqual(['flow-export destination outside 10.2.0.10 2055', 'flow-export template timeout-rate 5', 'flow-export delay flow-create 10', 'flow-export active refresh-interval 2']);
    expect(await type(fw, 'show running-config policy-map')).toContain('  flow-export event-type all destination 10.2.0.10');
    for (const line of ['flow-export destination dmz 10.2.0.11 2055', 'flow-export template timeout-rate 0', 'flow-export active refresh-interval 61']) expect(await type(fw, line), line).toMatch(REFUSED);
    await type(fw, ...[11, 12, 13, 14].map((host) => `flow-export destination outside 10.2.0.${host} 2055`));
    expect(await type(fw, 'flow-export destination outside 10.2.0.15 2055')).toBe('ERROR: A maximum of 5 flow-export destinations can be configured.');
    await type(fw, 'policy-map global_policy', 'class inspection_default');
    expect(await type(fw, 'flow-export event-type all destination 10.2.0.10')).toMatch(REFUSED);
    await type(fw, 'exit', 'exit', 'clear configure flow-export');
    expect(await type(fw, 'show running-config flow-export')).toBe('');
  });
});
