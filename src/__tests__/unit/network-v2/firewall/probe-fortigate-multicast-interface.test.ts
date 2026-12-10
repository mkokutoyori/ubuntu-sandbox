/**
 * Measured on the real FortiOS 7.6.2 box (corpus getbranch 148/150, then `show full` and `set ?` of an edited
 * entry): router multicast has an `interface` table (PIM: ttl-threshold, pim-mode, passive, bfd, hello-interval
 * and holdtime, rp-candidate, dr-priority...) and router multicast6 one with hello-interval and hello-holdtime
 * (1-65535). Before the fix 4 of the 5 cases fall; the multicast-routing switch is the witness.
 * The igmp child of the multicast interface was not measured (ranges unknown) and is not modelled.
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

describe('multicast interface tables', () => {
  it('WITNESS: multicast routing switches on', async () => {
    expect((await lab('config router multicast', 'set multicast-routing enable'))[1]).toBe('');
  });
  it('get router multicast lists the interface table', async () => {
    expect((await lab('get router multicast'))[0]).toContain('interface:');
  });
  it('a PIM interface takes pim-mode and refuses a bad value', async () => {
    const out = await lab('config router multicast', 'config interface', 'edit port1', 'set pim-mode bogus', 'set pim-mode dense-mode', 'set ttl-threshold 0');
    expect(out[3]).toContain("command parse error before 'bogus'");
    expect(out[4]).toBe('');
    expect(out[5]).toContain('must be in the range of 1-255');
  });
  it('get router multicast6 lists the interface table', async () => {
    expect((await lab('get router multicast6'))[0]).toContain('interface:');
  });
  it('a multicast6 interface takes its hello timers within 1-65535', async () => {
    const out = await lab('config router multicast6', 'config interface', 'edit port1', 'set hello-interval 0', 'set hello-holdtime 105');
    expect(out[3]).toContain('must be in the range of 1-65535');
    expect(out[4]).toBe('');
  });
});
