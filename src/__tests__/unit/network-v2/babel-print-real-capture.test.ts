/**
 * Babel against tests/babel.pcap, babel_auth.pcap, babel_pad1.pcap, babel_rtt.pcap and babel_rfc6126bis.pcap with their .out files from the tcpdump 4.99.4
 * source tree: 190 IPv6 UDP datagrams (ports 6696 and 6697), plain and -v, from RFC 6126 hellos to the HMAC, timestamp and challenge TLVs of
 * draft-ietf-babel-rfc6126bis. The captured bytes and the text of the real tool are the authority for print-babel.c; the packets are extracted by
 * scripts/tcpdump/extract_udp_vectors.py. The cases built by hand from the C structures say so in their names.
 *
 * Before the change the printer did not exist: every case below falls. The witness is the plain hello of the first capture, which has no TLV body.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-babel-vectors-4.99.4.json';
import { babelText, isBabelPort } from '@/network/devices/linux/network/tcpdump/TcpdumpBabel';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

interface Vector { capture: string; sourcePort: number; destinationPort: number; length: number; hex: string; text: string; verbose: number }

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

const real = vectors as Vector[];
const numeric = (address: string): string => address;
const withoutChecksum = (text: string): string => text.replace(/^\[bad udp cksum [^\]]*\] /, '');

describe('Babel against a real capture', () => {
  it('witness: the first hello of the first capture prints bare', () => {
    const first = real[0];
    expect(babelText(bytesOf(first.hex), first.length, false, numeric)).toBe(withoutChecksum(first.text));
  });

  it('prints every datagram of every capture like tcpdump', () => {
    const wrong = real.flatMap((vector, index) => {
      const actual = babelText(bytesOf(vector.hex), vector.length, vector.verbose === 1, numeric);
      return actual === withoutChecksum(vector.text) ? [] : [`${vector.capture} #${index}\n${actual}\n--- expected\n${withoutChecksum(vector.text)}`];
    });
    expect(wrong).toEqual([]);
  });

  it('accepts the two ports of RFC 6126 and its erratum', () => {
    expect([6696, 6697, 6695].map(isBabelPort)).toEqual([true, true, false]);
  });

  it('refuses a datagram that does not start with 42, from print-babel.c', () => {
    expect(babelText([43, 2, 0, 0], 4, false, numeric)).toBe('babel invalid header');
  });

  it('names an unknown version, from print-babel.c', () => {
    expect(babelText([42, 3, 0, 0], 4, false, numeric)).toBe('babel 3 unknown version');
  });

  it('marks a body longer than the datagram invalid, from print-babel.c', () => {
    expect(babelText([42, 2, 0, 9, 4, 2, 0, 0], 8, false, numeric)).toBe('babel 2 (9) (invalid)');
  });

  it('marks a datagram cut inside its header truncated, from print-babel.c', () => {
    expect(babelText([42, 2], 8, false, numeric)).toBe('babel [|babel]');
  });

  it('reaches the printer from a captured Ethernet frame, over port 6696 and over the old port 6697', () => {
    const invocation = parseInvocation(['-n', '-K', '-v']);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const verbose = real.find((vector) => vector.verbose === 1 && vector.text.includes('Update'))!;
    const payload = bytesOf(verbose.hex);
    const source = [0xfe, 0x80, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
    const destination = [0xff, 0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 6];
    const frameFor = (port: number): number[] => [
      0x33, 0x33, 0, 1, 0, 6, 2, 0, 0, 0, 0, 1, 0x86, 0xdd,
      0x60, 0, 0, 0, (payload.length + 8) >> 8, (payload.length + 8) & 0xff, 17, 1, ...source, ...destination,
      port >> 8, port & 0xff, port >> 8, port & 0xff, (payload.length + 8) >> 8, (payload.length + 8) & 0xff, 0, 0, ...payload,
    ];
    for (const port of [6696, 6697]) {
      const bytes = Uint8Array.from(frameFor(port));
      const frame = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
      const line = formatFrame(frame, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
      expect(line, `port ${port}`).toContain(`.${port} > ff02::1:6.${port}:`);
      expect(line, `port ${port}`).toContain(withoutChecksum(verbose.text).split('\n').slice(1).join('\n'));
      expect(line, `port ${port}`).toMatch(/: babel 2 \(\d+\)\n/);
    }
  });
});
