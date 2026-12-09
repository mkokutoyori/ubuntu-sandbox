/**
 * Measured on the real FortiOS 7.6.2 box (corpus getbranch): nine `get` words answer nothing (they are not
 * configuration tables: central-mgmt, cmdb, fortianalyzer-connectivity, session6, override-usr, ips session,
 * view-map, rule-settings), and four internet-service reference lists are read-only `get` views
 * (ipbl-reason, ipbl-vendor, reputation, subapp). Before the fix 10 of the 11 cases fall; get system status
 * is the witness.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

async function run(line: string): Promise<string> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  return (await fw.executeCommand(line)).trim();
}

describe('silent get words and read-only lists', () => {
  it('WITNESS: get system status answers', async () => {
    expect(await run('get system status')).toContain('Version:');
  });
  it.each([
    'get system central-mgmt', 'get system cmdb', 'get system fortianalyzer-connectivity', 'get system session6',
    'get webfilter override-usr', 'get ips session', 'get ips view-map', 'get ips rule-settings', 'get application rule-settings',
  ])('%s prints nothing', async (command) => {
    expect(await run(command)).toBe('');
  });
  it('the reference lists print their rows', async () => {
    expect(await run('get firewall internet-service-ipbl-reason')).toContain('id: 1   name: Botnet_traffic');
    expect(await run('get firewall internet-service-ipbl-vendor')).toContain('id: 5   name: Antispam_imp_ch');
    expect(await run('get firewall internet-service-reputation')).toContain('== [ 5 ]');
    expect(await run('get firewall internet-service-subapp')).toContain('== [ 104 ]');
  });
});
