/**
 * MPLS LSP ping against tests/lspping-fec-rsvp.pcap of the tcpdump 4.99.4 source tree (five echo requests down an RSVP-TE LSP and their replies, 10 frames)
 * with the printed text of tests/lspping-fec-rsvp.out, -v and -vv. The capture is PPP-framed (link type 9): scripts/tcpdump/extract_ppp_vectors.py swaps
 * the 4-byte PPP header for an Ethernet one with the matching ethertype, which changes nothing print-lspping.c reads. Those 10 frames in three verbosities
 * are the authority for print-lspping.c, the label stack of the requests and the nested IP/UDP lines; the TLVs the capture does not carry (LDP and BGP prefixes,
 * L3 VPN, pseudowires, downstream mapping, vendor TLVs) are checked against the C structures and say so in their names.
 *
 * Before the change the printer did not exist and the datagrams printed as `UDP, length N`: the printing cases fall (the witness, the extraction of both
 * message kinds, passes either way and proves the lab sound).
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-lspping-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { lsppingText } from '@/network/devices/linux/network/tcpdump/TcpdumpLspping';

interface Vector { hex: string; texts: { plain: string; verbose: string; veryVerbose: string } }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

function render(vector: Vector, flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const bytes = bytesOf(vector.hex);
  const frame = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(frame, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

const real = vectors as Vector[];
const name = (address: string): string => address;
const header = (type: number, mode: number, code: number): number[] => [0, 1, 0, 0, type, mode, code, 0, 0, 0, 0, 0, 0, 0, 0, 9, ...new Array<number>(16).fill(0)];

describe('LSP ping against a real capture', () => {
  it('witness: the capture holds five requests and five replies', () => {
    expect(real).toHaveLength(10);
    expect(real.filter((vector) => vector.texts.plain.includes('MPLS Echo Request'))).toHaveLength(5);
    expect(real.filter((vector) => vector.texts.plain.includes('MPLS Echo Reply'))).toHaveLength(5);
  });

  it('prints the 10 frames like tcpdump -n', () => {
    real.forEach((vector, index) => expect(render(vector, []), `frame ${index + 1}`).toBe(vector.texts.plain));
  });

  it('prints the 10 frames like tcpdump -n -v', () => {
    real.forEach((vector, index) => expect(render(vector, ['-v']), `frame ${index + 1}`).toBe(vector.texts.verbose));
  });

  it('prints the 10 frames like tcpdump -n -vv', () => {
    real.forEach((vector, index) => expect(render(vector, ['-vv']), `frame ${index + 1}`).toBe(vector.texts.veryVerbose));
  });

  it('prints an LDP prefix subTLV from the structures of print-lspping.c', () => {
    const bytes = [...header(1, 2, 0), 0, 1, 0, 12, 0, 1, 0, 5, 10, 1, 1, 0, 24, 0, 0, 0];
    expect(lsppingText(bytes, bytes.length, 1, name)).toContain('LDP IPv4 prefix subTLV (1), length: 5\n\t      10.1.1.0/24');
  });

  it('prints a downstream mapping header and dumps the TLV, from the structures of print-lspping.c', () => {
    const bytes = [...header(1, 2, 0), 0, 2, 0, 16, 0x05, 0xdc, 1, 0, 10, 0, 0, 2, 10, 0, 0, 1, 0, 0, 0, 0];
    const text = lsppingText(bytes, bytes.length, 1, name);
    expect(text).toContain('Downstream Mapping TLV (2), length: 16\n\t    MTU: 1500, Address-Type: IPv4 (1)\n\t    Downstream IP: 10.0.0.2\n\t    Downstream Interface IP: 10.0.0.1');
    expect(text).toContain('0x0000:  05dc 0100 0a00 0002 0a00 0001 0000 0000');
  });

  it('names the vendor of a vendor enterprise TLV from the structures of print-lspping.c', () => {
    const bytes = [...header(1, 2, 0), 0, 5, 0, 4, 0, 0, 0, 9];
    expect(lsppingText(bytes, bytes.length, 1, name)).toContain('Vendor: Cisco (0x0009)');
  });

  it('prints an unsupported version and a short packet like print-lspping.c', () => {
    expect(lsppingText([0, 2, ...new Array<number>(30).fill(0)], 32, 1, name)).toBe('LSP-PING version 2 packet not supported');
    expect(lsppingText([0, 1, 0, 0], 4, 1, name)).toBe('\n\t\t packet is too short');
  });
});
