/**
 * Measured on the real FortiOS 7.6.2 box (corpus vpnssl): `config vpn ssl settings` carries about fifty
 * attributes, the simulator had six. The box refuses an out-of-range login-attempt-limit with `Value out of
 * range.` (-713), DTLS with `DTLS is disabled in LENC mode`, an unknown certificate with `Invalid certificate
 * name`, an unknown interface with `entry not found in datasource`; source-address, source-address-negate and
 * default-portal exist only once a source-interface is set and `end` then demands a default-portal.
 * Before the vpnssl work 11 of the 12 cases fall (8 for the settings, 3 for the portal limit, its attribute set and the realm, user-bookmark and host-check-software tables); the port case is the witness (the six old attributes still work).
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

async function labIn(path: string, ...lines: string[]): Promise<string[]> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const out: string[] = [];
  for (const line of [path, ...lines]) out.push((await fw.executeCommand(line)).trim());
  return out.slice(1);
}

const lab = (...lines: string[]): Promise<string[]> => labIn('config vpn ssl settings', ...lines);

describe('vpn ssl settings', () => {
  it('WITNESS: port is accepted in range', async () => {
    expect(await lab('set port 10443')).toEqual(['']);
  });
  it('carries the attributes the box has', async () => {
    expect(await lab('set auth-timeout 0', 'set dns-server1 10.0.0.53', 'set ipv6-dns-server1 2001:db8::53', 'set tunnel-connect-without-reauth enable'))
      .toEqual(['', '', '', '']);
  });
  it('names the range of login-attempt-limit', async () => {
    const out = await lab('set login-attempt-limit 99');
    expect(out[0]).toContain('Value out of range.');
    expect(out[0]).toContain('Return code -713');
  });
  it('refuses DTLS in LENC mode', async () => {
    expect((await lab('set dtls-tunnel enable'))[0]).toContain('DTLS is disabled in LENC mode');
  });
  it('refuses a bad address with the generic wording', async () => {
    expect((await lab('set dns-server1 999.9.9.9'))[0]).toContain('invalid ip address');
    expect((await lab('set ipv6-dns-server1 bogus'))[0]).toContain('invalid ipv6 address');
  });
  it('names the missing certificate', async () => {
    expect((await lab('set servercert bogus'))[0]).toContain('Invalid certificate name bogus');
  });
  it('an unknown source interface is not found in the datasource', async () => {
    expect((await lab('set source-interface bogus'))[0]).toContain('entry not found in datasource');
  });
  it('source-address exists only with a source interface', async () => {
    const out = await lab('set source-address "all"', 'set source-interface "port1"', 'set source-address "all"');
    expect(out[0]).toContain("command parse error before 'source-address'");
    expect(out[2]).toBe('');
  });
  it('end demands a default portal once a source interface is set', async () => {
    const out = await lab('set source-interface "port1"', 'end');
    expect(out[1]).toContain('Please set default-portal.');
  });

  it('the portal table holds the shipped full-access entry and no more on this trial', async () => {
    const out = await labIn('config vpn ssl web portal', 'edit "p1"');
    expect(out[0]).toContain('reached the maximum number of entries');
  });
  it('full-access carries the attribute set of the box', async () => {
    const out = await labIn('config vpn ssl web portal', 'edit "full-access"', 'set theme neutrino', 'set theme bogus', 'set smb-min-version smbv1');
    expect(out[1]).toBe('');
    expect(out[2]).toContain("command parse error before 'bogus'");
    expect(out[3]).toBe('');
  });
  it('realm, user-bookmark and host-check-software exist', async () => {
    expect((await labIn('config vpn ssl web realm', 'edit "r1"', 'set max-concurrent-user 100000'))[1]).toContain('must be in the range of 0-65535');
    expect((await labIn('config vpn ssl web user-bookmark', 'edit "ub1"', 'show full'))[1]).toContain("set custom-lang ''");
    expect((await labIn('config vpn ssl web host-check-software', 'edit "hc1"', 'set type bogus'))[1]).toContain("command parse error before 'bogus'");
  });
});
