/**
 * Measured on the real FortiOS 7.6.2 box (corpus ifaces): a VLAN interface with mtu-override refuses an MTU
 * above its parent's ceiling (`MTU size not valid. Should be in the range of 68 - 1500.`, -2), and a DHCP
 * server option left without value (or without ip for the ip type) is refused at `next` with
 * `value must be set!`. Before the fix 2 of the 3 cases fall; the in-range VLAN MTU is the witness.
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

describe('vlan mtu and dhcp options', () => {
  const vlan = ['config system interface', 'edit vl10', 'set vdom root', 'set type vlan', 'set vlanid 10', 'set interface port1', 'set mtu-override enable'];
  it('WITNESS: a VLAN MTU within the ceiling is accepted', async () => {
    expect((await lab(...vlan, 'set mtu 1400'))[vlan.length]).toBe('');
  });
  it('a VLAN MTU above the ceiling is refused', async () => {
    const out = await lab(...vlan, 'set mtu 9000');
    expect(out[vlan.length]).toContain('MTU size not valid. Should be in the range of 68 - 1500.');
  });
  it('a DHCP option without value is refused at next', async () => {
    const out = await lab('config system dhcp server', 'edit 50', 'config options', 'edit 2', 'set code 42', 'next');
    expect(out[5]).toContain('value must be set!');
  });
});
