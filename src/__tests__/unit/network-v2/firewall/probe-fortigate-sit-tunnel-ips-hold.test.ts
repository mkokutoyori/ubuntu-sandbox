/**
 * Measured on the real FortiOS 7.6.2 box (corpus sysmisc2): sit-tunnel refuses a bad source or destination with
 * `invalid gateway address!` and a bad ip6 with `invalid ipv6 prefix`; `system ips` signature-hold-time
 * takes <#d##h> (0-7 days, 0-23 hours, at most 7d0h) and refuses anything else on one line with its code, and
 * override-signature-hold-by-id exists only while a non-zero hold time is set. Before the fix 4 of the 5 cases
 * fall; the valid source is the witness.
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

describe('sit-tunnel and ips hold time', () => {
  const tunnel = ['config system sit-tunnel', 'edit "s1"'];
  it('WITNESS: a valid source is accepted', async () => {
    expect((await lab(...tunnel, 'set source 10.0.0.1'))[2]).toBe('');
  });
  it('a bad source and destination name invalid gateway address', async () => {
    const out = await lab(...tunnel, 'set source 999.9.9.9', 'set destination bogus');
    expect(out[2]).toContain('invalid gateway address!');
    expect(out[3]).toContain('invalid gateway address!');
  });
  it('a bad ip6 names invalid ipv6 prefix', async () => {
    expect((await lab(...tunnel, 'set ip6 bogus'))[2]).toContain('invalid ipv6 prefix');
  });
  it('signature-hold-time takes days and hours', async () => {
    const out = await lab('config system ips', 'set signature-hold-time 1d12h', 'set signature-hold-time 7d1h', 'set signature-hold-time 24');
    expect(out[1]).toBe('');
    expect(out[2]).toContain('Format <#d##h>');
    expect(out[2]).toContain('default hold time: 0d0h).Command fail. Return code -651');
    expect(out[3]).toContain('Format <#d##h>');
  });
  it('override-signature-hold-by-id needs a non-zero hold time', async () => {
    const out = await lab('config system ips', 'set override-signature-hold-by-id enable', 'set signature-hold-time 1d0h', 'set override-signature-hold-by-id enable');
    expect(out[1]).toContain("command parse error before 'override-signature-hold-by-id'");
    expect(out[3]).toBe('');
  });
});
