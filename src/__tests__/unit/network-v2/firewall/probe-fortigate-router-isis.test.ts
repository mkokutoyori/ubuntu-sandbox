/**
 * Measured on a fresh FortiOS 7.6.2 box (corpus misc 232-245): `config router isis` exists with is-type, auth-mode-l1,
 * metric-style (each a closed list), redistribute-l1, default-originate, adv-passive-only, overload-bit, and prints the
 * two redistribute tables (connected, rip, ospf, bgp, static) as `protocol: x` rows. The simulator accepts, validates
 * and renders them; no IS-IS process is started (recorded in TODO.md). Before the fix 6 of the 7 cases fall; the WITNESS
 * (OSPFv2 exists) passes either way.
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

const ISIS = ['config router isis'];

describe('router isis', () => {
  it('WITNESS: the OSPFv2 branch exists', async () => {
    expect((await lab('config router ospf', 'set router-id 1.1.1.1'))[1]).toBe('');
  });
  it('is-type takes a level and refuses a word', async () => {
    const out = await lab(...ISIS, 'set is-type level-1', 'set is-type bogus');
    expect(out[1]).toBe('');
    expect(out[2]).toContain("command parse error before 'bogus'");
  });
  it('auth-mode-l1 and metric-style are closed lists', async () => {
    const out = await lab(...ISIS, 'set auth-mode-l1 md5', 'set auth-mode-l1 bogus', 'set metric-style wide', 'set metric-style bogus');
    expect(out[1]).toBe('');
    expect(out[2]).toContain("before 'bogus'");
    expect(out[3]).toBe('');
    expect(out[4]).toContain("before 'bogus'");
  });
  it('the switches are accepted', async () => {
    const out = await lab(...ISIS, 'set redistribute-l1 enable', 'set default-originate enable', 'set adv-passive-only enable', 'set overload-bit enable');
    expect(out.slice(1)).toEqual(['', '', '', '']);
  });
  it('get lists the redistribute rows as protocol lines', async () => {
    const out = (await lab(...ISIS, 'get'))[1];
    expect(out).toContain('protocol:     connected');
    expect(out).toContain('isis-net:');
  });
  it('the defaults are those of the box', async () => {
    const out = (await lab(...ISIS, 'get'))[1];
    expect(out).toContain('is-type             : level-1-2');
    expect(out).toContain('lsp-refresh-interval: 900');
  });
  it('lsp-gen-interval is range checked', async () => {
    expect((await lab(...ISIS, 'set lsp-gen-interval-l1 9999'))[1]).toContain('Return code -61');
  });
});
