/**
 * Measured on the real FortiOS 7.6.2 box (corpus families 262): the factory unit ships the user group `Guest-group`
 * with the member `guest`, listed after `SSO_Guest_Users`. Before the fix 2 of the 3 cases fall; the WITNESS (the user
 * `guest` exists) passes either way.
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

describe('Guest-group', () => {
  it('WITNESS: the user guest is shipped', async () => {
    expect((await lab('show user local'))[0]).toContain('edit "guest"');
  });
  it('Guest-group is shipped with the member guest', async () => {
    const out = (await lab('show user group'))[0];
    expect(out).toContain('edit "Guest-group"');
    expect(out).toContain('set member "guest"');
  });
  it('Guest-group comes after SSO_Guest_Users', async () => {
    const out = (await lab('show user group'))[0];
    expect(out.indexOf('SSO_Guest_Users')).toBeLessThan(out.indexOf('Guest-group'));
  });
});
