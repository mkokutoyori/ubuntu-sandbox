/**
 * RPKI-to-Router (TCP 323, print-rpki-rtr.c at tcpdump 4.99.4). The only capture in the tests tree, rpki-rtr-oobr.pcap (-v), is a fuzzed TCP segment whose IP header
 * declares a length the wire does not hold (the TODO.md entry "un paquet dont la longueur ECRITE depasse la longueur du fil"); it is compared on the printer's own line,
 * `RPKI-RTRv171 (unknown)`. The other cases are built from the C structures and the format strings, and say so in their names. Measured with git stash on
 * TcpdumpTextProtocols.ts alone: the wiring cases fall before it.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-rpki-rtr-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { rpkiRtrText } from '@/network/devices/linux/network/tcpdump/TcpdumpRpkiRtr';

const host = (address: string): string => address;

function tcpFrame(payload: number[]): number[] {
  const total = 40 + payload.length;
  const ip = [0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, 6, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2];
  const tcp = [0x13, 0xc4, 0x01, 0x43, 0, 0, 0, 1, 0, 0, 0, 1, 0x50, 0x18, 0xff, 0xff, 0, 0, 0, 0];
  return [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, ...ip, ...tcp, ...payload];
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const bytes = Uint8Array.from(frame);
  const decoded = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

describe('RPKI-RTR, from the C of tcpdump 4.99.4 and its fuzzed capture', () => {
  it('prints the unknown-version line of rpki-rtr-oobr like the real tool', () => {
    const [vector] = vectors as { hex: string; texts: { verbose: string } }[];
    const bytes = Uint8Array.from((vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
    const invocation = parseInvocation(['-n', '-v']);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const frame = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
    const actual = formatFrame(frame, invocation.options, new TcpdumpRenderState());
    expect(actual.split('\n').slice(-1)[0]).toBe(vector.texts.verbose.split('\n').slice(-1)[0]);
  });

  it('hand-built from print-rpki-rtr.c: a Reset Query prints its type and length', () => {
    expect(rpkiRtrText([0, 2, 0, 0, 0, 0, 0, 8], 8, 1, host)).toBe('\n\tRPKI-RTRv0, Reset Query PDU (2), length: 8');
  });

  it('hand-built from print-rpki-rtr.c: a Serial Notify prints the session and the serial number', () => {
    expect(rpkiRtrText([0, 0, 0x12, 0x34, 0, 0, 0, 12, 0, 0, 0, 5], 12, 1, host)).toBe(
      '\n\tRPKI-RTRv0, Serial Notify PDU (0), length: 12\n\t  Session ID: 0x1234, Serial: 5',
    );
  });

  it('hand-built from print-rpki-rtr.c: an IPv4 Prefix prints prefix, lengths, origin AS and flags', () => {
    const bytes = [0, 4, 0, 0, 0, 0, 0, 20, 1, 24, 24, 0, 10, 1, 2, 0, 0, 0, 0xfc, 0x00];
    expect(rpkiRtrText(bytes, 20, 1, host)).toBe('\n\tRPKI-RTRv0, IPV4 Prefix PDU (4), length: 20\n\t  IPv4 Prefix 10.1.2.0/24-24, origin-as 64512, flags 0x01');
  });

  it('hand-built from print-rpki-rtr.c: a length that does not match the type is invalid', () => {
    expect(rpkiRtrText([0, 2, 0, 0, 0, 0, 0, 9, 0], 9, 1, host)).toBe('\n\tRPKI-RTRv0, Reset Query PDU (2), length: 9 (invalid)');
  });

  it('wiring: without -v a segment on TCP 323 only names the protocol', () => {
    expect(render(tcpFrame([0, 2, 0, 0, 0, 0, 0, 8]), [])).toContain('length 8, RPKI-RTR');
  });

  it('wiring: with -v the PDUs follow the segment line', () => {
    expect(render(tcpFrame([0, 2, 0, 0, 0, 0, 0, 8]), ['-v'])).toContain('\n\tRPKI-RTRv0, Reset Query PDU (2), length: 8');
  });
});
