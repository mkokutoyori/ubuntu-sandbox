/*
 * Probe: `errdisable detect cause` / `show errdisable detect` (IOS XE 17.15 Catalyst 9600 command reference, pages 230-232 and 264-265) and
 * the link-flap cause they govern. The reference names the cause and the show layout but not the threshold; the 5 flaps in 10 seconds default
 * comes from Cisco's "Recover Errdisable Port State on Cisco IOS Platforms" (document 69980, `show errdisable flap-values`). A port that
 * flaps that often is put in err-disable, shown as err-disabled by `show interfaces status`, kept down until `errdisable recovery cause
 * link-flap` times out (300 s default) or `clear errdisable interface`; `no errdisable detect cause link-flap` turns the cause off. The
 * `errdisable flap-setting` command is not in the reference and is not implemented.
 *
 * Before the change `errdisable detect` and `show errdisable detect` were refused and nothing watched link flaps: 5 of 7 cases fall on the
 * base; the witness (4 flaps leave the port connected) and the 6-second spacing case (no flap burst) pass either way.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

let vts: VirtualTimeScheduler;

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); EquipmentRegistry.resetInstance();
  vts = new VirtualTimeScheduler();
  __setDefaultScheduler(vts);
});
afterEach(() => { __setDefaultScheduler(null); });

async function cfg(sw: CiscoSwitch, lines: readonly string[]): Promise<void> {
  for (const line of ['enable', 'configure terminal', ...lines, 'end']) await sw.executeCommand(line);
}

async function lab(config: readonly string[] = []) {
  const sw = new CiscoSwitch('switch-cisco', 'SW', 8);
  const peer = new CiscoSwitch('switch-cisco', 'PEER', 8);
  sw.powerOn(); peer.powerOn();
  new Cable('c').connect(sw.getPort('FastEthernet0/3') as never, peer.getPort('FastEthernet0/1') as never);
  await cfg(sw, config);
  return { sw, peer };
}

async function flap(peer: CiscoSwitch, times: number): Promise<void> {
  for (let i = 0; i < times; i++) {
    await cfg(peer, ['interface FastEthernet0/1', 'shutdown']);
    await cfg(peer, ['interface FastEthernet0/1', 'no shutdown']);
  }
}

const status = (sw: CiscoSwitch) => sw.executeCommand('show interfaces FastEthernet0/3 status');

describe('errdisable detect cause link-flap', () => {
  it('witness: 4 flaps in 10 seconds leave the port connected', async () => {
    const { sw, peer } = await lab();
    await flap(peer, 4);
    expect(await status(sw)).toMatch(/^Fa0\/3\s+connected/m);
  });

  it('5 flaps in 10 seconds err-disable the port', async () => {
    const { sw, peer } = await lab();
    await flap(peer, 5);
    expect(await status(sw)).toMatch(/^Fa0\/3\s+err-disabled/m);
  });

  it('the cause is logged as an ERR_DISABLE', async () => {
    const { sw, peer } = await lab();
    await flap(peer, 5);
    expect(await sw.executeCommand('show logging')).toMatch(/PM-4-ERR_DISABLE.*link-flap error detected on FastEthernet0\/3/);
  });

  it('flaps spread over more than 10 seconds do not count', async () => {
    const { sw, peer } = await lab();
    for (let i = 0; i < 5; i++) { await flap(peer, 1); vts.advance(6_000); }
    expect(await status(sw)).toMatch(/^Fa0\/3\s+connected/m);
  });

  it('no errdisable detect cause link-flap turns the cause off and show errdisable detect says so', async () => {
    const { sw, peer } = await lab(['no errdisable detect cause link-flap']);
    await flap(peer, 6);
    expect(await status(sw)).toMatch(/^Fa0\/3\s+connected/m);
    expect(await sw.executeCommand('show errdisable detect')).toMatch(/^link-flap\s+Disabled\s+port$/m);
    expect(await sw.executeCommand('show running-config')).toContain('no errdisable detect cause link-flap');
  });

  it('errdisable recovery cause link-flap brings the port back after the interval', async () => {
    const { sw, peer } = await lab(['errdisable recovery cause link-flap']);
    await flap(peer, 5);
    expect(await status(sw)).toMatch(/^Fa0\/3\s+err-disabled/m);
    vts.advance(301_000);
    expect(await status(sw)).toMatch(/^Fa0\/3\s+connected/m);
  });

  it('show errdisable detect prints the reference layout with every reason enabled by default', async () => {
    const { sw } = await lab();
    const out = await sw.executeCommand('show errdisable detect');
    expect(out).toContain('ErrDisable Reason    Detection               Mode');
    expect(out).toMatch(/^link-flap\s+Enabled\s+port$/m);
    expect(out).toMatch(/^psecure-violation\s+Enabled\s+port\/vlan$/m);
  });
});
