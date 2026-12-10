/**
 * Measured on the real FortiOS 7.6.2 box (corpus ifaces 8-10, 17-21, 167): a virtual-wire-pair `member` is an
 * interface datasource (`entry not found in datasource`, -3) that excludes an interface carrying an address, an unknown
 * name is refused the same way, and `next` without a member answers `Attribute 'member' MUST be set.` (code 1, the
 * entry is not kept); a zone `interface` refuses an interface in DHCP mode. Before the fix 3 of the 7 cases fall; the other four are
 * witnesses or already-correct behaviour (an interface without address joins a wire, a static interface joins a zone, the member-must-be-set answer, the list rendering).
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

const WIRE = ['config system virtual-wire-pair', 'edit "vw1"'];

describe('virtual wire and zone member eligibility', () => {
  it('WITNESS: an interface without address joins a wire', async () => {
    const out = await lab(...WIRE, 'set member port2');
    expect(out[2]).toBe('');
  });
  it('an interface carrying an address is not in the datasource', async () => {
    const out = await lab('config system interface', 'edit port2', 'set ip 10.0.0.1 255.255.255.0', 'next', 'end', ...WIRE, 'set member port2');
    expect(out[7]).toContain('entry not found in datasource');
    expect(out[7]).toContain('Return code -3');
  });
  it('an unknown interface is not in the datasource', async () => {
    const out = await lab(...WIRE, 'set member nope');
    expect(out[2]).toContain('entry not found in datasource');
  });
  it('a wire without member is not kept', async () => {
    const out = await lab(...WIRE, 'next');
    expect(out[2]).toContain("Attribute 'member' MUST be set.");
  });
  it('the member prints as a reference list', async () => {
    const out = await lab(...WIRE, 'set member port2', 'get');
    expect(out[3]).toContain('member              : "port2"');
  });
  it('a zone refuses an interface in DHCP mode', async () => {
    const out = await lab('config system interface', 'edit port2', 'set mode dhcp', 'next', 'end', 'config system zone', 'edit "z1"', 'set interface port2');
    expect(out[7]).toContain('entry not found in datasource');
  });
  it('WITNESS: a zone accepts a static interface', async () => {
    const out = await lab('config system zone', 'edit "z1"', 'set interface port2');
    expect(out[2]).toBe('');
  });
});
