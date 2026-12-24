/**
 * Measured on the real FortiOS 7.6.2 box (corpus families): `set source-ip 999.9.9.9` under
 * `log syslogd setting` answers `node_check_object fail! for source-ip 999.9.9.9` with return code -8,
 * not the generic `invalid ip address`. Before the fix 1 of the 2 cases falls; enabling the collector is the
 * witness.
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

describe('syslogd source-ip', () => {
  it('WITNESS: enabling the collector is accepted', async () => {
    expect((await lab('config log syslogd setting', 'set status enable'))[1]).toBe('');
  });
  it('an invalid address names node_check_object', async () => {
    const out = await lab('config log syslogd setting', 'set status enable', 'set source-ip 999.9.9.9');
    expect(out[2]).toContain('node_check_object fail! for source-ip 999.9.9.9');
    expect(out[2]).toContain('Return code -8');
  });
});
