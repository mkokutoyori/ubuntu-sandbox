/*
 * What `ip address` and `no shutdown` answer when the network is already on another interface, or when the address is not a host.
 *
 * Authority, terminal captures of real routers read on GitHub:
 * - an interface that is shut keeps the address with a warning and `no shutdown` is refused: IOS 12.4 (PiotrRogulski/TD_lab3 R3.txt,
 *   Georgios24816/hsrm Aufgabe2_a1.txt), IOL (actswartz/lab-tutor sample-iol01-fail.json, `show ip interface brief` included);
 * - the warning comes twice on IOS 15.2 and names the lowest network (Doarte45/OpenNetOps ios-real.json, lab-tutor), once on an
 *   interface that is up (ios-real.json, Loopback5);
 * - an interface that is shut does not stand in the way of another one (R3.txt, Ethernet0/0 after Ethernet0/2);
 * - `Bad mask ... for address` and `Not a valid host address` (ios-real.json).
 * That an interface which is up keeps its former address is deduced from the refused `no shutdown`, no capture shows it.
 *
 * Measured before: every address was accepted without a word on two interfaces, and a network or broadcast address too.
 *
 * Discriminated on the commit before the change: 8 of the 13 cases fall. Five pass either way: the two witnesses, and the three
 * addresses that must stay accepted (an interface that is shut, another VRF, a network that was freed).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { MACAddress, resetCounters } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { restoreProductionDefaults } from '../../support/productionDefaults';

let router: CiscoRouter;

const type = async (...lines: string[]): Promise<string> => {
  let last = '';
  for (const line of lines) last = await router.executeCommand(line);
  return last;
};

const brief = async (name: string): Promise<string> =>
  (await router.executeCommand('do show ip interface brief')).split('\n').find((line) => line.startsWith(name))?.replace(/\s+/g, ' ').trim() ?? '';

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
  restoreProductionDefaults();
  router = new CiscoRouter('R1');
  await type('enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.12.1 255.255.255.252', 'no shutdown');
});

describe('two interfaces on one network', () => {
  it('witness: another network is accepted and the interface comes up', async () => {
    expect(await type('interface GigabitEthernet0/1', 'ip address 10.0.13.1 255.255.255.0')).toBe('');
    expect(await type('no shutdown')).not.toContain('%');
    expect(await brief('GigabitEthernet0/1')).toMatch(/10\.0\.13\.1 YES manual (?!administratively)/);
  });

  it('warns on an interface that is shut, keeps the address and refuses to enable it', async () => {
    const warning = '% 10.0.12.0 overlaps with GigabitEthernet0/0';
    expect(await type('interface GigabitEthernet0/1', 'ip address 10.0.12.5 255.255.255.0')).toBe(`${warning}\n${warning}`);
    expect(await brief('GigabitEthernet0/1')).toContain('10.0.12.5 YES manual administratively down down');
    expect(await type('no shutdown')).toBe(`${warning}\nGigabitEthernet0/1: incorrect IP address assignment`);
    expect(await brief('GigabitEthernet0/1')).toContain('administratively down down');
  });

  it('refuses on an interface that is up', async () => {
    expect(await type('interface Loopback5', 'ip address 10.0.12.1 255.255.255.0')).toBe('% 10.0.12.0 overlaps with GigabitEthernet0/0');
    expect(await brief('Loopback5')).toContain('unassigned');
    expect(await type('ip address 5.5.5.5 255.255.255.255')).toBe('');
  });

  it('names the lowest network it meets', async () => {
    await type('interface Loopback0', 'ip address 10.20.255.3 255.255.255.255', 'interface Loopback10', 'ip address 10.20.30.1 255.255.255.0');
    expect(await type('interface GigabitEthernet0/1', 'ip address 10.20.32.1 255.255.0.0')).toContain('% 10.20.0.0 overlaps with Loopback10');
  });

  it('refuses a secondary address in the same way', async () => {
    await type('interface Loopback5', 'ip address 5.5.5.5 255.255.255.255');
    expect(await type('ip address 10.0.12.2 255.255.255.252 secondary')).toBe('% 10.0.12.0 overlaps with GigabitEthernet0/0');
  });

  it('ignores an interface that is shut', async () => {
    await type('interface GigabitEthernet0/1', 'ip address 10.0.14.1 255.255.255.0');
    expect(await type('interface Loopback5', 'ip address 10.0.14.2 255.255.255.0')).toBe('');
  });

  it('ignores an interface of another VRF', async () => {
    await type('exit', 'ip vrf CLIENT', 'rd 1:1', 'exit', 'interface Loopback5', 'ip vrf forwarding CLIENT');
    expect(await type('ip address 10.0.12.1 255.255.255.0')).toBe('');
  });

  it('accepts the address once the other interface has left the network', async () => {
    await type('interface GigabitEthernet0/1', 'ip address 10.0.12.5 255.255.255.0', 'interface GigabitEthernet0/0', 'no ip address');
    expect(await type('interface GigabitEthernet0/1', 'no shutdown')).not.toContain('%');
    expect(await brief('GigabitEthernet0/1')).not.toContain('administratively');
  });
});

describe('an address that is not a host', () => {
  it.each([
    ['10.0.77.1 255.0.255.0', 'Bad mask 0xFF00FF00 for address 10.0.77.1'],
    ['10.0.77.0 255.255.255.0', 'Bad mask /24 for address 10.0.77.0'],
    ['10.0.77.255 255.255.255.0', 'Bad mask /24 for address 10.0.77.255'],
    ['224.0.0.1 255.255.255.0', 'Not a valid host address - 224.0.0.1'],
  ])('ip address %s', async (typed, answer) => {
    expect(await type('interface GigabitEthernet0/1', `ip address ${typed}`)).toBe(answer);
    expect(await brief('GigabitEthernet0/1')).toContain('unassigned');
  });

  it('witness: both ends of a /31 and a /32 are hosts', async () => {
    expect(await type('interface GigabitEthernet0/1', 'ip address 10.0.88.0 255.255.255.254')).toBe('');
    expect(await type('interface Loopback7', 'ip address 10.0.99.0 255.255.255.255')).toBe('');
  });
});
