/*
 * Probe: three answers of `config system` measured on a real FortiOS 7.6.2 build3462 (sysobj capture, entries 20, 81, 110-157).
 * An interface a link monitor probes from (`set srcintf "port1"`) still joins a zone: the box commits the zone and deletes it
 * afterwards, where the simulator refused the zone because any reference kept the interface out of it. A DHCP server without an
 * interface is not committed ("Attribute 'interface' MUST be set."). `show` of an access profile omits a right explicitly set to
 * its default (`set authgrp none`).
 * Hints are off, as in the differential harness.
 * Before the change 3 of 5 cases fell (git stash). The two witnesses pass either way: an interface named by a firewall policy is
 * still refused in a zone (the reference that does keep it out), and a DHCP server with an interface commits.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

beforeEach(() => { setHintsEnabled(false); });
afterEach(() => { setHintsEnabled(true); });

function run(lines: string[]): string[] {
  const sh = new FortiShell(new FortiGate('firewall-fortinet', 'FGT', 0, 0));
  return lines.map(line => sh.execute(line));
}

describe('config system zone', () => {
  it('takes an interface a link monitor probes from', () => {
    const answers = run([
      'config system link-monitor', 'edit "lm1"', 'set srcintf "port1"', 'set server "8.8.8.8"', 'next', 'end',
      'config system zone', 'edit "Z1"', 'set interface "port1"', 'next', 'delete "Z1"', 'end',
    ]);
    expect(answers[9]).toBe('');
    expect(answers[10]).toBe('');
  });

  it('witness: an interface named by a firewall policy stays out of a zone', () => {
    const answers = run([
      'config firewall policy', 'edit 1', 'set srcintf "port1"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "all"',
      'set action accept', 'set schedule "always"', 'set service "ALL"', 'next', 'end',
      'config system zone', 'edit "Z1"', 'set interface "port1"', 'next',
    ]);
    expect(answers[14]).toContain('entry not found in datasource');
  });
});

describe('config system dhcp server', () => {
  it('does not commit a server without an interface', () => {
    const answers = run(['config system dhcp server', 'edit 0', 'set netmask 255.255.255.0', 'next', 'show']);
    expect(answers[3]).toBe("Attribute 'interface' MUST be set.\nCommand fail. Return code 1");
    expect(answers[4]).toBe('config system dhcp server\nend');
  });

  it('witness: a server with an interface commits', () => {
    const answers = run([
      'config system interface', 'edit "port2"', 'set ip 192.168.9.1 255.255.255.0', 'next', 'end',
      'config system dhcp server', 'edit 0', 'set interface "port2"', 'set netmask 255.255.255.0', 'set default-gateway 192.168.9.1',
      'config ip-range', 'edit 1', 'set start-ip 192.168.9.10', 'set end-ip 192.168.9.50', 'next', 'end', 'next',
    ]);
    expect(answers[16]).toBe('');
  });
});

describe('config system accprofile', () => {
  it('show omits a right explicitly set to its default', () => {
    const answers = run([
      'config system accprofile', 'edit "AP1"', 'set comments "c"', 'set ftviewgrp read-write', 'set authgrp none', 'set netgrp read',
      'set utmgrp none', 'show',
    ]);
    expect(answers[7]).toBe(
      'config system accprofile\n    edit "AP1"\n        set comments "c"\n        set ftviewgrp read-write\n        set netgrp read\n    next\nend');
  });
});
