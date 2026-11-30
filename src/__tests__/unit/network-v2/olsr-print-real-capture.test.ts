/**
 * OLSR against tests/OLSRv1_HNA_sgw_1.pcap, cve-2014-8767-OLSR.pcap, olsr-oobr-1.pcap and olsr-oobr-2.pcap with their .out files (-v) of the tcpdump 4.99.4
 * source tree: seven UDP datagrams to port 698, the first a VLAN-tagged OLSRv4 packet carrying an HNA message with a Smart-Gateway entry and a Hello-LQ
 * message with two links, the others cut or malformed by a fuzzer (an invalid message length, a Nameservice message cut inside its entries, a Powerinfo message
 * with an impossible length, an OLSRv6 packet cut after its header). The captured bytes and the text of the real tool are the authority for print-olsr.c;
 * the packets are extracted by scripts/tcpdump/extract_udp_vectors.py (which now steps over 802.1Q tags and reads the records whose time tcpdump could not
 * convert). The messages built by hand from the C structures (TC, MID, plain Hello, OLSRv6 HNA and Nameservice) say so in their names.
 *
 * Before the change the printer did not exist: every case below falls. The witness is the non-verbose line, which the real tool prints with a version, a
 * sequence number and a length and nothing else.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-olsr-vectors-4.99.4.json';
import { fixedText } from '@/network/devices/linux/network/tcpdump/TcpdumpTokens';
import { isOlsrPort, olsrText } from '@/network/devices/linux/network/tcpdump/TcpdumpOlsr';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

interface Vector { capture: string; length: number; hex: string; text: string }

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

const real = vectors as Vector[];
const numeric = (address: string): string => address;
const withoutChecksum = (text: string): string => text.replace(/^\[bad udp cksum [^\]]*\] /, '');

describe('OLSR against a real capture', () => {
  it('witness: the non-verbose line is the version, the sequence number and the length', () => {
    const first = real[0];
    expect(olsrText(bytesOf(first.hex), first.length, 0, numeric, false)).toBe('OLSRv4, seq 0xce93, length 72');
  });

  it('prints the seven datagrams like tcpdump -v', () => {
    expect(real).toHaveLength(7);
    real.forEach((vector, index) => {
      const ipv6 = vector.text.startsWith('OLSRv6');
      expect(olsrText(bytesOf(vector.hex), vector.length, 1, numeric, ipv6), `${vector.capture} #${index}`).toBe(withoutChecksum(vector.text));
    });
  });

  it('listens on port 698 only', () => {
    expect([698, 699].map(isOlsrPort)).toEqual([true, false]);
  });

  it('rounds an exact tie to even, as printf does, where Number.toFixed rounds it up', () => {
    expect(fixedText(0.0625, 3)).toBe('0.062');
    expect(fixedText(0.5625, 3)).toBe('0.562');
    expect(fixedText(1.5, 0)).toBe('2');
    expect(fixedText(2.5, 0)).toBe('2');
    expect(fixedText(288, 3)).toBe('288.000');
    expect(fixedText(100 / 2.55, 2)).toBe('39.22');
  });

  it('prints a TC message and a MID message, from print-olsr.c', () => {
    const header = (type: number, size: number): number[] => [type, 0x86, 0, size, 10, 0, 0, 1, 255, 0, 0, 1];
    const tc = [0, 24, 0, 1, ...header(2, 12 + 4 + 4), 0, 5, 0, 0, 10, 0, 0, 2];
    expect(olsrText(tc, tc.length, 1, numeric, false)).toBe(
      'OLSRv4, seq 0x0001, length 24\n\tTC Message (0x02), originator 10.0.0.1, ttl 255, hop 0\n\t  vtime 6.000s, msg-seq 0x0001, length 20\n\t    advertised neighbor seq 0x0005\n\t      neighbor\n\t\t10.0.0.2 ',
    );
    const mid = [0, 20, 0, 2, ...header(3, 12 + 4), 192, 168, 0, 1];
    expect(olsrText(mid, mid.length, 1, numeric, false)).toContain('\n\t  interface address 192.168.0.1');
  });

  it('prints a plain Hello with its neighbour on one line, 4.99.4 never advancing its column counter', () => {
    const hello = [0, 36, 0, 3, 1, 0x86, 0, 32, 10, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0x86, 3, 0x0a, 0, 0, 16, 10, 0, 0, 2, 10, 0, 0, 3, 10, 0, 0, 4];
    expect(olsrText(hello, hello.length, 1, numeric, false)).toContain('link-type Symmetric, neighbor-type Symmetric-MPR, len 16');
    expect(olsrText(hello, hello.length, 1, numeric, false)).toContain('\n\t      neighbor\n\t\t10.0.0.2 10.0.0.3 10.0.0.4 ');
  });

  it('prints an OLSRv6 HNA entry with the prefix length of its mask, from print-olsr.c', () => {
    const header = [4, 0x86, 0, 24 + 32, ...new Array<number>(15).fill(0), 1, 255, 0, 0, 1];
    const network = [0x20, 0x01, 0x0d, 0xb8, ...new Array<number>(12).fill(0)];
    const mask = [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xf0, ...new Array<number>(8).fill(0)];
    const message = [0, 4 + 24 + 32, 0, 1, ...header, ...network, ...mask];
    expect(olsrText(message, message.length, 1, numeric, true)).toContain('\n\t  Advertised networks (total 1)\n\t    #0: 2001:db8::/60');
  });

  it('refuses a message shorter than its header in the words of print-olsr.c', () => {
    const message = [0, 20, 0, 1, 2, 0x86, 0, 4, 10, 0, 0, 1, 255, 0, 0, 1];
    expect(olsrText(message, message.length, 1, numeric, false)).toMatch(/length 4 \(invalid\)$/);
  });

  it('reaches the printer from a captured Ethernet frame to port 698, at -v', () => {
    const invocation = parseInvocation(['-n', '-K', '-v']);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const payload = bytesOf(real[0].hex);
    const total = 20 + 8 + payload.length;
    const bytes = Uint8Array.from([
      0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0, 0x0d, 0xb9, 0x26, 0xe7, 0x71, 0x08, 0x00,
      0x45, 0x10, total >> 8, total & 0xff, 0x62, 0x9d, 0x40, 0, 1, 17, 0, 0, 172, 29, 175, 220, 255, 255, 255, 255,
      0x02, 0xba, 0x02, 0xba, (8 + payload.length) >> 8, (8 + payload.length) & 0xff, 0, 0, ...payload,
    ]);
    const frame = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
    const line = formatFrame(frame, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
    expect(line).toContain('172.29.175.220.698 > 255.255.255.255.698: OLSRv4, seq 0xce93, length 72\n\tHNA Message (0x04), originator 172.31.175.220, ttl 255, hop 0');
    expect(line).toContain('Smart-Gateway: LINKSPEED IPV4 IPV4-NAT 10000/10000, 10.175.220.0/24');
  });
});
