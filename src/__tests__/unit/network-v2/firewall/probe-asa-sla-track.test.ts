/*
 * SLA operations, tracked objects and tracked static routes of the ASA, on the IP SLA engine of the routers.
 * Authority: ASA command reference (sla monitor, sla monitor schedule, type echo, num-packets, request-data-size, frequency,
 * timeout, threshold, tos, track rtr, show track, show sla monitor configuration and operational-state, route).
 * On the previous sources 8 of the 9 cases fall; the witness (a floating static route) passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Cli { executeCommand(line: string): Promise<string> }

const REFUSED = /ERROR: %/;
let clock: VirtualTimeScheduler;

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function seconds(count: number): Promise<void> {
  for (let at = 0; at < count * 2; at++) {
    clock.advance(500);
    for (let turn = 0; turn < 4; turn++) await new Promise((resolve) => { setImmediate(resolve); });
  }
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const SLA = ['sla monitor 123', 'type echo protocol ipIcmpEcho 198.51.100.1 interface outside', 'timeout 1000', 'frequency 3', 'exit'];
const TRACKED = [...SLA, 'sla monitor schedule 123 life forever start-time now', 'track 1 rtr 123 reachability', 'route outside 0.0.0.0 0.0.0.0 10.1.1.2 1 track 1', 'route backup 0.0.0.0 0.0.0.0 10.2.2.2 254'];

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const first = new LinuxPC('linux-pc', 'ISP1', 0, 0);
  const second = new LinuxPC('linux-pc', 'ISP2', 0, 0);
  new Cable('a').connect(fw.getPort('GigabitEthernet0/0')!, first.getPort('eth0')!);
  new Cable('b').connect(fw.getPort('GigabitEthernet0/1')!, second.getPort('eth0')!);
  await type(first, 'sudo ip addr add 10.1.1.2/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip addr add 198.51.100.1/32 dev lo');
  await type(second, 'sudo ip addr add 10.2.2.2/24 dev eth0', 'sudo ip link set eth0 up');
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif outside', 'ip address 10.1.1.1 255.255.255.0', 'no shutdown',
    'interface GigabitEthernet0/1', 'nameif backup', 'ip address 10.2.2.1 255.255.255.0', 'no shutdown', 'exit',
    'route outside 198.51.100.1 255.255.255.255 10.1.1.2', ...settings);
  return { fw, first, second };
}

const gateway = async (fw: AsaFirewall): Promise<string | undefined> => /^S\*.*via ([\d.]+)/m.exec(await type(fw, 'show route'))?.[1];

describe('the operation', () => {
  it('witness: a floating route waits behind the first one', async () => {
    const { fw } = await lab('route outside 0.0.0.0 0.0.0.0 10.1.1.2', 'route backup 0.0.0.0 0.0.0.0 10.2.2.2 254');
    expect(await gateway(fw)).toBe('10.1.1.2');
  });

  it('probes at its frequency and keeps its state', async () => {
    const { fw } = await lab(...SLA, 'sla monitor schedule 123 life forever start-time now');
    await seconds(7);
    const view = await type(fw, 'show sla monitor operational-state 123');
    expect(view).toContain('Entry number: 123');
    expect(view).toContain('Number of operations attempted: 3');
    expect(view).toContain('Current seconds left in Life: Forever');
    expect(view).toContain('Operational state of entry: Active');
    expect(view).toContain('Latest operation return code: OK');
    expect(view).toMatch(/NumOfRTT: 3 +RTTSum: \d+ +RTTSum2: /);
  });

  it('says its whole configuration, defaults included', async () => {
    const { fw } = await lab(...SLA, 'sla monitor schedule 123 life forever start-time now');
    expect((await type(fw, 'show sla monitor configuration 123')).split('\n').map((line) => line.trim())).toEqual([
      'SA Agent, Infrastructure Engine-II', 'Entry number: 123', 'Owner:', 'Tag:', 'Type of operation to perform: echo', 'Target address: 198.51.100.1', 'Interface: outside',
      'Number of packets: 1', 'Request size (ARR data portion): 28', 'Operation timeout (milliseconds): 1000', 'Type Of Service parameters: 0x0', 'Verify data: No',
      'Operation frequency (seconds): 3', 'Next Scheduled Start Time: Start Time already passed', 'Group Scheduled : FALSE', 'Life (seconds): Forever', 'Entry Ageout (seconds): never',
      'Recurring (Starting Everyday): FALSE', 'Status of entry (SNMP RowStatus): Active', 'Enhanced History:',
    ]);
  });

  it('stays pending until its schedule and ends with its life', async () => {
    const { fw } = await lab(...SLA);
    const state = async (): Promise<string> => /Operational state of entry: (\w+)/.exec(await type(fw, 'show sla monitor operational-state 123'))![1];
    await seconds(4);
    expect(await state()).toBe('Pending');
    await type(fw, 'sla monitor schedule 123 start-time after 00:00:05 life 10');
    await seconds(3);
    expect(await state()).toBe('Pending');
    await seconds(4);
    expect(await state()).toBe('Active');
    await seconds(12);
    expect(await state()).toBe('Inactive');
  });

  it('is one unit: num-packets fails only when every packet is lost', async () => {
    const { fw, first } = await lab('sla monitor 5', 'type echo protocol ipIcmpEcho 198.51.100.1 interface outside', 'num-packets 3', 'timeout 1000', 'frequency 10', 'exit', 'sla monitor schedule 5 life forever start-time now');
    await seconds(2);
    expect(await type(fw, 'show sla monitor operational-state 5')).toContain('Latest operation return code: OK');
    await type(first, 'sudo ip addr del 198.51.100.1/32 dev lo');
    await seconds(16);
    expect(await type(fw, 'show sla monitor operational-state 5')).toMatch(/Timeout occurred: TRUE[\s\S]*return code: Timeout/);
  });

  it('cannot be changed once scheduled', async () => {
    const { fw } = await lab(...SLA, 'sla monitor schedule 123 life forever start-time now');
    expect(await type(fw, 'sla monitor 123')).toMatch(REFUSED);
    await type(fw, 'no sla monitor 123');
    expect(await type(fw, 'show running-config sla monitor')).toBe('');
  });

  it('refuses what it could not run', async () => {
    const { fw } = await lab();
    for (const line of ['sla monitor 0', 'sla monitor schedule 9 start-time now', 'track 501 rtr 1 reachability', 'track 1 rtr 1 state', 'route outside 0 0 10.1.1.2 track 900']) expect(await type(fw, line), line).toMatch(REFUSED);
    await type(fw, 'sla monitor 4');
    expect(await type(fw, 'frequency 3')).toMatch(REFUSED);
    expect(await type(fw, 'type echo protocol ipIcmpEcho 198.51.100.1 interface dmz')).toMatch(REFUSED);
    await type(fw, 'type echo protocol ipIcmpEcho 198.51.100.1 interface outside');
    expect(await type(fw, 'frequency 3')).toMatch(REFUSED);
    expect(await type(fw, 'request-data-size 4')).toMatch(REFUSED);
  });
});

describe('the tracked route', () => {
  it('gives way to the backup when the target is lost, and comes back', async () => {
    const { fw, first } = await lab(...TRACKED);
    await seconds(4);
    expect(await gateway(fw)).toBe('10.1.1.2');
    await type(first, 'sudo ip addr del 198.51.100.1/32 dev lo');
    await seconds(6);
    expect(await gateway(fw)).toBe('10.2.2.2');
    const down = await type(fw, 'show track 1');
    expect(down).toMatch(/^Track 1\n {2}Response Time Reporter 123 reachability\n {2}Reachability is Down\n {2}\d+ changes?, last change 00:00:0\d\n {2}Latest operation return code: Timeout/);
    expect(down).toMatch(/\n {2}Tracked by:\n {4}STATIC-IP-ROUTING 0$/);
    await type(first, 'sudo ip addr add 198.51.100.1/32 dev lo');
    await seconds(6);
    expect(await gateway(fw)).toBe('10.1.1.2');
    expect(await type(fw, 'show track')).toContain('Reachability is Up');
  });

  it('comes back from the saved configuration and from the topology', async () => {
    const { fw } = await lab(...TRACKED);
    const wanted = ['sla monitor 123', ' type echo protocol ipIcmpEcho 198.51.100.1 interface outside', ' timeout 1000', ' frequency 3', 'sla monitor schedule 123 life forever start-time now'];
    expect((await type(fw, 'show running-config sla monitor')).split('\n')).toEqual(wanted);
    expect(await type(fw, 'show running-config track')).toBe('track 1 rtr 123 reachability');
    expect(await type(fw, 'show running-config route')).toContain('route outside 0.0.0.0 0.0.0.0 10.1.1.2 1 track 1');
    await type(fw, 'interface GigabitEthernet0/0', 'nameif wan', 'exit');
    expect(await type(fw, 'show running-config sla monitor')).toContain('interface wan');
    expect(await type(fw, 'show running-config route')).toContain('route wan 0.0.0.0 0.0.0.0 10.1.1.2 1 track 1');
    const twin = [...(await importTopology(JSON.parse(JSON.stringify(exportTopology('t', new Map([[fw.getId(), fw]]), []))))).deviceInstances.values()][0] as AsaFirewall;
    await type(twin, 'enable', 'configure terminal');
    expect(await type(twin, 'show running-config sla monitor')).toBe(await type(fw, 'show running-config sla monitor'));
    expect(await type(twin, 'show running-config track')).toBe('track 1 rtr 123 reachability');
    await type(fw, 'clear configure track', 'clear configure sla monitor');
    expect(await type(fw, 'show running-config track')).toBe('');
    expect(await type(fw, 'show running-config sla monitor')).toBe('');
  });
});
