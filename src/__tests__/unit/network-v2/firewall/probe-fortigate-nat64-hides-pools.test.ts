/**
 * Measured on the real FortiOS 7.6.2 box (corpus nat6): once nat64 is on, a central SNAT map no longer
 * takes nat-ippool6, and a policy takes neither poolname, poolname6 nor nat46; nat46 is also a parse error
 * on an IPv6 policy. Before the fix 2 of the 5 cases fall (measured with git stash); the central map without nat64 is the
 * witness and the cases that pass either way are structural (the unfixed lab already refuses them for another reason).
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

const central = ['config firewall central-snat-map', 'edit 0', 'set type ipv6'];
const policy = ['config firewall policy', 'edit 0', 'set srcaddr6 all', 'set dstaddr6 all'];

describe('nat64 hides the pool attributes', () => {
  it('WITNESS: a central map without nat64 takes an IPv6 pool name', async () => {
    const out = await lab('config firewall ippool6', 'edit p6a', 'set startip 2001:db8::1', 'set endip 2001:db8::9', 'next', 'end', ...central, 'set nat-ippool6 p6a');
    expect(out[out.length - 1]).toBe('');
  });
  it('nat-ippool6 is a parse error once nat64 is on', async () => {
    const out = await lab(...central, 'set nat64 enable', 'set nat-ippool6 p6a');
    expect(out[out.length - 1]).toContain("command parse error before 'nat-ippool6'");
  });
  it('poolname6 is a parse error once nat64 is on', async () => {
    const out = await lab(...policy, 'set nat64 enable', 'set ippool enable', 'set poolname6 p6a');
    expect(out[out.length - 1]).toContain("command parse error before 'poolname6'");
  });
  it('poolname is a parse error once nat64 is on', async () => {
    const out = await lab(...policy, 'set nat64 enable', 'set ippool enable', 'set poolname p6a');
    expect(out[out.length - 1]).toContain("command parse error before 'poolname'");
  });
  it('nat46 is a parse error on an IPv6 policy', async () => {
    const out = await lab(...policy, 'set nat46 enable');
    expect(out[out.length - 1]).toContain("command parse error before 'nat46'");
  });
});
