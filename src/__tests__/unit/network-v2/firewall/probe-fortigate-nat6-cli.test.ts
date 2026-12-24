/**
 * NAT66 objects measured on the real FortiOS 7.6.2 box (fixtures nat6): ippool6, vip6, free text.
 * Before the fix 11 of the 13 cases fall; the two that pass either way are the witnesses
 * (a valid IPv6 start address is accepted; level of a plain double quoted comment).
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

describe('NAT66 objects', () => {
  it('ippool6 refuses an IPv4 start address with the box wording', async () => {
    const out = await lab('config firewall ippool6', 'edit p', 'set startip 10.0.0.1');
    expect(out[2]).toBe("invalid ipv6 address\n\nvalue parse error before '10.0.0.1'\nCommand fail. Return code -8");
  });
  it('ippool6 accepts a valid IPv6 start address', async () => {
    const out = await lab('config firewall ippool6', 'edit p', 'set startip 2001:db8::1');
    expect(out[2]).toBe('');
  });
  it('ippool6 with nat46 demands a subnet range', async () => {
    const out = await lab('config firewall ippool6', 'edit p', 'set startip 2001:db8:1::10', 'set endip 2001:db8:1::20', 'set nat46 enable', 'end');
    expect(out[5]).toContain('IP range must be a subnet for NAT46');
    expect(out[5]).toContain('Return code -139');
  });
  it('ippool6 end returns the code of the message', async () => {
    const out = await lab('config firewall ippool6', 'edit p', 'set startip 2001:db8::9', 'set endip 2001:db8::1', 'end');
    expect(out[4]).toContain('Return code -73');
  });
  it('add-nat46-route exists only with nat46', async () => {
    const out = await lab('config firewall ippool6', 'edit p', 'set add-nat46-route disable', 'set nat46 enable', 'set add-nat46-route disable');
    expect(out[2]).toContain("command parse error before 'add-nat46-route'");
    expect(out[4]).toBe('');
  });
  it('nptv6 prefixes are limited to 64 bits', async () => {
    const out = await lab('config firewall ippool6', 'edit p', 'set type nptv6', 'set internal-prefix 2001:db8:a::/70');
    expect(out[3]).toContain('Maximum NPTv6 prefix length is 64');
  });
  it('vip6 range and invalid addresses', async () => {
    const out = await lab('config firewall vip6', 'edit v', 'set extip 2001:db8::10-2001:db8::20', 'set extip 10.1.1.1', 'set mappedip 10.1.1.2');
    expect(out[2]).toBe('');
    expect(out[3]).toContain('invalid start-external-IP');
    expect(out[4]).toContain('invalid start-mapped-IP');
  });
  it('vip6 ports use the box range message', async () => {
    const out = await lab('config firewall vip6', 'edit v', 'set portforward enable', 'set extport 70000');
    expect(out[3]).toContain('Return code -650');
  });
  it('vip6 refuses both nat66 and nat64 disabled at commit', async () => {
    const out = await lab('config firewall vip6', 'edit v', 'set extip 2001:db8::1', 'set mappedip 2001:db8::2', 'set nat66 disable', 'next');
    expect(out[5]).toContain("Cannot disable both 'nat66' and 'nat64'");
  });
  it('vip6 nat64 needs an IPv4 mapped address', async () => {
    const out = await lab('config firewall vip6', 'edit v', 'set extip 2001:db8::1', 'set mappedip 2001:db8::2', 'set nat66 disable', 'set nat64 enable', 'next');
    expect(out[6]).toContain('IPv4 mapped ip must be specified.');
  });
  it('vip6 uuid must be a uuid', async () => {
    const out = await lab('config firewall vip6', 'edit v', 'set uuid abc');
    expect(out[2]).toContain("value parse error before 'abc'");
  });
  it('free text accepts single quotes and reserved characters', async () => {
    const out = await lab('config firewall address', 'edit a', "set comment 'a b c'", `set comment "x'y<z>"`, 'show');
    expect(out[2]).toBe('');
    expect(out[3]).toBe('');
    expect(out[4]).toContain(`set comment "x\\'y<z>"`);
  });
  it('a plain double quoted comment is accepted', async () => {
    const out = await lab('config firewall address', 'edit a', 'set comment "hello world"');
    expect(out[2]).toBe('');
  });
});
