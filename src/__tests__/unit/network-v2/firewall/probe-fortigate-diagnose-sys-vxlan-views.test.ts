/**
 * FortiOS 7.6.7 CLI reference (diagnose sys vxlan device list / fdb list [<interface>] / fdb stat [<interface>]): the three views read the VXLAN
 * devices of `config system vxlan` and the shared VxlanAgent tables, so they cannot disagree with what the device forwards. The reference gives
 * the syntax and a one-line description only; the line layout (`mac= state= flags= remote_ip= port= vni= ifindex=`, the `name: vni= ...` device line
 * and the three statistics lines) is ours and unverified. `diagnose sys vxlan stats`, used by a battery case, is not in 7.6.7 and stays refused.
 *
 * Measured on the base: 4 of 5 cases fall (the commands were unknown); the witness (stats stays refused) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { run } from './_fortiCertificateLab';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

function lab() {
  const fw = new FortiGate('firewall-fortinet', 'A', 0, 0);
  const sh = new FortiShell(fw);
  run(sh, 'config system interface', 'edit "wan1"', 'set mode static', 'set ip 203.0.113.1 255.255.255.0', 'next', 'end',
    'config system vxlan', 'edit "vxlan100"', 'set interface "wan1"', 'set vni 1001', 'set remote-ip "203.0.113.2"', 'next', 'end');
  return sh;
}

describe('diagnose sys vxlan', () => {
  it('witness: the battery-only `stats` verb stays refused', () => {
    expect(lab().execute('diagnose sys vxlan stats')).toMatch(/Unknown action|Command fail/);
  });

  it('device list names the device with its VNI and port', () => {
    expect(lab().execute('diagnose sys vxlan device list')).toContain('vxlan100: vni=1001 dstport=4789');
  });

  it('fdb list shows the flood entry toward the configured remote', () => {
    expect(lab().execute('diagnose sys vxlan fdb list')).toContain('remote_ip=203.0.113.2 port=4789 vni=1001');
  });

  it('fdb list <interface> filters, and refuses an unknown interface', () => {
    const sh = lab();
    expect(sh.execute('diagnose sys vxlan fdb list vxlan100')).toContain('vni=1001');
    expect(sh.execute('diagnose sys vxlan fdb list nope')).toMatch(/entry not found|Command fail/i);
  });

  it('fdb stat counts the entries', () => {
    expect(lab().execute('diagnose sys vxlan fdb stat')).toContain('total=1');
  });
});
