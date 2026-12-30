/*
 * BFD for the BGP neighbours of the ASA, on the agent shared by the routers and the FortiGate, facing a simulated IOS router.
 * Authority: ASA command reference (bfd interval, neighbor fall-over bfd, show bfd neighbors, show bfd summary).
 * On the previous sources every case falls but the witness (BGP alone keeps a silent neighbour until its hold time).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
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

async function lab(watched: boolean) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const router = new CiscoRouter('R1', 0, 0);
  const hub = new GenericSwitch('switch-generic', 'SW', 8);
  const [first, second] = hub.getPorts();
  new Cable('a').connect(fw.getPort('GigabitEthernet0/0')!, first);
  new Cable('b').connect(router.getPort('GigabitEthernet0/0')!, second);
  await type(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.1.2 255.255.255.0', ...(watched ? ['bfd interval 100 min_rx 100 multiplier 3'] : []), 'no shutdown', 'exit',
    'router bgp 65002', 'neighbor 10.0.1.1 remote-as 65001', ...(watched ? ['neighbor 10.0.1.1 fall-over bfd'] : []), 'end');
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif outside', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', ...(watched ? ['bfd interval 100 min_rx 100 multiplier 3'] : []), 'exit',
    'router bgp 65001', 'address-family ipv4 unicast', 'neighbor 10.0.1.2 remote-as 65002', ...(watched ? ['neighbor 10.0.1.2 fall-over bfd'] : []), 'exit-address-family', 'exit');
  await seconds(140);
  return { fw, router };
}

const established = async (fw: AsaFirewall): Promise<boolean> => /\n10\.0\.1\.2 +4 +65002 .* \d+ *$/m.test(await type(fw, 'show bgp summary'));

describe('BFD for BGP', () => {
  it('witness: BGP alone waits for its hold time', async () => {
    const { fw, router } = await lab(false);
    expect(await established(fw)).toBe(true);
    router.getPort('GigabitEthernet0/0')!.setUp(false);
    await seconds(2);
    expect(await established(fw)).toBe(true);
    expect(await type(fw, 'show bfd neighbors')).toBe('');
  });

  it('brings a session up and drops the neighbour as soon as it is silent', async () => {
    const { fw, router } = await lab(true);
    expect(await established(fw)).toBe(true);
    expect(await type(fw, 'show bfd neighbors')).toMatch(/^OurAddr +NeighAddr +LD\/RD +RH +Holdown\(mult\) +State +Int\n10\.0\.1\.1 +10\.0\.1\.2 +\d+\/\d+ +1 +300 \(3 \) +Up +outside$/);
    expect(await type(fw, 'show bfd summary')).toMatch(/Session +Up +Down\nTotal +1 +1 +0$/);
    router.getPort('GigabitEthernet0/0')!.setUp(false);
    await seconds(2);
    expect(await type(fw, 'show bfd summary')).toMatch(/Total +1 +0 +1$/);
    expect(await established(fw)).toBe(false);
  });

  it('renders and refuses its settings', async () => {
    const { fw } = await lab(true);
    expect(await type(fw, 'show running-config interface GigabitEthernet0/0')).toContain(' bfd interval 100 min_rx 100 multiplier 3');
    expect(await type(fw, 'show running-config router')).toContain('  neighbor 10.0.1.2 fall-over bfd');
    await type(fw, 'interface GigabitEthernet0/0');
    for (const line of ['bfd interval 10 min_rx 100 multiplier 3', 'bfd interval 100 min_rx 100 multiplier 2']) expect(await type(fw, line), line).toMatch(REFUSED);
    await type(fw, 'no bfd interval 100 min_rx 100 multiplier 3', 'exit');
    expect(await type(fw, 'show bfd neighbors')).toBe('');
  });
});
