/*
 * Probe — a router, a switch or a firewall reopened as it was goes on: its log is the one that was saved, and it sends no line of a boot nobody made.
 *
 * Measured on 67019a8a9 at the Import of the lab 04-fin-partie-4 of the Cisco book, a frozen moment: the six IOS devices wrote `%SYS-5-RESTART` and the
 * state of their interfaces after the lines of the lab, and sent them to the collector, 407 syslog frames of 3592 at that opening plus the ARP, the ESP
 * and the unreachables they cause, 11 % of its duration. A Linux machine already waited for its saved logs (`awaitSavedFiles`) and Windows already told
 * the two openings apart (`restoreLogs`); IOS, VRP and FortiOS now do. The counters of `show logging`, and the number an IOS device writes at the head of
 * what it sends, go on from the save; a file that does not carry them is counted from its lines, which is what the book on syslog prints (11, then
 * `<189>19:`).
 *
 * On 67019a8a9 six cases of nine fall: the datagrams sent at the opening, the logs of the four devices, and the file without counters. The three others
 * pass on both sides: the witness of the lab, the next message, written and sent once the topology is open, and the opening where time has passed, which
 * is a boot and says so.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __setDefaultScheduler, VirtualTimeScheduler } from '@/events/Scheduler';
import { createDevice } from '@/network';
import type { DeviceType, EthernetFrame, IPv4Packet, UDPPacket } from '@/network/core/types';
import type { Equipment } from '@/network/equipment/Equipment';
import { Cable } from '@/network/hardware/Cable';
import { buildConnection, type Connection } from '@/store/networkStore';
import type { SavedLogBuffer } from '@/network/devices/inspection/config/LoggingConfig';
import { deflatedBytes, unpackedJson } from '@/store/packedJson';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

type Typed = Equipment & { executeCommand(line: string): Promise<string> };
type Moment = 'frozen' | 'timePasses';

const LAB: ReadonlyArray<readonly [DeviceType, string, string]> = [
  ['linux-server', 'LOG-R1', ''], ['linux-server', 'LOG-SW1', ''], ['linux-server', 'LOG-AR1', ''], ['linux-server', 'LOG-FGT', ''],
  ['router-cisco', 'R1', 'GigabitEthernet0/0'], ['switch-cisco', 'SW1', 'FastEthernet0/1'],
  ['router-huawei', 'AR1', 'GE0/0/0'], ['firewall-fortinet', 'FGT', 'port1'],
];

const TYPED: Record<string, readonly string[]> = {
  R1: ['enable', 'configure terminal', 'logging buffered 64000', 'interface GigabitEthernet0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'logging host 10.0.0.9', 'end'],
  SW1: ['enable', 'configure terminal', 'logging buffered 64000', 'interface vlan 1', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'logging host 10.0.0.9', 'end'],
  AR1: ['system-view', 'info-center loghost 10.0.0.9', 'interface GigabitEthernet0/0/0', 'ip address 10.0.0.1 24', 'return'],
  FGT: ['config system global', 'set hostname FGT-EDGE', 'end'],
};

const LOG_OF: Record<string, readonly string[]> = {
  R1: ['enable', 'show logging'], SW1: ['enable', 'show logging'], AR1: ['display logbuffer'],
  FGT: ['execute log filter category event', 'execute log filter view-lines 1000', 'execute log display'],
};

const DATED = /%[A-Z0-9_]+[-/]\d[-/]|\bdate=/;

async function type(device: Typed, lines: readonly string[]): Promise<string> {
  let answer = '';
  for (const line of lines) answer = String(await device.executeCommand(line));
  return answer;
}

const answerOf = (name: string, device: Typed): Promise<string> => type(device, LOG_OF[name]);
const logOf = async (name: string, device: Typed): Promise<string[]> => (await answerOf(name, device)).split('\n').filter((line) => DATED.test(line));

describe('network devices saved, then reopened', () => {
  let clock: VirtualTimeScheduler;
  let mine: ReadonlyMap<string, Typed>;
  let connections: Connection[];

  const named = (devices: Iterable<Equipment>): ReadonlyMap<string, Typed> =>
    new Map([...devices].map((device, index) => [LAB[index][1], device as Typed]));

  const saved = (moment: Moment): TopologyExport => {
    const devices = new Map<string, Equipment>([...mine.values()].map((device) => [device.getId(), device]));
    return JSON.parse(JSON.stringify(exportTopology('lab', devices, connections, { moment }))) as TopologyExport;
  };

  const reopened = async (topology: TopologyExport): Promise<ReadonlyMap<string, Typed>> => {
    const { deviceInstances, warnings } = await importTopology(topology);
    expect(warnings).toEqual([]);
    return named(deviceInstances.values());
  };

  const syslogSentWhile = async (work: () => Promise<unknown>): Promise<string[]> => {
    const frames: EthernetFrame[] = [];
    const carry = Cable.prototype.transmit;
    const spy = vi.spyOn(Cable.prototype, 'transmit').mockImplementation(function transmit(this: Cable, frame, port) {
      frames.push(frame);
      return carry.call(this, frame, port);
    });
    await work();
    spy.mockRestore();
    return frames.map(({ payload }) => (payload as IPv4Packet | undefined)?.payload as UDPPacket | undefined)
      .filter((datagram): datagram is UDPPacket => datagram?.type === 'udp' && datagram.destinationPort === 514)
      .map(({ payload }) => String((payload as { message?: unknown }).message));
  };

  beforeEach(async () => {
    restoreProductionDefaults();
    clock = new VirtualTimeScheduler();
    __setDefaultScheduler(clock);
    mine = named(LAB.map(([deviceType, name]) => {
      const device = createDevice(deviceType, 0, 0, name);
      if (!device.getIsPoweredOn()) device.powerOn();
      return device;
    }));
    connections = LAB.filter(([, , port]) => port !== '').map(([, name, port]) =>
      buildConnection(mine.get(`LOG-${name}`)!, 'eth0', mine.get(name)!, port, 'ethernet')!);
    for (const [name, device] of mine) if (name.startsWith('LOG-')) await device.executeCommand('sudo ip addr add 10.0.0.9/24 dev eth0');
    clock.advance(60_000);
    for (const [name, lines] of Object.entries(TYPED)) await type(mine.get(name)!, lines);
    clock.advance(60_000);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('the lab is sound: each log has lines, and a new one crosses the cable', async () => {
    for (const name of Object.keys(TYPED)) expect(await logOf(name, mine.get(name)!), name).not.toHaveLength(0);
    expect(await syslogSentWhile(() => type(mine.get('R1')!, ['enable', 'configure terminal', 'interface Loopback7', 'end']))).not.toEqual([]);
  });

  it('sends no line at the opening', async () => {
    const topology = saved('frozen');
    expect(await syslogSentWhile(() => reopened(topology))).toEqual([]);
  });

  it.each(Object.keys(TYPED))('finds the log of %s as it was saved', async (name) => {
    const topology = saved('frozen');
    const before = await answerOf(name, mine.get(name)!);
    expect(await answerOf(name, (await reopened(topology)).get(name)!)).toBe(before);
  });

  it('counts the lines of a file that carries no counter', async () => {
    const topology = saved('frozen');
    const router = topology.devices.find(({ name }) => name === 'R1')!;
    const { buffer } = unpackedJson<{ buffer: SavedLogBuffer }>(router.logs!);
    router.logs = deflatedBytes(new TextEncoder().encode(JSON.stringify({ buffer: { lines: buffer.lines, sequence: buffer.sequence } })));
    const total = buffer.lines.length;
    const answer = await answerOf('R1', (await reopened(topology)).get('R1')!);
    expect(answer).toContain(`Buffer logging:  level debugging, ${total} messages logged`);
    expect(answer).toContain(`Trap logging: level informational, ${total} message lines logged`);
  });

  it('writes and sends the next message once it is open', async () => {
    const r1 = (await reopened(saved('frozen'))).get('R1')!;
    const before = await logOf('R1', r1);
    expect(await syslogSentWhile(() => type(r1, ['enable', 'configure terminal', 'interface Loopback7', 'end']))).not.toEqual([]);
    const after = await logOf('R1', r1);
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after.slice(before.length).join('\n')).toContain('%SYS-5-CONFIG_I: Configured from console by console');
  });

  it('says and sends the boot when time has passed', async () => {
    const topology = saved('timePasses');
    let after: ReadonlyMap<string, Typed> = new Map();
    expect(await syslogSentWhile(async () => { after = await reopened(topology); })).not.toEqual([]);
    for (const name of ['R1', 'SW1']) expect((await logOf(name, after.get(name)!)).join('\n'), name).toContain('%SYS-5-RESTART');
  });
});
