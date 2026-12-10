/**
 * Measured on the real FortiOS 7.6.2 box (corpus utm3 78, 107, 152, 234): the factory unit ships the file-filter
 * profiles `default` and `sniffer-profile`, the emailfilter profiles `sniffer-profile` and `default`, the icap profile
 * `default` with two forwarded headers and the casb profile `default`. Before the fix 4 of the 6 cases fall; the two that pass either way are WITNESSES
 * (editing `default` just creates it, an unknown name is created).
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

describe('shipped utm profiles', () => {
  it('file-filter ships default and sniffer-profile', async () => {
    const out = await lab('config file-filter profile', 'show');
    expect(out[1]).toContain('edit "default"');
    expect(out[1]).toContain('edit "sniffer-profile"');
    expect(out[1]).toContain('set comment "File type inspection."');
  });
  it('emailfilter ships sniffer-profile then default', async () => {
    const out = await lab('config emailfilter profile', 'show');
    expect(out[1].indexOf('sniffer-profile')).toBeLessThan(out[1].indexOf('edit "default"'));
    expect(out[1]).toContain('Malware and phishing URL filtering.');
  });
  it('icap ships default with its two headers', async () => {
    const out = await lab('config icap profile', 'show');
    expect(out[1]).toContain('set name "X-Authenticated-User"');
    expect(out[1]).toContain('set content "$auth_group_uri"');
  });
  it('casb ships default', async () => {
    const out = await lab('config casb profile', 'show');
    expect(out[1]).toContain('edit "default"');
  });
  it('a shipped profile can be edited', async () => {
    const out = await lab('config file-filter profile', 'edit "default"', 'set log disable', 'show');
    expect(out[3]).toContain('set log disable');
  });
  it('WITNESS: an unknown profile is created, not found', async () => {
    const out = await lab('config file-filter profile', 'edit "nothing"');
    expect(out[1]).toContain("new entry 'nothing' added");
  });
});
