/**
 * Probe — the %LINK / %LINEPROTO lines IOS writes when an interface changes state, in
 * production conditions (interfaces boot shut, an uncabled port has no carrier).
 *
 * Measured before the fix, in the lab of the Syslog book:
 *  - `no shutdown` on Loopback0 logged "changed state to down": a loopback port was not
 *    carrierless, so it never came up;
 *  - a Catalyst SVI was logged as `Vlanif1` (the VRP name) and its `shutdown` as a carrier loss
 *    (%LINK-3-UPDOWN down) instead of %LINK-5-CHANGED administratively down;
 *  - an uncabled port logged a %LINEPROTO "down" on `no shutdown` and again on `shutdown`,
 *    although its line protocol was never up;
 *  - a switch port cabled to a router port that is still shut logged "changed state to up".
 * IOS logs a transition, from the state the interface was in: LINEPROTO only follows a line
 * protocol that was up (or comes up).
 *
 * Discrimination with `git stash`: 6 of the 7 cases fall before the fix. The one that passes
 * either way is the witness that a cabled pair still logs both up lines once the router port
 * is opened.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  restoreProductionDefaults();
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.clear();
});

type Ios = CiscoRouter | CiscoSwitch;

async function configure(device: Ios, ...lines: string[]): Promise<void> {
  for (const line of ['configure terminal', ...lines, 'end']) await device.executeCommand(line);
}

async function cleared(device: Ios): Promise<Ios> {
  await device.executeCommand('enable');
  await configure(device, 'logging buffered 64000 debugging');
  await device.executeCommand('clear logging');
  return device;
}

async function events(device: Ios): Promise<string[]> {
  return (await device.executeCommand('show logging | include %LINK|%LINEPROTO')).split('\n')
    .map((line) => /(%LINK\S*|%LINEPROTO\S*) (.*)$/.exec(line))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => `${match[1]} ${match[2]}`);
}

describe('IOS logs an interface transition from the state it was in', () => {
  it('a loopback comes back up after `no shutdown`', async () => {
    const router = await cleared(new CiscoRouter('R1'));
    await configure(router, 'interface Loopback0', 'ip address 10.0.0.1 255.255.255.255');
    await router.executeCommand('clear logging');
    await configure(router, 'interface Loopback0', 'shutdown', 'no shutdown');
    expect(await events(router)).toEqual([
      '%LINK-5-CHANGED: Interface Loopback0, changed state to administratively down',
      '%LINEPROTO-5-UPDOWN: Line protocol on Interface Loopback0, changed state to down',
      '%LINK-3-UPDOWN: Interface Loopback0, changed state to up',
      '%LINEPROTO-5-UPDOWN: Line protocol on Interface Loopback0, changed state to up',
    ]);
  });

  it('an SVI is named VlanN and comes up with an active port', async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW1', 4);
    const pc = new LinuxPC('linux-pc', 'PC1');
    new Cable('pc').connect(sw.getPort('FastEthernet0/1')!, [...pc.getPorts().values()][0]);
    await cleared(sw);
    await configure(sw, 'interface vlan 1', 'no shutdown');
    const lines = await events(sw);
    expect(lines).toContain('%LINK-3-UPDOWN: Interface Vlan1, changed state to up');
    expect(lines.join('\n')).not.toContain('Vlanif');
  });

  it('shutting an SVI is an administrative change, not a carrier loss', async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW1', 4);
    const pc = new LinuxPC('linux-pc', 'PC1');
    new Cable('pc').connect(sw.getPort('FastEthernet0/1')!, [...pc.getPorts().values()][0]);
    await cleared(sw);
    await configure(sw, 'interface vlan 1', 'no shutdown');
    await sw.executeCommand('clear logging');
    await configure(sw, 'interface vlan 1', 'shutdown');
    expect(await events(sw)).toEqual([
      '%LINK-5-CHANGED: Interface Vlan1, changed state to administratively down',
      '%LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan1, changed state to down',
    ]);
  });

  it('`no shutdown` on an uncabled port logs the link going down, and nothing about the line protocol', async () => {
    const router = await cleared(new CiscoRouter('R1'));
    await configure(router, 'interface GigabitEthernet0/2', 'no shutdown');
    expect(await events(router)).toEqual(['%LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down']);
  });

  it('`shutdown` on an uncabled port logs the administrative change only', async () => {
    const router = await cleared(new CiscoRouter('R1'));
    await configure(router, 'interface GigabitEthernet0/2', 'no shutdown');
    await router.executeCommand('clear logging');
    await configure(router, 'interface GigabitEthernet0/2', 'shutdown');
    expect(await events(router)).toEqual(['%LINK-5-CHANGED: Interface GigabitEthernet0/2, changed state to administratively down']);
  });

  it('a switch port cabled to a router port still shut stays down', async () => {
    const router = new CiscoRouter('R1');
    const sw = new CiscoSwitch('switch-cisco', 'SW1', 4);
    await cleared(sw);
    new Cable('uplink').connect(router.getPort('GigabitEthernet0/0')!, sw.getPort('FastEthernet0/1')!);
    expect((await events(sw)).join('\n')).not.toContain('FastEthernet0/1, changed state to up');
  });

  it('both ends log up once the router port is opened', async () => {
    const router = await cleared(new CiscoRouter('R1'));
    const sw = new CiscoSwitch('switch-cisco', 'SW1', 4);
    new Cable('uplink').connect(router.getPort('GigabitEthernet0/0')!, sw.getPort('FastEthernet0/1')!);
    await cleared(sw);
    await configure(router, 'interface GigabitEthernet0/0', 'no shutdown');
    expect(await events(router)).toContain('%LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/0, changed state to up');
    expect(await events(sw)).toContain('%LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/1, changed state to up');
  });
});
