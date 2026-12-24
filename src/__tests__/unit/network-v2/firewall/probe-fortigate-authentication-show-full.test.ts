/**
 * Measured on the real FortiOS 7.6.2 box (corpus utm3 245, 268, 289, plus a follow-up capture): `show full` of the
 * authentication tables prints empty single values as `set X ''` and empty method lists as `unset X`, but prints
 * nothing for the empty reference lists (srcintf, srcaddr, dstaddr, srcaddr6, dstaddr6, user-cert-ca, dev-range); the
 * setting object has `captive-portal-ip6` next to `captive-portal-ip` when the portal type is ip. Before the fix 4 of the
 * 5 cases fall; the WITNESS (a set reference list is printed) passes either way.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

async function lab(...lines: string[]): Promise<string[]> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const out: string[] = [];
  for (const line of lines) out.push((await fw.executeCommand(line)).trim());
  return out;
}

describe('authentication show full', () => {
  it('scheme prints the empty method list as unset', async () => {
    const out = await lab('config authentication scheme', 'edit "sc1"', 'show full');
    expect(out[2]).toContain('unset method');
  });
  it('rule prints empty single values and omits empty reference lists', async () => {
    const out = await lab('config authentication rule', 'edit "ru1"', 'show full');
    expect(out[2]).toContain("set active-auth-method ''");
    expect(out[2]).not.toContain('srcintf');
    expect(out[2]).not.toContain('srcaddr');
  });
  it('setting omits dev-range and user-cert-ca while empty and prints the empty portals', async () => {
    const out = await lab('config authentication setting', 'show full');
    expect(out[1]).toContain("set captive-portal ''");
    expect(out[1]).not.toContain('dev-range');
    expect(out[1]).not.toContain('user-cert-ca');
  });
  it('setting with an ip portal prints captive-portal-ip6', async () => {
    const out = await lab('config authentication setting', 'set captive-portal-type ip', 'show full');
    expect(out[2]).toContain('set captive-portal-ip6 ::');
  });
  it('WITNESS: a configured dev-range is printed', async () => {
    const out = await lab('config authentication setting', 'set dev-range all', 'show full');
    expect(out[2]).toContain('set dev-range "all"');
  });
});
