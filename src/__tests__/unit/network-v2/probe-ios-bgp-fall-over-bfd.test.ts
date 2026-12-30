/*
 * `neighbor ... fall-over bfd` on an IOS router: the session is watched by BFD and lost as soon as BFD loses it.
 * Before the fix the line was stored and shown but no BFD session existed: the second and third cases fell. The witness (BGP
 * alone waits for its hold time) passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let clock: VirtualTimeScheduler;

async function type(device: CiscoRouter, ...lines: string[]): Promise<string> {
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

const BFD = 'bfd interval 100 min_rx 100 multiplier 3';

async function lab(watched: boolean): Promise<readonly [CiscoRouter, CiscoRouter]> {
  const routers = [1, 2].map((host) => new CiscoRouter(`R${host}`, 0, 0)) as [CiscoRouter, CiscoRouter];
  const middle = new GenericSwitch('switch-generic', 'SW', 8).getPorts();
  for (const [at, router] of routers.entries()) {
    new Cable(`c${at}`).connect(router.getPort('GigabitEthernet0/0')!, middle[at]);
    const [own, other] = [at + 1, 2 - at];
    await type(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', `ip address 10.0.1.${own} 255.255.255.0`, ...(watched ? [BFD] : []), 'no shutdown', 'exit',
      `router bgp 6500${own}`, `neighbor 10.0.1.${other} remote-as 6500${other}`, ...(watched ? [`neighbor 10.0.1.${other} fall-over bfd`] : []), 'end');
  }
  await seconds(140);
  return routers;
}

const established = async (router: CiscoRouter): Promise<boolean> => /10\.0\.1\.2 .* \d+\s*$/m.test(await type(router, 'show ip bgp summary'));

describe('neighbor fall-over bfd', () => {
  it('witness: BGP alone keeps a silent neighbour', async () => {
    const [first, second] = await lab(false);
    expect(await established(first)).toBe(true);
    second.getPort('GigabitEthernet0/0')!.setUp(false);
    await seconds(2);
    expect(await established(first)).toBe(true);
  });

  it('opens a BFD session and loses the neighbour with it', async () => {
    const [first, second] = await lab(true);
    expect(await established(first)).toBe(true);
    expect(await type(first, 'show bfd neighbors')).toMatch(/\n10\.0\.1\.2 .* Up +/);
    second.getPort('GigabitEthernet0/0')!.setUp(false);
    await seconds(2);
    expect(await established(first)).toBe(false);
    second.getPort('GigabitEthernet0/0')!.setUp(true);
    await seconds(150);
    expect(await established(first)).toBe(true);
  });

  it('closes the BFD session with its command', async () => {
    const [first] = await lab(true);
    await type(first, 'configure terminal', 'router bgp 65001', 'no neighbor 10.0.1.2 fall-over bfd', 'end');
    expect(await type(first, 'show bfd neighbors')).not.toContain('10.0.1.2');
    expect(await type(first, 'show running-config')).not.toContain('fall-over');
    expect(await established(first)).toBe(true);
  });
});
