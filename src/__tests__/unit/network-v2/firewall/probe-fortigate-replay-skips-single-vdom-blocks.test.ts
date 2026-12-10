/**
 * The Lumiere lab (labs/ecommerce-lumiere/topology.json) was exported before the 7.6.2 corpus showed that a unit in
 * no-vdom mode answers `command parse error before 'vdom'` to `config vdom` and to `config system vdom-property`.
 * Its running-config text still opens with those two blocks, so the import warned 32 times. A replay on a unit that is
 * not multi-VDOM now skips the two blocks (they only name root); on a multi-VDOM unit they are typed as before.
 * Before the fix 1 of the 3 cases falls (the skip itself); the other two pass either way (the WITNESS, and the hostname that
 * follows, which the old replay applied after the refused lines).
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';

const LEGACY = 'config vdom\n    edit "root"\n    next\nend\nconfig system vdom-property\n    edit "root"\n    next\nend\nconfig system global\n    set hostname "LEGACY"\nend\n';

describe('replay of a pre-corpus single-VDOM export', () => {
  it('WITNESS: a line the unit refuses is still reported', async () => {
    const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    const rejected = await fw.replayConfig('config bogus-branch\nend\n');
    expect(rejected.length).toBeGreaterThan(0);
  });
  it('skips the legacy vdom and vdom-property blocks without a rejection', async () => {
    const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    expect(await fw.replayConfig(LEGACY)).toEqual([]);
  });
  it('still applies what follows the skipped blocks', async () => {
    const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    await fw.replayConfig(LEGACY);
    expect(await fw.executeCommand('get system status')).toContain('Hostname: LEGACY');
  });
});
