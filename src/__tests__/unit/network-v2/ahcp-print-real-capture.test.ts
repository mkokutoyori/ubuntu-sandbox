/**
 * AHCP against tests/ahcp.pcapng with tests/ahcp-vv.out (-vv) and the AHCP datagrams of tests/babel.pcap with babel1.out and babel1v.out (plain and -v) of
 * the tcpdump 4.99.4 source tree: 24 IPv6 UDP datagrams to port 5359 (Discover, Offer, Request, Ack with their option lists). The captured bytes and the
 * text of the real tool are the authority for print-ahcp.c; the packets are extracted by scripts/tcpdump/extract_udp_vectors.py. The cases built by hand
 * from the C structures say so in their names.
 *
 * Before the change the printer did not exist: every case below falls. The witness is the plain one-line AHCP of the first datagram of babel.pcap,
 * which has no option to decode. Measured on the way: four -vv Offer and Ack datagrams carry IPv4-mapped name servers that the shared ipv6Text wrote as
 * ::ffff:59e9:2b47 where tcpdump writes ::ffff:89.233.43.71 (addrtostr.c); the helper is fixed once, for every printer.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-ahcp-vectors-4.99.4.json';
import { ipv6Text } from '@/network/devices/linux/network/tcpdump/TcpdumpTokens';
import { ahcpText, isAhcpPort } from '@/network/devices/linux/network/tcpdump/TcpdumpAhcp';

interface Vector { capture: string; length: number; hex: string; text: string; verbose: number }

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

const real = vectors as Vector[];
const numeric = (address: string): string => address;
const withoutChecksum = (text: string): string => text.replace(/^\[bad udp cksum [^\]]*\] /, '');

describe('AHCP against a real capture', () => {
  it('witness: the first datagram of babel.pcap prints one line', () => {
    const first = real[0];
    expect(first.verbose).toBe(0);
    expect(ahcpText(bytesOf(first.hex), first.length, 0, numeric)).toBe('AHCP Version 1');
  });

  it('prints every datagram like tcpdump, plain, -v and -vv', () => {
    const wrong = real.flatMap((vector, index) => {
      const actual = ahcpText(bytesOf(vector.hex), vector.length, vector.verbose, numeric);
      return actual === withoutChecksum(vector.text) ? [] : [`${vector.capture} #${index}\n${actual}\n--- expected\n${withoutChecksum(vector.text)}`];
    });
    expect(wrong).toEqual([]);
  });

  it('listens on port 5359 only', () => {
    expect([5359, 5360].map(isAhcpPort)).toEqual([true, false]);
  });

  it('marks a datagram without the magic number invalid, from print-ahcp.c', () => {
    expect(ahcpText([44, 1, 0, 0], 4, 0, numeric)).toBe('AHCP (invalid)');
  });

  it('names an unknown version, from print-ahcp.c', () => {
    expect(ahcpText([43, 7, 0, 0], 4, 0, numeric)).toBe('AHCP Version 7 (unknown)');
  });

  it('marks a header shorter than 24 bytes invalid, from print-ahcp.c', () => {
    expect(ahcpText([43, 1, 0, 0, 0], 5, 0, numeric)).toBe('AHCP Version 1 (invalid)');
  });

  it('prints an unknown option with its length at -vv, from print-ahcp.c', () => {
    const header = [43, 1, 1, 2, 0, 0, 0, 7, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
    const message = [...header, 0, 0, 0, 4, 99, 2, 0xaa, 0xbb];
    expect(ahcpText(message, message.length, 2, numeric)).toBe(
      'AHCP Version 1\n\tHopcount 1, Original Hopcount 2, Nonce 0x00000007, Source Id 01:02:03:04:05:06:07:08, Destination Id 09:0a:0b:0c:0d:0e:0f:10\n\tDiscover, Length 4\n\t Unknown-99 (Length 2)',
    );
  });

  it('marks an option longer than the body invalid at -vv, from print-ahcp.c', () => {
    const message = [43, 1, 1, 1, 0, 0, 0, 1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 0, 0, 0, 3, 3, 4, 0];
    expect(ahcpText(message, message.length, 2, numeric)).toMatch(/Expires \(invalid\)$/);
  });

  it('writes an IPv6 address like addrtostr6, with the embedded IPv4 in dotted form (witness: the other forms are unchanged)', () => {
    const at = (words: number[]): number[] => words.flatMap((word) => [word >> 8, word & 0xff]);
    expect(ipv6Text(at([0, 0, 0, 0, 0, 0xffff, 0x0102, 0x0304]), 0)).toBe('::ffff:1.2.3.4');
    expect(ipv6Text(at([0, 0, 0, 0, 0, 0, 0x0102, 0x0304]), 0)).toBe('::1.2.3.4');
    expect(ipv6Text(at([0, 0, 0, 0, 0, 0, 0, 1]), 0)).toBe('::1');
    expect(ipv6Text(at([0, 0, 0, 0, 0, 0, 0, 5]), 0)).toBe('::5');
    expect(ipv6Text(at([0x2001, 0xdb8, 0, 0, 0, 0, 0, 1]), 0)).toBe('2001:db8::1');
    expect(ipv6Text(at([0, 0, 0, 0, 0, 0x1234, 0x0102, 0x0304]), 0)).toBe('::1234:102:304');
  });
});
