/**
 * Messages measured on the real FortiOS 7.6.2 box (corpus ifaces): virtual-wire-pair vlan-filter,
 * non contiguous netmask, DHCP server (lease-time, domain, dns-server visibility, ip-range order),
 * sdn-connector update-interval. Before the fix 8 of 9 cases fall; the witness that passes either
 * way is a valid contiguous netmask.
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

describe('interface, DHCP and SDN messages', () => {
  it('vlan-filter exists with wildcard-vlan and refuses bad ids', async () => {
    const out = await lab('config system virtual-wire-pair', 'edit v', 'set vlan-filter 1-100', 'set wildcard-vlan enable',
      'set vlan-filter 1-100', 'set vlan-filter 5000', 'set vlan-filter abc');
    expect(out[2]).toContain("command parse error before 'vlan-filter'");
    expect(out[4]).toBe('');
    expect(out[5]).toContain('Invalid VLAN id 5000.');
    expect(out[6]).toContain('VLAN id must start with a digit, not a.');
  });
  it('a contiguous netmask is accepted (witness)', async () => {
    const out = await lab('config system dhcp server', 'edit 50', 'set netmask 255.255.255.0');
    expect(out[2]).toBe('');
  });
  it('a non contiguous netmask is refused with a final period', async () => {
    const out = await lab('config system dhcp server', 'edit 50', 'set netmask 255.0.255.0');
    expect(out[2]).toBe("invalid netmask.\n\nvalue parse error before '255.0.255.0'\nCommand fail. Return code -9");
  });
  it('lease-time refuses a non integer in the box wording', async () => {
    const out = await lab('config system dhcp server', 'edit 50', 'set lease-time abc');
    expect(out[2]).toContain('invalid unsigned integer value: abc');
  });
  it('domain refuses a name with a space', async () => {
    const out = await lab('config system dhcp server', 'edit 50', 'set domain "bad domain"');
    expect(out[2]).toBe('Domain name, bad domain, is not a valid domain name.\nCommand fail. Return code -651');
  });
  it('dns-server1 exists only with dns-service specify', async () => {
    const out = await lab('config system dhcp server', 'edit 50', 'set dns-service default', 'set dns-server1 8.8.8.8');
    expect(out[3]).toContain("command parse error before 'dns-server1'");
  });
  it('an ip-range whose start is above its end is refused at commit', async () => {
    const out = await lab('config system dhcp server', 'edit 50', 'config ip-range', 'edit 1', 'set start-ip 10.0.0.10', 'set end-ip 10.0.0.5', 'next');
    expect(out[6]).toContain('Start-ip: 10.0.0.10 is greater than end-ip: 10.0.0.5.');
  });
  it('sdn-connector update-interval between 1 and 29 is refused with the box wording', async () => {
    const out = await lab('config system sdn-connector', 'edit s', 'set update-interval 5', 'set update-interval 99999');
    expect(out[2]).toContain('The update interval should be 0 or from 30 to 3600 seconds');
    expect(out[3]).toContain('must be in the range of 0-3600');
  });
  it('update-interval 0 is accepted', async () => {
    const out = await lab('config system sdn-connector', 'edit s', 'set update-interval 0');
    expect(out[2]).toBe('');
  });
});
