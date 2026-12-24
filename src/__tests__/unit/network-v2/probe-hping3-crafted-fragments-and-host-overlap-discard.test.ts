/**
 * Probe — hping3 `-x/--morefrag`, `-y/--dontfrag`, `-g/--fragoff` (hping3
 * usage text, IP section) in raw IP and ICMP modes put the requested fragment
 * fields on the wire, and an IPv4 host discards a datagram whose fragments
 * overlap (Linux >= 4.19 ip_frag_queue kills the queue and counts
 * ReasmFails in /proc/net/snmp). Discriminated with
 * `git stash push -q -- src/network`: 5 of 5 cases fall on the base (options
 * unknown). The witness (two consecutive, non-overlapping fragments
 * reassemble, ReasmOKs rises) falls on the base only because the options do
 * not exist; after the change it proves the lab delivers fragments before any
 * overlap is blamed.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

function lab() {
  const attacker = new LinuxPC('linux-pc', 'ATTACKER');
  const target = new LinuxPC('linux-pc', 'TARGET');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  new Cable('c1').connect(attacker.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(target.getPorts()[0], sw.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  attacker.getPorts()[0].configureIP(new IPAddress('10.60.0.10'), mask);
  target.getPorts()[0].configureIP(new IPAddress('10.60.0.20'), mask);
  const ipCounter = async (name: 'ReasmOKs' | 'ReasmFails'): Promise<number> => {
    const lines = (await target.executeCommand('cat /proc/net/snmp')).split('\n').filter((line) => line.startsWith('Ip:'));
    const names = lines[0].split(/\s+/);
    return Number(lines[1].split(/\s+/)[names.indexOf(name)]);
  };
  const send = (args: string) => attacker.executeCommand(`sudo hping3 -c 1 ${args} 10.60.0.20`);
  return { send, ipCounter };
}

describe('hping3 crafted fragments', () => {
  it('witness: consecutive fragments reassemble on the target', async () => {
    const { send, ipCounter } = lab();
    await send('-0 -H 17 -x -g 0 -d 16 --id 500');
    await send('-0 -H 17 -g 2 -d 16 --id 500');
    expect(await ipCounter('ReasmOKs')).toBe(1);
  });

  it('overlapping fragments make the host discard the datagram', async () => {
    const { send, ipCounter } = lab();
    await send('-0 -H 17 -x -g 0 -d 24 --id 501');
    await send('-0 -H 17 -g 2 -d 16 --id 501');
    expect(await ipCounter('ReasmFails')).toBe(1);
    expect(await ipCounter('ReasmOKs')).toBe(0);
  });

  it('ICMP mode carries the same fragment fields', async () => {
    const { send, ipCounter } = lab();
    await send('-1 -x -g 0 -d 24 --id 502');
    await send('-1 -g 2 -d 16 --id 502');
    expect(await ipCounter('ReasmFails')).toBe(1);
  });

  it('a fragment alone is never answered', async () => {
    const { send } = lab();
    expect(await send('-1 -x -g 0 -d 24 --id 503')).toMatch(/100% packet loss/);
  });

  it('refuses the fragment options outside raw IP and ICMP modes', async () => {
    const { send } = lab();
    expect(await send('-2 -x -p 53')).toMatch(/implemented in raw IP and ICMP modes only/);
  });
});
