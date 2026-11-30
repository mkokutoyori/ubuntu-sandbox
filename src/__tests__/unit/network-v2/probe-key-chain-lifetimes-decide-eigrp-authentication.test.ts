/**
 * Cisco IOS XE 17.15 (Catalyst 9600) command reference, accept-lifetime / send-lifetime: a key is sent / accepted only inside its lifetime (start
 * in UTC unless `local`, default forever from 1993-01-01), and "if the last key expires, authentication will continue" with the last key.
 * Which valid key is SENT among several is not in the pages: the lowest key id, as the three consumers already did. They also each carried their
 * own copy of that pick (EIGRP, RIP, IP SLA); it is now KeyChainRepository.sendKey / acceptKey, read by all three.
 *
 * Measured on the base: the lifetimes were stored and rendered and read by nothing: the key a router sent was always the lowest id, and every
 * known key id was accepted. 3 of 5 cases fall (a sender that rotated to key 2 against a peer that has no key 2, in EIGRP and in RIP; a receiver
 * whose key 1 has left its accept-lifetime). The witness (same chain on both) and the rotation with both keys known pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); Logger.reset(); });

const EXPIRED = '00:00:00 Jan 1 2020 duration 3600';

async function router(name: string, address: string, keys: string[]): Promise<CiscoRouter> {
  const device = new CiscoRouter(name, 0, 0);
  for (const line of [
    'enable', 'configure terminal', 'key chain K', ...keys, 'exit',
    'interface GigabitEthernet0/0', `ip address ${address} 255.255.255.0`, 'no shutdown',
    'ip authentication mode eigrp 100 md5', 'ip authentication key-chain eigrp 100 K', 'exit',
    'router eigrp 100', 'network 10.0.12.0', 'end',
  ]) await device.executeCommand(line);
  return device;
}

const key = (id: number, secret: string, ...extra: string[]) => [`key ${id}`, `key-string ${secret}`, ...extra, 'exit'];

async function adjacency(left: string[], right: string[]): Promise<boolean> {
  const r1 = await router('R1', '10.0.12.1', left);
  const r2 = await router('R2', '10.0.12.2', right);
  new Cable('c').connect(r1.getPort('GigabitEthernet0/0')!, r2.getPort('GigabitEthernet0/0')!);
  await r1.executeCommand('configure terminal');
  await r1.executeCommand('router eigrp 100');
  await r1.executeCommand('end');
  return (await r1.executeCommand('show ip eigrp neighbors')).includes('10.0.12.2');
}

describe('key chain lifetimes in EIGRP authentication', () => {
  it('witness: the same chain on both routers forms the adjacency', async () => {
    expect(await adjacency(key(1, 'old'), key(1, 'old'))).toBe(true);
  });

  it('rotation works when both routers know both keys (R2 sends key 2 once key 1 left its send-lifetime)', async () => {
    const both = [...key(1, 'old', `send-lifetime ${EXPIRED}`), ...key(2, 'new')];
    expect(await adjacency(both, both)).toBe(true);
  });

  it('a sender that rotated to key 2 is refused by a peer that never had key 2', async () => {
    expect(await adjacency(key(1, 'old'), [...key(1, 'old', `send-lifetime ${EXPIRED}`), ...key(2, 'new')])).toBe(false);
  });

  it('a receiver whose key 1 left its accept-lifetime refuses it while key 2 is valid', async () => {
    expect(await adjacency([...key(1, 'old', `accept-lifetime ${EXPIRED}`), ...key(2, 'new')], key(1, 'old'))).toBe(false);
  });

  it('RIP reads the same key chain: a sender that rotated to key 2 is not heard by a peer that never had it', async () => {
    const learned = async (right: string[]): Promise<boolean> => {
      const ripRouter = async (name: string, address: string, loopback: string, keys: string[]): Promise<CiscoRouter> => {
        const device = new CiscoRouter(name, 0, 0);
        for (const line of [
          'enable', 'configure terminal', 'key chain K', ...keys, 'exit',
          'interface Loopback0', `ip address ${loopback} 255.255.255.255`, 'exit',
          'interface GigabitEthernet0/0', `ip address ${address} 255.255.255.0`, 'no shutdown',
          'ip rip authentication mode md5', 'ip rip authentication key-chain K', 'exit',
          'router rip', 'version 2', 'network 10.0.12.0', `network ${loopback}`, 'no auto-summary', 'end',
        ]) await device.executeCommand(line);
        return device;
      };
      const r1 = await ripRouter('R1', '10.0.12.1', '1.1.1.1', key(1, 'old'));
      const r2 = await ripRouter('R2', '10.0.12.2', '2.2.2.2', right);
      new Cable('c').connect(r1.getPort('GigabitEthernet0/0')!, r2.getPort('GigabitEthernet0/0')!);
      await r1.processTimers(35);
      await r2.processTimers(35);
      return (await r1.executeCommand('show ip route')).includes('2.2.2.2');
    };
    expect(await learned(key(1, 'old'))).toBe(true);
    expect(await learned([...key(1, 'old', `send-lifetime ${EXPIRED}`), ...key(2, 'new')])).toBe(false);
  });
});
