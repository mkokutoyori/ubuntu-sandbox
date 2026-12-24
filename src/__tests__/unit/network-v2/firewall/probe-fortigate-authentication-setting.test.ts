/**
 * Measured on the real FortiOS 7.6.2 box (corpus utm3): authentication setting refuses any write of
 * update-time (`The attribute is not user-changeable.`, -651), checks captive-portal against the address
 * datasource and offers it only for the fqdn type while captive-portal-ip belongs to the ip type. Before the
 * fix 3 of the 4 cases fall; the cookie-max-age range is the witness.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

async function lab(...lines: string[]): Promise<string[]> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const out: string[] = [];
  for (const line of ['config authentication setting', ...lines]) out.push((await fw.executeCommand(line)).trim());
  return out.slice(1);
}

describe('authentication setting', () => {
  it('WITNESS: cookie-max-age keeps its range', async () => {
    expect((await lab('set cookie-max-age 0'))[0]).toContain('must be in the range of 30-10080');
  });
  it('update-time is not user-changeable', async () => {
    const out = await lab('set update-time bogus');
    expect(out[0]).toContain('The attribute is not user-changeable.');
    expect(out[0]).toContain('Return code -651');
  });
  it('captive-portal is checked in the datasource for the fqdn type', async () => {
    const out = await lab('set captive-portal-type fqdn', 'set captive-portal bogus');
    expect(out[1]).toContain('entry not found in datasource');
  });
  it('captive-portal-ip only exists for the ip type', async () => {
    const out = await lab('set captive-portal-ip 10.0.0.1', 'set captive-portal-type ip', 'set captive-portal-ip 10.0.0.1');
    expect(out[0]).toContain("command parse error before 'captive-portal-ip'");
    expect(out[2]).toBe('');
  });
});
