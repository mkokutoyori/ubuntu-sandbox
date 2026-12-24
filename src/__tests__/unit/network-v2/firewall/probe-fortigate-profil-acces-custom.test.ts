/*
 * Probe: `set fwgrp|loggrp|utmgrp|sysgrp|netgrp custom` and the `config <group>-permission` objects of an access profile (captured on a
 * real FortiOS 7.6.2 build3462: `custom` is refused on vpngrp/authgrp/wanoptgrp/wifi/secfabgrp/ftviewgrp, the object exists only while
 * its group is custom, and its attributes none/read/read-write are policy, address, service, schedule, others / config, data-access,
 * report-access, threat-weight / the fifteen security profile areas / admin, upd, cfg, mnt / cfg, packet-capture, route-cfg).
 * Before the change 4 of the 7 cases fell (git stash); 'a read area is readable and not writable' and 'no area granted grants nothing'
 * pass either way (everything was refused before, structural), and the witness (a `read` profile stays read-only) proves the lab sees
 * the profile at all.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';

function run(sh: FortiShell, ...lines: string[]): string {
  let last = '';
  for (const line of lines) last = sh.execute(line);
  return last;
}

function lab(...profileLines: string[]): FortiShell {
  const sh = new FortiShell(new FortiGate('firewall-fortinet', 'FGT', 0, 0));
  run(sh, 'config system accprofile', 'edit "P"', ...profileLines, 'next', 'end');
  run(sh, 'config system admin', 'edit "ops"', 'set accprofile "P"', 'next', 'end');
  sh.setAdminIdentity('ops');
  return sh;
}

describe('custom access profile', () => {
  it('only some groups accept custom', () => {
    const sh = lab();
    sh.setAdminIdentity(null);
    run(sh, 'config system accprofile', 'edit "Q"');
    expect(run(sh, 'set fwgrp custom')).toBe('');
    expect(run(sh, 'set vpngrp custom')).toContain("command parse error before 'custom'");
    expect(run(sh, 'set wifi read')).toBe('');
  });

  it('the permission object exists only while its group is custom', () => {
    const sh = lab('set fwgrp read');
    sh.setAdminIdentity(null);
    run(sh, 'config system accprofile', 'edit "P"');
    expect(run(sh, 'config fwgrp-permission')).toContain("command parse error before 'fwgrp-permission'");
    run(sh, 'set fwgrp custom');
    expect(run(sh, 'config fwgrp-permission')).toBe('');
    expect(run(sh, 'set policy bogus')).toContain("command parse error before 'bogus'");
  });

  it('a custom group grants only the areas that were granted', () => {
    const sh = lab('set fwgrp custom', 'config fwgrp-permission', 'set address read-write', 'end');
    expect(run(sh, 'config firewall address')).not.toContain('Command fail');
    run(sh, 'end');
    expect(run(sh, 'config firewall policy')).toContain('Command fail');
  });

  it('a read area is readable and not writable', () => {
    const sh = lab('set fwgrp custom', 'config fwgrp-permission', 'set address read', 'end');
    sh.setAdminIdentity(null);
    run(sh, 'config firewall address', 'edit "A"', 'set subnet 10.0.0.0 255.0.0.0', 'next', 'end');
    sh.setAdminIdentity('ops');
    expect(run(sh, 'show firewall address')).toContain('"A"');
    expect(run(sh, 'config firewall address', 'edit "B"')).not.toBe('');
  });

  it('a security profile area is granted on its own', () => {
    const sh = lab('set utmgrp custom', 'config utmgrp-permission', 'set webfilter read-write', 'end');
    expect(run(sh, 'config webfilter profile')).not.toContain('Command fail');
    run(sh, 'end');
    expect(run(sh, 'config antivirus profile')).toContain('Command fail');
  });

  it('a custom group with no area granted grants nothing', () => {
    const sh = lab('set netgrp custom');
    expect(run(sh, 'config router static')).toContain('Command fail');
  });

  it('witness: a read profile still reads and cannot write', () => {
    const sh = lab('set fwgrp read');
    expect(run(sh, 'show firewall address')).not.toContain('Command fail');
    expect(run(sh, 'config firewall address', 'edit "X"')).not.toBe('');
  });
});
