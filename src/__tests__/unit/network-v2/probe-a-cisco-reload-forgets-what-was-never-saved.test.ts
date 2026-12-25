/**
 * Measured on R-ORVALLE of the Cisco book: `ip scp server enable` typed
 * after `write memory` was still in the running-config after a `reload`,
 * and so were an access list, a user and a static OSPF process. Only
 * interface addressing and static routes were thrown away on a router.
 *
 * Discrimination: 1 case out of 4 falls when src/network comes back to
 * mandeng (router: globals never saved). The Catalyst case passes either
 * way, its boot starts from a blank configuration: it is the witness of
 * the expected behaviour. "Saved lines survive" and "nothing saved" are
 * non-regressions.
 */
import { describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';

const UNSAVED = [
  'ip scp server enable', 'username ghost secret Fantome-2027', 'access-list 77 permit host 10.7.7.7', 'ntp server 10.7.7.7',
];
type Machine = CiscoRouter | CiscoSwitch;

const type = async (device: Machine, lines: readonly string[]): Promise<string> => {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
};

const configure = (device: Machine, lines: readonly string[]): Promise<string> =>
  type(device, ['enable', 'configure terminal', ...lines, 'end']);

const rebooted = async (device: Machine): Promise<string> => {
  device.powerOff();
  device.powerOn();
  return type(device, ['enable', 'show running-config']);
};

describe('reload and the configuration nobody saved', () => {
  it('a router forgets the global lines typed after write memory', async () => {
    const router = new CiscoRouter('R1');
    await configure(router, ['hostname SAVED', 'interface GigabitEthernet0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown']);
    await type(router, ['write memory']);
    await configure(router, [...UNSAVED, 'router ospf 1', 'network 10.0.0.0 0.0.0.255 area 0']);
    const after = await rebooted(router);
    for (const line of ['ip scp server enable', 'username ghost', 'access-list 77', 'ntp server', 'router ospf']) expect(after).not.toContain(line);
    expect(after).toContain('ip address 10.0.0.1 255.255.255.0');
  });

  it('a router keeps every line that was saved', async () => {
    const router = new CiscoRouter('R1');
    await configure(router, ['hostname SAVED', ...UNSAVED, 'router ospf 1', 'network 10.0.0.0 0.0.0.255 area 0']);
    const before = await type(router, ['write memory', 'show running-config']);
    const after = await rebooted(router);
    const body = (text: string): string[] => text.split('\n').filter((line) => /^[ a-z]/.test(line));
    expect(body(after)).toEqual(body(before));
    expect(after).toContain('ip scp server enable');
  });

  it('a Catalyst forgets them as well', async () => {
    const catalyst = new CiscoSwitch('switch-cisco', 'S1');
    await configure(catalyst, ['hostname SAVED']);
    await type(catalyst, ['write memory']);
    await configure(catalyst, UNSAVED);
    const after = await rebooted(catalyst);
    expect(after).toContain('hostname SAVED');
    for (const line of ['ip scp server enable', 'username ghost', 'access-list 77', 'ntp server']) expect(after).not.toContain(line);
  });

  it('no access-list <n> with an entry removes the whole numbered list', async () => {
    const router = new CiscoRouter('R1');
    const out = await configure(router, ['access-list 77 permit host 10.7.7.7', 'access-list 77 permit host 10.7.7.8', 'no access-list 77 permit host 10.7.7.7']);
    expect(out).not.toContain('Invalid');
    expect(await type(router, ['show running-config'])).not.toContain('access-list 77');
  });

  it('a router that was never saved is not rewritten by an empty startup-config', async () => {
    const router = new CiscoRouter('R1');
    await configure(router, ['hostname NEVER']);
    expect(await rebooted(router)).toContain('hostname');
  });
});
