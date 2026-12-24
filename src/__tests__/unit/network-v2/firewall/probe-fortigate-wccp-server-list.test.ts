/**
 * Measured on the real FortiOS 7.6.2 box (corpus mgmt): `config system wccp` takes `server-list` as an
 * ip/netmask pair and `get` prints the password after assignment-method. Before the fix both cases fall;
 * the service-id witness shows the lab answers.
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

describe('wccp server-list', () => {
  it('WITNESS: the service entry is created', async () => {
    expect((await lab('config system wccp', 'edit 1'))[1]).toContain("new entry '1' added");
  });
  it('takes an ip and a netmask', async () => {
    expect((await lab('config system wccp', 'edit 1', 'set server-list 10.0.0.1 255.255.255.0'))[2]).toBe('');
  });
  it('prints the password after the assignment method', async () => {
    const out = (await lab('config system wccp', 'edit 1', 'set authentication enable', 'get'))[3];
    expect(out.indexOf('password')).toBeGreaterThan(out.indexOf('assignment-method'));
  });
});
