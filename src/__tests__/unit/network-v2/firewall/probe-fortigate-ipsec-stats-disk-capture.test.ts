/**
 * Measured on the real FortiOS 7.6.2 box (corpus families 29 and 177): `get vpn ipsec stats tunnel` indents its
 * counters under `tunnels` (and `static/ddns`, `dynamic`, `manual` one level deeper), and the disk log
 * max-policy-packet-capture-size defaults to 100 MB. Before the fix 2 of the 3 cases fall; the unindented
 * `selectors` header is the witness.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

async function run(...lines: string[]): Promise<string> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  let out = '';
  for (const line of lines) out = (await fw.executeCommand(line)).trim();
  return out;
}

describe('ipsec stats indentation and disk capture default', () => {
  it('WITNESS: the selectors header is not indented', async () => {
    expect((await run('get vpn ipsec stats tunnel')).split('\n')).toContain('selectors');
  });
  it('counters are indented under their block', async () => {
    expect(await run('get vpn ipsec stats tunnel')).toBe(
      'tunnels\n  total: 0\n    static/ddns: 0\n    dynamic: 0\n    manual: 0\n  errors: 0\nselectors\n  total: 0\n  up: 0');
  });
  it('the disk log capture size defaults to 100', async () => {
    expect(await run('get log disk setting')).toContain('max-policy-packet-capture-size: 100');
  });
});
