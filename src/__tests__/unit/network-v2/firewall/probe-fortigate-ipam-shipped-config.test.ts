/**
 * Measured on the real FortiOS 7.6.2 box (corpus getbranch 68 and `show full-configuration system ipam`): the
 * unit ships two IPAM pools (default-pool 172.31.0.0/16, lan-pool 192.168.0.0/16) and the rule role-lan, and a
 * pool subnet is an address followed by a netmask. Before the fix 3 of the 4 cases fall; the status default
 * is the witness.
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

describe('shipped IPAM configuration', () => {
  it('WITNESS: IPAM is disabled by default', async () => {
    expect(await run('get system ipam')).toContain('status              : disable');
  });
  it('get lists the shipped pools and rule', async () => {
    const out = await run('get system ipam');
    expect(out).toContain('== [ default-pool ]');
    expect(out).toContain('== [ lan-pool ]');
    expect(out).toContain('== [ role-lan ]');
  });
  it('show full prints the pool subnets as address and mask', async () => {
    const out = await run('show full-configuration system ipam');
    expect(out).toContain('set subnet 172.31.0.0 255.255.0.0');
    expect(out).toContain('set subnet 192.168.0.0 255.255.0.0');
  });
  it('the shipped rule is the lan role on the lan pool', async () => {
    const out = await run('show full-configuration system ipam');
    expect(out).toContain('set role lan');
    expect(out).toContain('set pool "lan-pool"');
  });
});
