/*
 * Probe: `config firewall ipmacbinding setting|table` (captured on a real FortiOS 7.6.2 build3462: bindthroughfw and bindtofw default to
 * disable, `undefinedhost` appears only once one of them is enabled, a pair has ip, mac, name and status, listed by `seq-num`). The binding
 * is evaluated on real frames: with bindthroughfw on, a packet the firewall would forward is dropped when its source IP has an enabled pair
 * whose MAC differs from the frame source, or when it has no pair and undefinedhost is block; with bindtofw on, the same check applies to
 * packets addressed to the firewall itself. Before the change 4 of the 8 cases fell (git stash); the other four pass either way and are
 * named: traffic passing while the binding is off (witness of the lab), a matching pair (witness), an unknown host under allow and a disabled
 * pair (nothing was enforced before, so letting traffic through was already the answer).
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { pingOnSimulatedClock } from '../../../support/fastPing';

function run(sh: FortiShell, ...lines: string[]): string {
  let last = '';
  for (const line of lines) last = sh.execute(line);
  return last;
}

async function lab() {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const sh = new FortiShell(fw);
  const pc = new LinuxPC('linux-pc', 'PC', -100, 0);
  const server = new LinuxServer('linux-server', 'SRV', 100, 0);
  new Cable('a').connect(pc.getPort('eth0')!, fw.getPort('port1')!);
  new Cable('b').connect(fw.getPort('port2')!, server.getPort('eth0')!);
  run(sh, 'config system interface',
    'edit "port1"', 'set mode static', 'set ip 192.168.1.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit "port2"', 'set mode static', 'set ip 203.0.113.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config firewall policy', 'edit 1', 'set srcintf "port1"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set action accept', 'set schedule "always"', 'set service "ALL"', 'next', 'end');
  for (const line of ['sudo ip link set eth0 up', 'sudo ip addr add 192.168.1.10/24 dev eth0', 'sudo ip route add default via 192.168.1.1']) {
    await pc.executeCommand(line);
  }
  for (const line of ['sudo ip link set eth0 up', 'sudo ip addr add 203.0.113.10/24 dev eth0', 'sudo ip route add default via 203.0.113.1']) {
    await server.executeCommand(line);
  }
  const mac = pc.getPort('eth0')!.getMAC().toString();
  return { sh, pc, mac };
}

const reaches = (output: string): boolean => /, 0% packet loss/.test(output);

describe('firewall ipmacbinding', () => {
  it('witness: traffic passes while the binding is off', async () => {
    const { pc } = await lab();
    expect(reaches(await pingOnSimulatedClock(pc, 'ping -c 2 203.0.113.10'))).toBe(true);
  });

  it('through the firewall: a pair with another MAC blocks the packet', async () => {
    const { sh, pc } = await lab();
    run(sh, 'config firewall ipmacbinding setting', 'set bindthroughfw enable', 'set undefinedhost allow', 'end',
      'config firewall ipmacbinding table', 'edit 1', 'set ip 192.168.1.10', 'set mac 02:00:00:00:00:99', 'set status enable', 'next', 'end');
    expect(reaches(await pingOnSimulatedClock(pc, 'ping -c 2 203.0.113.10'))).toBe(false);
  });

  it('witness: a pair with the right MAC lets it through', async () => {
    const { sh, pc, mac } = await lab();
    run(sh, 'config firewall ipmacbinding setting', 'set bindthroughfw enable', 'set undefinedhost allow', 'end',
      'config firewall ipmacbinding table', 'edit 1', 'set ip 192.168.1.10', `set mac ${mac}`, 'set status enable', 'next', 'end');
    expect(reaches(await pingOnSimulatedClock(pc, 'ping -c 2 203.0.113.10'))).toBe(true);
  });

  it('through the firewall: an unknown host is blocked when undefinedhost is block', async () => {
    const { sh, pc } = await lab();
    run(sh, 'config firewall ipmacbinding setting', 'set bindthroughfw enable', 'set undefinedhost block', 'end');
    expect(reaches(await pingOnSimulatedClock(pc, 'ping -c 2 203.0.113.10'))).toBe(false);
  });

  it('through the firewall: an unknown host passes when undefinedhost is allow', async () => {
    const { sh, pc } = await lab();
    run(sh, 'config firewall ipmacbinding setting', 'set bindthroughfw enable', 'set undefinedhost allow', 'end');
    expect(reaches(await pingOnSimulatedClock(pc, 'ping -c 2 203.0.113.10'))).toBe(true);
  });

  it('a disabled pair is ignored', async () => {
    const { sh, pc } = await lab();
    run(sh, 'config firewall ipmacbinding setting', 'set bindthroughfw enable', 'set undefinedhost allow', 'end',
      'config firewall ipmacbinding table', 'edit 1', 'set ip 192.168.1.10', 'set mac 02:00:00:00:00:99', 'next', 'end');
    expect(reaches(await pingOnSimulatedClock(pc, 'ping -c 2 203.0.113.10'))).toBe(true);
  });

  it('to the firewall: bindtofw blocks a ping to the firewall itself', async () => {
    const { sh, pc } = await lab();
    run(sh, 'config firewall ipmacbinding setting', 'set bindtofw enable', 'set undefinedhost block', 'end');
    expect(reaches(await pingOnSimulatedClock(pc, 'ping -c 2 192.168.1.1'))).toBe(false);
  });

  it('undefinedhost exists only while a binding is on, and a pair needs its ip', () => {
    const sh = new FortiShell(new FortiGate('firewall-fortinet', 'FGT', 0, 0));
    run(sh, 'config firewall ipmacbinding setting');
    expect(run(sh, 'set undefinedhost allow')).toContain("command parse error before 'undefinedhost'");
    run(sh, 'set bindtofw enable');
    expect(run(sh, 'set undefinedhost allow')).toBe('');
    run(sh, 'end', 'config firewall ipmacbinding table', 'edit 1');
    expect(run(sh, 'next')).toContain("Attribute 'ip' MUST be set.");
  });
});
