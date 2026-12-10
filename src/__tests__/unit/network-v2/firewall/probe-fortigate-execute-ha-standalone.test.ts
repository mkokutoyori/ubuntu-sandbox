/**
 * Measured on the real FortiOS 7.6.2 box (corpus syntax2 72, then `execute ha *` one word at a time on the
 * standalone unit): without a cluster `execute ha` has no sub-command: `failover`, `manage`, `disconnect` and
 * `synchronize` are all `command parse error before '<word>'` (-61) and `execute ha` alone is `no object in the
 * end`. With a cluster configured the words exist. Before the fix 1 of the 5 cases falls (`execute ha failover`, measured with git stash); the others pass either
 * way (witness and structural: the standalone refusals of manage/disconnect already existed in executeHa).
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

describe('execute ha on a standalone unit', () => {
  it('WITNESS: execute ha alone is incomplete', async () => {
    expect(await run('execute ha')).toContain('no object in the end');
  });
  it.each(['failover', 'manage', 'disconnect'])('execute ha %s is a parse error', async (word) => {
    expect(await run(`execute ha ${word}`)).toContain(`command parse error before '${word}'`);
  });
  it('failover set exists once a cluster is configured', async () => {
    const out = await run('config system ha', 'set group-name "cluster-paris"', 'set group-id 10', 'set mode a-p', 'set password "SecretHA"', 'set hbdev "port7" 50', 'set priority 200', 'set monitor "port1" "port2"', 'end', 'execute ha failover');
    expect(out).not.toContain('command parse error');
  });
});
