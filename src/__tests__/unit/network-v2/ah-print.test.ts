/**
 * AH (IP protocol 51, print-ah.c at tcpdump 4.99.4) and its hand-off to the printer of the next header (print-ip-demux.c, the `goto again` of IPPROTO_AH). The tests
 * directory of that tree holds no AH capture, so every case is built from the C structures and the format strings of ah_print, and says so in its name: this file is
 * a transcription check, not a comparison with the real tool, and TODO.md says the same.
 */
import { describe, expect, it } from 'vitest';
import { ahPrint } from '@/network/devices/linux/network/tcpdump/TcpdumpAh';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

function ipv4Frame(protocol: number, payload: number[]): number[] {
  const total = 20 + payload.length;
  return [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, 0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, protocol, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, ...payload];
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const bytes = Uint8Array.from(frame);
  const decoded = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

const ahHeader = (next: number, icv: number[]): number[] => [next, 4, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2, ...icv];
const icmpEcho = [8, 0, 0xf7, 0xfe, 0, 1, 0, 1];

describe('AH, built from the C of tcpdump 4.99.4', () => {
  it('hand-built from print-ah.c: the header prints its SPI, sequence number and integrity check value', () => {
    const header = ahHeader(1, [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66]);
    expect(ahPrint(header, 0)).toEqual({ text: 'AH(spi=0x00000100,seq=0x2,icv=0xaabbccddeeff112233445566): ', advance: 24, next: 1 });
  });

  it('hand-built from print-ah.c: -v adds the length field and a non-zero reserved field is flagged', () => {
    const header = ahHeader(1, new Array(12).fill(0));
    header[3] = 5;
    expect(ahPrint(header, 1).text).toBe('AH(length=4(24-bytes),reserved=0x5[MustBeZero],spi=0x00000100,seq=0x2,icv=0x000000000000000000000000): ');
  });

  it('hand-built from print-ah.c: a header cut inside its integrity check value ends with the truncation mark', () => {
    expect(ahPrint(ahHeader(1, [1, 2, 3]), 0).text).toBe('AH(spi=0x00000100,seq=0x2,icv=0x010203 [|ah]');
  });

  it('wiring: an ICMP echo request behind an AH header is printed by the ICMP printer after the AH text', () => {
    const frame = ipv4Frame(51, [...ahHeader(1, new Array(12).fill(0)), ...icmpEcho]);
    expect(render(frame, [])).toBe('IP 10.0.0.1 > 10.0.0.2: AH(spi=0x00000100,seq=0x2,icv=0x000000000000000000000000): ICMP echo request, id 1, seq 1, length 8');
  });
});
