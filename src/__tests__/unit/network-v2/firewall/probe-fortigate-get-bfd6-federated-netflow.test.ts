/**
 * Measured on the real FortiOS 7.6.2 box (corpus getbranch 45, 81, 140): `get router bfd6` lists its two empty
 * child tables, `get system federated-upgrade` lists `known-ha-members:` after `ignore-signing-errors`, and
 * `get system netflow` orders template-tx-timeout before template-tx-counter. Before the fix all 3 cases fall.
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

describe('get views of three small branches', () => {
  it('get router bfd6 lists neighbor and multihop-template', async () => {
    expect((await lab('get router bfd6'))[0]).toBe('neighbor:\nmultihop-template:');
  });
  it('get system federated-upgrade lists known-ha-members', async () => {
    const out = (await lab('get system federated-upgrade'))[0];
    expect(out.indexOf('ignore-signing-errors')).toBeLessThan(out.indexOf('known-ha-members:'));
    expect(out.indexOf('known-ha-members:')).toBeLessThan(out.indexOf('initial-version'));
  });
  it('get system netflow puts the timeout before the counter', async () => {
    const out = (await lab('get system netflow'))[0];
    expect(out.indexOf('template-tx-timeout')).toBeLessThan(out.indexOf('template-tx-counter'));
    expect(out.indexOf('template-tx-counter')).toBeLessThan(out.indexOf('exclusion-filters'));
  });
});
