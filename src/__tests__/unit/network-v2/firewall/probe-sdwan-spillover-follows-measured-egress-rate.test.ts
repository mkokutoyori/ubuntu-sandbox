/**
 * FortiOS SD-WAN `set load-balance-mode usage-based` with a member `set spillover-threshold <kbit/s>` (FortiOS CLI reference,
 * config system sdwan): the first member in priority order carries new sessions until its egress rate reaches its threshold,
 * then the next member takes them.
 *
 * Measured on the base: the settings were stored but never evaluated, so only the spill-over case falls (1 of 4). The other three pass
 * either way: the witness (lab steers), the acceptance case (the commands were stored, not rejected) and the under-threshold case
 * (the first member is chosen with or without the evaluation); the last one bounds the spill-over case.
 * The rate is the interface's transmitted bytes over a sliding 10 s window of the virtual path clock, with a one-second minimum
 * denominator so that a single frame is never a megabit rate.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import type { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PathClock } from '@/network/core/time/PathClock';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

function run(sh: FortiShell, ...lines: string[]): string {
  let last = '';
  for (const line of lines) last = sh.execute(line);
  return last;
}

function lab(mode: string, threshold: number) {
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const sh = fw.getShell() as FortiShell;
  const output = run(sh, 'config system interface',
    'edit "port1"', 'set mode static', 'set ip 10.1.1.1 255.255.255.0', 'next',
    'edit "port2"', 'set mode static', 'set ip 10.2.2.1 255.255.255.0', 'next',
    'edit "port3"', 'set mode static', 'set ip 10.3.3.1 255.255.255.0', 'next', 'end',
    'config system sdwan', 'set status enable', `set load-balance-mode ${mode}`,
    'config members',
    'edit 1', 'set interface "port2"', 'set gateway 10.2.2.254', `set spillover-threshold ${threshold}`, 'next',
    'edit 2', 'set interface "port3"', 'set gateway 10.3.3.254', 'next', 'end',
    'config service', 'edit 1', 'set name "LB"', 'set mode load-balance', 'set dst "all"', 'set priority-members 1 2', 'next', 'end', 'end');
  return { fw, output };
}

function egress(fw: FortiGate): string {
  return fw.simulate({ ingressPort: 'port1', protocol: 'tcp', sourceIP: '10.1.1.10', destinationIP: '8.8.8.8', sourcePort: 40000, destinationPort: 80 }).egressPort ?? 'none';
}

function load(fw: FortiGate, iface: string, bytes: number): void {
  const port = fw.getPort(iface) as unknown as { counters: { bytesOut: number } };
  port.counters.bytesOut += bytes;
  PathClock.wait(1000);
}

describe('SD-WAN spillover', () => {
  it('witness: the lab steers a new session out of the first member', () => {
    const { fw } = lab('source-ip-based', 0);
    expect(['port2', 'port3']).toContain(egress(fw));
  });

  it('accepts usage-based and the spillover threshold', () => {
    const { output } = lab('usage-based', 1000);
    expect(output).not.toMatch(/not|unimplemented|invalid|Unknown/i);
  });

  it('keeps the first member while its egress rate is under the threshold', () => {
    const { fw } = lab('usage-based', 8000);
    load(fw, 'port2', 1000);
    expect(egress(fw)).toBe('port2');
  });

  it('spills over to the next member once the first exceeds the threshold', () => {
    const { fw } = lab('usage-based', 8000);
    load(fw, 'port2', 5_000_000);
    expect(egress(fw)).toBe('port3');
  });
});
