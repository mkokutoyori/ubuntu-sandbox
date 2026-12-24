/**
 * Measured on the real FortiOS 7.6.2 box (corpus sysmisc2): `system csf` carries its fabric attributes once
 * status is enabled, `system ddns` swaps its attributes with the provider (genericDDNS owns addr-type,
 * server-type, ddns-server-addr, ddns-zone, ddns-ttl, ddns-auth; the named providers own username, password,
 * clear-text and ssl-certificate), `lldp network-policy` has one object child per advertised application, and
 * ips-urlfilter-dns / dns6 are keyed by an address. Before the fix 7 of the 8 cases fall; the witness is
 * the csf status that was already there.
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

describe('csf, ddns, lldp network-policy, ips-urlfilter-dns', () => {
  it('WITNESS: csf status enables', async () => {
    expect((await lab('config system csf', 'set status enable'))[1]).toBe('');
  });
  it('csf fabric attributes appear with the status and keep their ranges', async () => {
    const out = await lab('config system csf', 'set group-name', 'set status enable', 'set group-name "g1"', 'set upstream-port 70000', 'set fabric-workers 5');
    expect(out[1]).toContain("command parse error before 'group-name'");
    expect(out[3]).toBe('');
    expect(out[4]).toContain('must be in the range of 1-65535');
    expect(out[5]).toContain('must be in the range of 1-4');
  });
  it('ddns attributes follow the provider', async () => {
    const out = await lab('config system ddns', 'edit 1', 'set ddns-server dyndns.org', 'set ddns-username "u1"', 'set ddns-zone "z"', 'set ddns-server genericDDNS', 'set ddns-zone "z"', 'set ddns-username "u1"');
    expect(out[3]).toBe('');
    expect(out[4]).toContain("command parse error before 'ddns-zone'");
    expect(out[6]).toBe('');
    expect(out[7]).toContain("command parse error before 'ddns-username'");
  });
  it('ddns refuses an update interval out of range with `or =0`', async () => {
    const out = await lab('config system ddns', 'edit 1', 'set update-interval 10');
    expect(out[2]).toContain('must be in the range of 60-2592000 or =0.');
  });
  it('ddns demands a monitor interface at next', async () => {
    const out = await lab('config system ddns', 'edit 1', 'next');
    expect(out[2]).toContain("Attribute 'monitor-interface' MUST be set.");
  });
  it('lldp network-policy has an application child with tag-dependent attributes', async () => {
    const out = await lab('config system lldp network-policy', 'edit "np1"', 'config voice', 'set vlan 10', 'set tag dot1q', 'set vlan 10', 'set priority 9');
    expect(out[3]).toContain("command parse error before 'vlan'");
    expect(out[5]).toBe('');
    expect(out[6]).toContain('must be in the range of 0-7');
  });
  it('ips-urlfilter-dns is keyed by an address', async () => {
    const out = await lab('config system ips-urlfilter-dns', 'edit 1', 'edit 10.0.0.53');
    expect(out[1]).toContain('invalid ip address');
    expect(out[2]).toContain("new entry '10.0.0.53' added");
  });
  it('ips-urlfilter-dns6 refuses a non-IPv6 key', async () => {
    expect((await lab('config system ips-urlfilter-dns6', 'edit bogus'))[1]).toContain('invalid ipv6 address');
  });
});
