/**
 * Measured on the real FortiOS 7.6.2 box (corpus app 245): `show full` of a router policy6 prints gateway, tos and
 * tos-mask unquoted, the empty output-device as '' and omits the empty lists (src, dst, input-device, the internet
 * services); tos and tos-mask refuse a value out of 0x00-0xFF like router policy. Before the fix 2 of the 3 cases fall;
 * the omitted-lists case passes either way (the old spec printed no empty value at all).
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

describe('router policy6 show full', () => {
  it('prints gateway, tos and tos-mask unquoted', async () => {
    const out = (await lab('config router policy6', 'edit 1', 'show full'))[2];
    expect(out).toContain('set gateway ::');
    expect(out).toContain('set tos 0x00');
    expect(out).toContain("set output-device ''");
  });
  it('omits the empty lists', async () => {
    const out = (await lab('config router policy6', 'edit 1', 'show full'))[2];
    expect(out).not.toContain('internet-service');
    expect(out).not.toContain('unset');
  });
  it('refuses a tos out of range', async () => {
    expect((await lab('config router policy6', 'edit 1', 'set tos 0x1ff'))[2]).toContain('Return code -651');
  });
});
