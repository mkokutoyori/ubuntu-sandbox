/**
 * Measured on the real FortiOS 7.6.2 box (corpus families, then one probe per load-balance-mode): a member's
 * weight exists only in weight-based mode, volume-ratio only in measured-volume-based mode and
 * spillover-threshold only in usage-based mode; in any other mode each is a parse error naming the attribute.
 * Before the fix 3 of the 4 cases fall; the weight-based case is the witness that the lab accepts the
 * attribute the mode owns.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';

async function member(mode: string, ...settings: string[]): Promise<string[]> {
  setHintsEnabled(false);
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const out: string[] = [];
  for (const line of ['config system sdwan', `set load-balance-mode ${mode}`, 'config members', 'edit 1', ...settings]) {
    out.push((await fw.executeCommand(line)).trim());
  }
  return out.slice(4);
}

describe('sdwan member attributes follow the load-balance mode', () => {
  it('WITNESS: weight is accepted in weight-based mode', async () => {
    expect(await member('weight-based', 'set weight 5')).toEqual(['']);
  });
  it('weight is refused outside weight-based mode', async () => {
    expect((await member('source-ip-based', 'set weight 5'))[0]).toContain("command parse error before 'weight'");
  });
  it('volume-ratio exists only in measured-volume-based mode', async () => {
    expect(await member('measured-volume-based', 'set volume-ratio 5')).toEqual(['']);
    expect((await member('weight-based', 'set volume-ratio 5'))[0]).toContain("command parse error before 'volume-ratio'");
  });
  it('spillover-threshold exists only in usage-based mode', async () => {
    expect((await member('weight-based', 'set spillover-threshold 5'))[0]).toContain("command parse error before 'spillover-threshold'");
  });
});
