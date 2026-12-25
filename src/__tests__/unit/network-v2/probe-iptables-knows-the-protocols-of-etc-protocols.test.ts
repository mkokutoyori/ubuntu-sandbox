/*
 * `iptables -p <name>`. Measured before the fix: `iptables -A INPUT -p esp -j DROP` answered `unknown protocol "esp"`, so the most
 * ordinary firewall rule of an IPsec gateway could not be typed.
 *
 * Authority: iptables 1.8.7, libxtables/xtables.c, xtables_parse_protocol(): a number up to 255, then `all`, then getprotobyname()
 * (/etc/protocols, aliases included), then xtables_chain_protos (tcp, udp, icmp, icmpv6, esp, ah, ipv6-mh, mh...), and at last
 * `unknown protocol "%s" specified`; iptables lowers the case of the name first (Canonicalize into lower case).
 *
 * Discriminated on the previous commit: 7 of 8 cases fall. The WITNESS (the number 50) passes either way.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

async function refusalOf(protocol: string): Promise<string> {
  const server = new LinuxServer('linux-server', 'GW', 0, 0);
  return server.executeCommand(`iptables -A INPUT -p ${protocol} -j DROP`);
}

describe('the protocols iptables knows', () => {
  it.each(['esp', 'ah', 'gre', 'ospf', 'mh', 'ESP'])('accepts -p %s', async (protocol) => {
    expect(await refusalOf(protocol)).toBe('');
  });

  it('WITNESS: accepts a number', async () => {
    expect(await refusalOf('50')).toBe('');
  });

  it('refuses the others in its own words', async () => {
    expect(await refusalOf('zorglub')).toBe("iptables v1.8.7 (nf_tables): unknown protocol \"zorglub\" specified\n"
      + "Try `iptables -h' or 'iptables --help' for more information.");
  });
});
