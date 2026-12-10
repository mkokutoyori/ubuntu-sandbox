/**
 * Measured on the real FortiOS 7.6.2 box (corpus vpn2 and `set ?` / `show full` after enabling): vpn l2tp and vpn
 * pptp expose their gateway attributes (sip/eip, usrgrp checked in the datasource, ip-mode, enforce-ipsec,
 * lcp-echo-interval, compress) once status is on, and vpn certificate setting carries the matching and warning
 * attributes (cert-expire-warning 0-100, subject-match, check-ca-cert, ssl-min-proto-version limited to
 * default/SSLv3/TLSv1 on this image). Before the fix 6 of the 7 cases fall; the status switch is the witness.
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

describe('l2tp, pptp and certificate setting', () => {
  it('WITNESS: l2tp status enables', async () => {
    expect((await lab('config vpn l2tp', 'set status enable'))[1]).toBe('');
  });
  it('l2tp exposes its addresses and refuses a bad one', async () => {
    const out = await lab('config vpn l2tp', 'set sip 10.9.0.10', 'set status enable', 'set sip 10.9.0.10', 'set eip 999.9.9.9');
    expect(out[1]).toContain("command parse error before 'sip'");
    expect(out[3]).toBe('');
    expect(out[4]).toContain('invalid ip address');
  });
  it('l2tp usrgrp is checked in the datasource and lcp-echo-interval keeps 0-32767', async () => {
    const out = await lab('config vpn l2tp', 'set status enable', 'set usrgrp bogus', 'set lcp-echo-interval 99999');
    expect(out[2]).toContain('entry not found in datasource');
    expect(out[3]).toContain('must be in the range of 0-32767');
  });
  it('pptp takes an ip-mode', async () => {
    const out = await lab('config vpn pptp', 'set status enable', 'set ip-mode bogus', 'set ip-mode usrgrp');
    expect(out[2]).toContain("command parse error before 'bogus'");
    expect(out[3]).toBe('');
  });
  it('certificate setting keeps cert-expire-warning within 0-100', async () => {
    const out = await lab('config vpn certificate setting', 'set cert-expire-warning 999', 'set cert-expire-warning 14');
    expect(out[1]).toContain('must be in the range of 0-100');
    expect(out[2]).toBe('');
  });
  it('certificate setting takes the matching attributes', async () => {
    const out = await lab('config vpn certificate setting', 'set subject-match bogus', 'set subject-match value', 'set check-ca-cert disable');
    expect(out[1]).toContain("command parse error before 'bogus'");
    expect(out[2]).toBe('');
    expect(out[3]).toBe('');
  });
  it('ssl-min-proto-version offers default, SSLv3 and TLSv1 only', async () => {
    const out = await lab('config vpn certificate setting', 'set ssl-min-proto-version TLSv1-2', 'set ssl-min-proto-version TLSv1');
    expect(out[1]).toContain("command parse error before 'TLSv1-2'");
    expect(out[2]).toBe('');
  });
});
