/**
 * MPLS against tests/mpls-traceroute.pcap of the tcpdump 4.99.4 source tree (a traceroute through an LSP, 18 frames) with the printed
 * text of tests/mpls-traceroute.out and tests/mpls-traceroute-v.out. The capture is PPP-framed (link type 9): scripts/tcpdump/extract_ppp_vectors.py
 * swaps the 4-byte PPP header for an Ethernet one carrying the matching ethertype, which changes nothing the MPLS printer reads (the
 * label stack and the datagram it carries). Those 18 frames in both verbosities are the authority for print-mpls.c; the reading of a
 * label stack out of captured bytes (WireDecoder) and its writing (CaptureFrame) meet in the same cases.
 *
 * The ICMP Multi-Part extension of the time-exceeded frames (RFC 4884, print-icmp.c) is not ported: the cases compare up to it, and TODO.md records it.
 *
 * Before the change a frame with ethertype 0x8847 was not decoded and printed as an unknown ethertype: the cases that carry a label fall
 * (the witness, the unlabelled frames of the same capture, passes either way and proves the extraction sound).
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-mpls-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

interface Vector { hex: string; texts: { plain: string; verbose: string } }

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

describe('MPLS against a real capture', () => {
  const real = vectors as Vector[];

  it('witness: the capture holds both labelled and unlabelled frames', () => {
    expect(real).toHaveLength(18);
    expect(real.filter((vector) => vector.texts.plain.startsWith('MPLS')).length).toBeGreaterThan(0);
    expect(real.filter((vector) => vector.texts.plain.startsWith('IP')).length).toBeGreaterThan(0);
  });

  it('prints the 18 frames like tcpdump -n', () => {
    real.forEach((vector, index) => expect(render(vector, []), `frame ${index + 1}`).toBe(vector.texts.plain));
  });

  it('prints the 18 frames like tcpdump -n -v, up to the ICMP Multi-Part extension that the ICMP printer does not read yet', () => {
    const marker = '\n\tICMP Multi-Part extension';
    real.forEach((vector, index) => {
      const expected = vector.texts.verbose;
      const cut = expected.indexOf(marker);
      expect(render(vector, ['-v']), `frame ${index + 1}`).toBe(cut < 0 ? expected : expected.slice(0, cut));
    });
    expect(real.filter((vector) => vector.texts.verbose.includes(marker)).length).toBeGreaterThan(0);
  });
});
