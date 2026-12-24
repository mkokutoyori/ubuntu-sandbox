/**
 * The RADIUS and EAP printers against what the real tcpdump 4.99.4 printed.
 *
 * The 21 datagrams come from tests/RADIUS.pcap, RADIUS-RFC3162.pcap, RADIUS-RFC4675.pcap, RADIUS-RFC5176.pcap, RADIUS-RFC5176-2.pcap,
 * RADIUS-RFC5447.pcap, RADIUS-RFC5580.pcap and RADIUS-port1700.pcap with the matching -v outputs (fixture tcpdump-radius-vectors-4.99.4.json,
 * extracted by scripts/tcpdump/extract_udp_vectors.py): Access-Request / Challenge with EAP-Message and Message-Authenticator, tunnel
 * attributes with their tags, IPv6 attributes, vendor-specific attributes, operator name, location information, CoA and Disconnect. They are the
 * authority; the attribute tables are generated from print-radius.c by scripts/tcpdump/generate_radius_tables.py, never typed by hand.
 *
 * Before the change the printer did not exist: port 1812 printed `UDP, length N`, so all 21 captured datagrams fall. The witnesses that the
 * harness is sound are the cases below that need no attribute table (a header-only packet and a truncated one).
 */
import { formatLocalTime } from '@/network/devices/linux/system/SystemInfo';
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-radius-vectors-4.99.4.json';
import { radiusText } from '@/network/devices/linux/network/tcpdump/TcpdumpRadius';

interface Vector { capture: string; sourcePort: number; destinationPort: number; hex: string; text: string }

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

describe('RADIUS printer against real captures', () => {
  (vectors as Vector[]).forEach((vector, index) => {
    it(`prints datagram ${index + 1} of ${vector.capture} as the real tool did`, () => {
      const bytes = bytesOf(vector.hex);
      expect(radiusText(bytes, bytes.length, 1, (address) => address, formatLocalTime)).toBe(vector.text);
    });
  });

  it('witness: a header with no attribute prints the authenticator and nothing else', () => {
    const bytes = bytesOf(`01050014${'ab'.repeat(16)}`);
    expect(radiusText(bytes, bytes.length, 1, (address) => address, formatLocalTime)).toBe(`RADIUS, length: 20\n\tAccess-Request (1), id: 0x05, Authenticator: ${'ab'.repeat(16)}`);
  });

  it('witness: fewer than 20 bytes is a truncation', () => {
    expect(radiusText(bytesOf('0105'), 2, 1, (address) => address, formatLocalTime)).toBe(' [|radius]');
  });

  it('prints the one-line form without verbose', () => {
    const bytes = bytesOf(`01050014${'00'.repeat(16)}`);
    expect(radiusText(bytes, bytes.length, 0, (address) => address, formatLocalTime)).toBe('RADIUS, Access-Request (1), id: 0x05 length: 20');
  });
});
