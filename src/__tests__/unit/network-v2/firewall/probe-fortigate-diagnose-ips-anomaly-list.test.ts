/*
 * Probe: `diagnose ips anomaly list` fell into "command parse error". The layout was captured from a FortiOS 7.6.2 image run under QEMU:
 * `list nids meter:` then `total # of nids meters: N.` (N = 0 with a DoS policy configured and no traffic, which is the only state the
 * capture could reach). The simulator prints the same two lines with N counted from the live DoS-sensor meters; the per-meter rows of
 * the N > 0 case were not captured (no traffic path into the image) and are not printed, recorded in TODO.md.
 *
 * Measured before the change: 1 of 2 cases falls (the command); the refusal of an unknown sibling passes either way, since a command
 * that does not exist never prints the meter header.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

describe('diagnose ips anomaly list', () => {
  it('prints the captured layout with no meter', async () => {
    const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    expect((await fgt.executeCommand('diagnose ips anomaly list')).trim()).toBe('list nids meter:\ntotal # of nids meters: 0.');
  });

  it('refuses an unknown ips sub-command rather than answering as if it existed', async () => {
    const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    expect(await fgt.executeCommand('diagnose ips anomaly nothing')).not.toContain('nids meter');
  });
});
