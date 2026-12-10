/**
 * Measured on the real FortiOS 7.6.2 box (corpus sysmisc): the factory configuration holds ntpsync, server-mode
 * and the fortilink interface as EXPLICIT settings (the fortilink interface is not seeded: the simulator has no such
 * interface, an export would not replay), while `unset` falls back to the schema default (disable,
 * disable), which hides authentication and the keys. Before the fix 2 of the 3 cases fall; the
 * factory ntpsync line is the witness.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

async function lab(...lines: string[]): Promise<string[]> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const out: string[] = [];
  for (const line of ['config system ntp', ...lines]) out.push((await fw.executeCommand(line)).trim());
  return out.slice(1);
}

describe('ntp factory settings', () => {
  it('WITNESS: the factory unit synchronises and serves', async () => {
    const out = (await lab('show full'))[0];
    expect(out).toContain('set ntpsync enable');
    expect(out).toContain('set server-mode enable');
  });
  it('unset ntpsync falls back to disable', async () => {
    const out = await lab('unset ntpsync', 'get');
    expect(out[1]).toContain('ntpsync             : disable');
  });
  it('unset server-mode hides authentication', async () => {
    const out = await lab('unset server-mode', 'set authentication enable');
    expect(out[1]).toContain("command parse error before 'authentication'");
  });
});
