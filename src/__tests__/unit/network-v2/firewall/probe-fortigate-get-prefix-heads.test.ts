/*
 * Probe: declaring the `get ipsec` branch of the real box (diag/diagnoseBranches.ts) made `ips` an
 * abbreviation of `ipsec` for the socle, so `get ips settings` answered `command parse error before
 * 'settings'` although `ips` is a branch of its own. A head that is a proper prefix of a declared get
 * word now gets its own socle entry, and the exact word wins as on the real 7.6.2 box.
 *
 * Discriminated by removing the shadowing loop in FortiSocle.vocabularySpecs: 2 of 4 cases fall
 * ('get ips settings', 'get ips custom'); the witnesses (`get ipsec` bare, `get webfilter profile`)
 * pass either way — the first because the branch word is declared on both sides, the second because
 * `webfilter` is a prefix of nothing.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';

async function ask(line: string): Promise<string> {
  const fortigate = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  return fortigate.executeCommand(line);
}

describe('get: a branch that is a prefix of another branch', () => {
  it('get ips settings reaches the ips table', async () => {
    expect(await ask('get ips settings')).not.toMatch(/command parse error/);
  });

  it('get ips custom reaches the ips table', async () => {
    expect(await ask('get ips custom')).not.toMatch(/command parse error/);
  });

  it('witness: get ipsec alone is incomplete, as on the box', async () => {
    expect(await ask('get ipsec')).toMatch(/no object in the end/);
  });

  it('witness: get webfilter profile answers', async () => {
    expect(await ask('get webfilter profile')).not.toMatch(/command parse error/);
  });
});
