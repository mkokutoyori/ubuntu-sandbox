/**
 * What a reopened ASA says of its log: the counters of every destination, the messages sent to each collector and the
 * ASDM buffer are those of the save, and the save itself is not a command the unit logs.
 *
 * Measured on 4f109f816: the buffer came back, the counters of the trap, history, mail and ASDM destinations and the
 * `UDP TX` of a collector restarted at zero, the ASDM buffer was empty, and every save added
 * `%ASA-5-111008: User 'enable_15' executed the 'more system:running-config' command.` to the log and to the collector.
 *
 * Discrimination on 4f109f816: 4 cases of 8 fall. The four others pass on both sides: the witness of the lab, the silent
 * opening and the count that goes on (non-regression), and the count that starts again once time has passed (the
 * behaviour a reboot must keep).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { MACAddress, resetCounters, type EthernetFrame, type IPv4Packet, type UDPPacket } from '@/network/core/types';
import { createDevice, resetDeviceCounters } from '@/network/devices/DeviceFactory';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import type { Equipment } from '@/network/equipment/Equipment';
import { Cable } from '@/network/hardware/Cable';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { buildConnection, type Connection } from '@/store/networkStore';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

type Typed = Equipment & { executeCommand(line: string): Promise<string> };

const SETTINGS = [
  'enable', 'configure terminal', 'hostname HQ',
  'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', 'exit',
  'logging enable', 'logging buffered debugging', 'logging buffer-size 65536', 'logging trap informational',
  'logging asdm informational', 'logging asdm-buffer-size 100', 'logging history warnings', 'logging host inside 10.0.1.10',
];

async function type(device: Typed, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = String(await device.executeCommand(line));
  return last;
}

describe('an ASA saved, then reopened as it was', () => {
  let clock: VirtualTimeScheduler;
  let asa: AsaFirewall;
  let collector: Typed;
  let connections: Connection[];

  const saved = (moment: 'frozen' | 'timePasses'): TopologyExport => {
    const devices = new Map<string, Equipment>([asa, collector].map((device) => [device.getId(), device as Equipment]));
    return JSON.parse(JSON.stringify(exportTopology('lab', devices, connections, { moment }))) as TopologyExport;
  };

  const reopened = async (topology: TopologyExport): Promise<AsaFirewall> => {
    const { deviceInstances, warnings } = await importTopology(topology);
    expect(warnings).toEqual([]);
    return [...deviceInstances.values()].find((device) => device.getName() === 'HQ') as AsaFirewall;
  };

  const syslogSentWhile = async (work: () => Promise<unknown>): Promise<number> => {
    let sent = 0;
    const carry = Cable.prototype.transmit;
    const spy = vi.spyOn(Cable.prototype, 'transmit').mockImplementation(function transmit(this: Cable, frame: EthernetFrame, port) {
      const datagram = (frame.payload as IPv4Packet | undefined)?.payload as UDPPacket | undefined;
      if (datagram?.type === 'udp' && datagram.destinationPort === 514) sent++;
      return carry.call(this, frame, port);
    });
    await work();
    spy.mockRestore();
    return sent;
  };

  const logged = (unit: AsaFirewall): Promise<string> => type(unit, 'enable', 'show logging');
  const line = (text: string, start: string): string => text.split('\n').find((row) => row.trim().startsWith(start))!.trim();
  const countIn = (text: string, start: string): number => Number(/, (\d+) messages logged$/.exec(line(text, start))![1]);

  beforeEach(async () => {
    restoreProductionDefaults();
    resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
    clock = new VirtualTimeScheduler();
    __setDefaultScheduler(clock);
    asa = createDevice('firewall-cisco', 0, 0, 'HQ') as AsaFirewall;
    collector = createDevice('linux-server', 0, 0, 'LOG') as Typed;
    for (const device of [asa, collector]) if (!device.getIsPoweredOn()) device.powerOn();
    connections = [buildConnection(collector, 'eth0', asa, 'GigabitEthernet0/0', 'ethernet')!];
    await type(collector, 'sudo ip addr add 10.0.1.10/24 dev eth0', 'sudo ip link set eth0 up');
    clock.advance(60_000);
    await type(asa, ...SETTINGS);
    await type(asa, 'username bob password Ch4ngeMe!', 'no username bob', 'end', 'show version', 'disable');
    clock.advance(60_000);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('WITNESS: the unit has logged to every destination, and a new message crosses the cable', async () => {
    const view = await logged(asa);
    for (const destination of ['Buffer logging:', 'Trap logging:', 'ASDM logging:']) expect(countIn(view, destination), destination).toBeGreaterThan(0);
    expect(line(view, 'Logging to inside 10.0.1.10')).toMatch(/UDP TX:[1-9]\d* errors: 0 {2}dropped: 0$/);
    expect(await syslogSentWhile(() => type(asa, 'configure terminal', 'hostname HQ', 'end'))).toBeGreaterThan(0);
  });

  it('leaves no trace in the log of the unit it saves, nor in its collector', async () => {
    const before = await logged(asa);
    expect(await syslogSentWhile(async () => { saved('frozen'); saved('timePasses'); })).toBe(0);
    expect(asa.getLoggingConfig().bufferedLines().join('\n')).not.toContain('running-config');
    expect(before).toContain('%ASA-');
  });

  it('sends nothing to the collector while it opens', async () => {
    const topology = saved('frozen');
    expect(await syslogSentWhile(() => reopened(topology))).toBe(0);
  });

  it('answers show logging as it did when it was saved', async () => {
    const topology = saved('frozen');
    const before = await logged(asa);
    expect(await logged(await reopened(topology))).toBe(before);
  });

  it('goes on counting from there', async () => {
    const again = await reopened(saved('frozen'));
    const before = await logged(again);
    await type(again, 'configure terminal', 'username carol password Ch4ngeMe!', 'end');
    const after = await type(again, 'show logging');
    for (const destination of ['Buffer logging:', 'Trap logging:']) expect(countIn(after, destination), destination).toBeGreaterThan(countIn(before, destination));
  });

  it('keeps the counters of a unit that logs to its collector only', async () => {
    await type(asa, 'enable', 'configure terminal', 'no logging buffered', 'end', 'clear logging buffer', 'disable');
    const topology = saved('frozen');
    const before = await logged(asa);
    expect(await logged(await reopened(topology))).toBe(before);
  });

  it('starts counting again when time has passed since the save', async () => {
    const topology = saved('timePasses');
    const before = countIn(await logged(asa), 'Trap logging:');
    expect(countIn(await logged(await reopened(topology)), 'Trap logging:')).toBeLessThan(before);
  });

  it('keeps the messages of the ASDM buffer', async () => {
    const topology = saved('frozen');
    const before = await type(asa, 'enable', 'show logging asdm');
    expect(before).toContain('%ASA-');
    expect(await type(await reopened(topology), 'enable', 'show logging asdm')).toBe(before);
  });
});
