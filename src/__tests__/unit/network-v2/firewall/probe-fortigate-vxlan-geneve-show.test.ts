/**
 * Measured on a fresh FortiOS 7.6.2 box (corpus misc 319-335): `show full` of a geneve prints interface as '', then
 * vni, type, ip-version, dstport 6081 and remote-ip unquoted; vxlan prints interface '', vni, ip-version and dstport
 * in that order; an unknown vxlan interface answers `node_check_object fail! for interface bogus` (-651). Before the
 * fix 4 of the 4 cases fall.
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

describe('vxlan and geneve show', () => {
  it('geneve prints the empty interface and the unquoted remote-ip', async () => {
    const out = (await lab('config system geneve', 'edit "ge1"', 'show full'))[2];
    expect(out).toContain("set interface ''");
    expect(out).toContain('set remote-ip 0.0.0.0');
  });
  it('geneve ends with dstport then remote-ip', async () => {
    const out = (await lab('config system geneve', 'edit "ge1"', 'show full'))[2];
    expect(out.indexOf('set dstport 6081')).toBeLessThan(out.indexOf('set remote-ip'));
  });
  it('vxlan prints the empty interface and dstport after ip-version', async () => {
    const out = (await lab('config system vxlan', 'edit "vx1"', 'show full'))[2];
    expect(out).toContain("set interface ''");
    expect(out.indexOf('set ip-version')).toBeLessThan(out.indexOf('set dstport 4789'));
  });
  it('vxlan refuses an unknown interface with the node_check wording', async () => {
    const out = (await lab('config system vxlan', 'edit "vx1"', 'set interface bogus'))[2];
    expect(out).toContain('node_check_object fail! for interface bogus');
    expect(out).toContain('Return code -651');
  });
});
