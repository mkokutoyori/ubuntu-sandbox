/**
 * The DHCPv6 printer against what the real tcpdump 4.99.4 printed.
 *
 * The 25 datagrams come from tests/dhcpv6-ia-na.pcap, dhcpv6-ia-pd.pcap, dhcpv6-ia-ta.pcap, dhcpv6-AFTR-Name-RFC6334.pcap, dhcpv6-ntp-server.pcap,
 * dhcpv6-sip-server-d.pcap, dhcpv6-domain-list.pcap, dhcpv6-mud.pcap and dhcp6_reconf_asan.pcap with the matching -v outputs (fixture
 * tcpdump-dhcp6-vectors-4.99.4.json, extracted by scripts/tcpdump/extract_udp_vectors.py): Solicit / Advertise / Request / Reply with client and server
 * DUIDs, IA_NA / IA_TA / IA_PD with their addresses and prefixes, option requests, status codes, the AFTR name, NTP servers, domain lists, the MUD URL
 * and a relayed reconfigure that once crashed the C printer. They are the authority; print-dhcp6.c (same tag) is the reference for the rest.
 *
 * Before the change the printer did not exist: the module is absent and all datagram cases fall. The witnesses are the one-line form and the
 * truncation, which no table or capture settles.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-dhcp6-vectors-4.99.4.json';
import { dhcp6Text } from '@/network/devices/linux/network/tcpdump/TcpdumpDhcp6';

interface Vector { capture: string; hex: string; text: string }

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

describe('DHCPv6 printer against real captures', () => {
  (vectors as Vector[]).forEach((vector, index) => {
    it(`prints datagram ${index + 1} of ${vector.capture} as the real tool did`, () => {
      const bytes = bytesOf(vector.hex);
      expect(dhcp6Text(bytes, bytes.length, 1)).toBe(vector.text);
    });
  });

  it('prints only the message name without verbose', () => {
    expect(dhcp6Text([1, 0x90, 0xb4, 0x5c], 4, 0)).toBe('dhcp6 solicit');
  });

  it('names a message type it does not know', () => {
    expect(dhcp6Text([99, 0, 0, 1], 4, 0)).toBe('dhcp6 msgtype-99');
  });

  it('flags a message shorter than its header', () => {
    expect(dhcp6Text([1, 0], 2, 1)).toBe('dhcp6 [|dhcp6]');
  });
});
