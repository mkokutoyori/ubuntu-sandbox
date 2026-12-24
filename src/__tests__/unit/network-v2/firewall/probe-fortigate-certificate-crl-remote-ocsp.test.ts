/**
 * Measured on the real FortiOS 7.6.2 box (corpus vpn2 and `set ?` / `show full` per table): `vpn certificate
 * crl` (range, source, update-vdom, ldap-server, http-url/scep-url wording, scep-cert, update-interval,
 * source-ip) and `vpn certificate remote` (remote mandatory at next) exist, and an OCSP server shows its empty
 * certificates and refuses a malformed source-ip. Before the fix 6 of the 7 cases fall; the ocsp-server
 * unavail-action default is the witness.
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

describe('certificate crl, remote and ocsp-server', () => {
  it('WITNESS: an ocsp server defaults to revoke when unavailable', async () => {
    expect((await lab('config vpn certificate ocsp-server', 'edit "o1"', 'show full'))[2]).toContain('set unavail-action revoke');
  });
  it('crl exists and prints its empty crl as unset', async () => {
    const out = await lab('config vpn certificate crl', 'edit "c1"', 'show full');
    expect(out[2]).toContain('unset crl');
    expect(out[2]).toContain('set scep-cert "Fortinet_CA_SSL"');
  });
  it('crl names the URL rule and the missing certificate', async () => {
    const out = await lab('config vpn certificate crl', 'edit "c1"', 'set http-url 12', 'set scep-cert bogus');
    expect(out[2]).toContain('Invalid URL. Should start with http:// or https://');
    expect(out[3]).toContain('Invalid certificate name bogus');
  });
  it('crl keeps range and source choices', async () => {
    const out = await lab('config vpn certificate crl', 'edit "c1"', 'set range bogus', 'set source bundle');
    expect(out[2]).toContain("command parse error before 'bogus'");
    expect(out[3]).toBe('');
  });
  it('remote needs a certificate at next', async () => {
    const out = await lab('config vpn certificate remote', 'edit "r1"', 'next');
    expect(out[2]).toContain('Certificate cannot be empty.');
  });
  it('an ocsp server prints its empty certificates', async () => {
    const out = (await lab('config vpn certificate ocsp-server', 'edit "o1"', 'show full'))[2];
    expect(out).toContain("set cert ''");
    expect(out).toContain("set source-ip ''");
  });
  it('an ocsp server refuses a malformed source-ip', async () => {
    const out = await lab('config vpn certificate ocsp-server', 'edit "o1"', 'set source-ip 999.9.9.9');
    expect(out[2]).toContain('Source IP address is invalid.');
  });
});
