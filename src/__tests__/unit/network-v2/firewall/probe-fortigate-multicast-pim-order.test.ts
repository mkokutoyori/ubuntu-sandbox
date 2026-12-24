/**
 * Measured on the real FortiOS 7.6.2 box (corpus getbranch 148): `get router multicast` prints
 * `spt-threshold-group` last in the pim-sm-global block, after `pim-use-sdwan`. Before the fix the single case falls.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

describe('router multicast pim-sm-global order', () => {
  it('spt-threshold-group comes after pim-use-sdwan', async () => {
    setHintsEnabled(false);
    const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    const out = await fw.executeCommand('get router multicast');
    expect(out.indexOf('pim-use-sdwan')).toBeLessThan(out.indexOf('spt-threshold-group'));
  });
});
