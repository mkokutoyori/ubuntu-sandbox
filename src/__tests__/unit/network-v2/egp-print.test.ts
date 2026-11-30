/**
 * print-egp.c at tcpdump 4.99.4 (IP protocol 8, RFC 904). The tests tree has no EGP capture, so every case is built from the structures and format strings of print-egp.c and says so. One
 * behaviour is read from the source rather than from a capture: egpnr_print() classifies the source network with IN_CLASSA/B/C of glibc, which test a HOST-order word, on addresses that
 * GET_IPV4_TO_NETWORK_ORDER and ipaddr_string() leave in NETWORK order, so on a little-endian machine the class comes from the LAST byte of the address and the gateways and networks it
 * prints have their bytes reversed; the port reproduces the little-endian build and the expectations below carry that reading (no capture can confirm it).
 * Measured with git stash on TcpdumpFormat.ts: the three wiring cases fall, the direct printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { egpText } from '@/network/devices/linux/network/tcpdump/TcpdumpEgp';

const same = (address: string): string => address;

function egp(type: number, code: number, status: number, words: { b10?: number; b11?: number; net?: number[] } = {}, extra: number[] = []): number[] {
  return [2, type, code, status, 0, 0, 0, 100, 0, 7, words.b10 ?? 0, words.b11 ?? 0, ...(words.net ?? [0, 0, 0, 0]), ...extra];
}

function print(bytes: number[], verbose = 1): string {
  return egpText(bytes, bytes.length, verbose, same);
}

function frameOf(payload: number[]): number[] {
  const total = 20 + payload.length;
  const ip = [0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, 8, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2];
  return [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, ...ip, ...payload];
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const decoded = decodeCapturedBytes(Uint8Array.from(frame), frame.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

describe('EGP, from print-egp.c', () => {
  it('hand-built: without -v the version, the AS, the sequence and the length are printed', () => {
    expect(print(egp(3, 0, 1), 0)).toBe('EGPv2, AS 100, seq 7, length 16');
  });

  it('hand-built: an acquire request names the mode and the hello and poll intervals', () => {
    expect(print(egp(3, 0, 1, { b11: 30, net: [0, 120, 0, 0] }))).toBe('EGPv2, length 16 acquire request active_mode hello:30 poll:120');
  });

  it('hand-built: an acquire refusal names the reason without a space before an unknown status', () => {
    expect(print(egp(3, 2, 5))).toBe('EGPv2, length 16 acquire refuse going_down');
    expect(print(egp(3, 3, 9))).toBe('EGPv2, length 16 acquire cease[status 9]');
    expect(print(egp(3, 1, 9))).toBe('EGPv2, length 16 acquire confirm [status 9] hello:0 poll:0');
    expect(print(egp(3, 7, 0))).toBe('EGPv2, length 16 acquire[code 7]');
  });

  it('hand-built: a neighbour reachability message names the code and the state', () => {
    expect(print(egp(5, 0, 1))).toBe('EGPv2, length 16 hello state:up');
    expect(print(egp(5, 1, 5))).toBe('EGPv2, length 16 i-h-u [status 5]');
    expect(print(egp(5, 9, 1))).toBe('EGPv2, length 16[reach code 9]');
  });

  it('hand-built: a poll names the state and the source network', () => {
    expect(print(egp(2, 0, 2, { net: [10, 1, 2, 3] }))).toBe('EGPv2, length 16 poll state:down net:10.1.2.3');
  });

  it('hand-built: an error names the state and the reason', () => {
    expect(print(egp(8, 0, 1, { b11: 4 }))).toBe('EGPv2, length 16 error state:up excessive_polling_rate');
    expect(print(egp(8, 0, 9, { b11: 9 }))).toBe('EGPv2, length 16 error [status 9] [reason 9]');
  });

  it('hand-built: another version and another type are named in brackets', () => {
    expect(print([3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toBe('EGPv3, length 16[version 3]');
    expect(print(egp(99, 0, 0))).toBe('EGPv2, length 16[type 99]');
  });

  it('hand-built: an unsolicited update prints the gateway counts', () => {
    expect(print(egp(1, 0, 0x81, { b10: 0, b11: 0, net: [10, 1, 2, 3] }))).toBe('EGPv2, length 16 update unsolicited state:up 10.1.2.3 int 0 ext 0');
  });

  it('hand-built: an update walks its gateways and networks, with the bytes of the little-endian build', () => {
    const records = [1, 2, 3, 1, 5, 1, 10];
    expect(print(egp(1, 0, 1, { b10: 1, net: [10, 0, 0, 0] }, records))).toBe('EGPv2, length 23 update state:up 10.0.0.0 int 1 ext 0 int 3.2.1.0 (d5: 0.0.0.10)');
  });

  it('hand-built: a class B gateway network is read with two bytes', () => {
    const records = [1, 2, 3, 1, 5, 1, 0x81, 0x02];
    expect(print(egp(1, 0, 1, { b11: 1, net: [10, 0, 0, 0] }, records))).toBe('EGPv2, length 24 update state:up 10.0.0.0 int 0 ext 1 ext 3.2.1.0 (d5: 0.0.2.129)');
  });

  it('hand-built: gateway records cut short are truncated after what was printed', () => {
    expect(print(egp(1, 0, 1, { b10: 1, net: [10, 0, 0, 0] }, [1, 2]))).toBe('EGPv2, length 18 update state:up 10.0.0.0 int 1 ext 0 [|egp]');
    expect(print(egp(1, 0, 1, { b10: 1, net: [10, 0, 0, 0] }, [1, 2, 3, 1, 5]))).toBe('EGPv2, length 21 update state:up 10.0.0.0 int 1 ext 0 int 3.2.1.0 ( [|egp]');
  });

  it('hand-built: a header cut short is truncated', () => {
    expect(print([2, 3, 0, 0, 0, 0], 0)).toBe(' [|egp]');
    expect(print([2, 3, 0, 0, 0, 0])).toBe(' [|egp]');
  });
});

describe('EGP through the IP layer', () => {
  it('wiring: protocol 8 prints the AS and the sequence without -v', () => {
    expect(render(frameOf(egp(3, 0, 1)), [])).toBe('IP 10.0.0.1 > 10.0.0.2: EGPv2, AS 100, seq 7, length 16');
  });

  it('wiring: with -v the packet is decoded after the addresses', () => {
    expect(render(frameOf(egp(5, 0, 1)), ['-v']).split('\n')[1]).toBe('    10.0.0.1 > 10.0.0.2: EGPv2, length 16 hello state:up');
  });

  it('wiring: the same message over IPv6 next header 8 is read the same way', () => {
    const ip6 = [0x60, 0, 0, 0, 0, 16, 8, 64, ...Array(15).fill(0), 1, ...Array(15).fill(0), 2];
    const frame = [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x86, 0xdd, ...ip6, ...egp(5, 0, 1)];
    expect(render(frame, [])).toContain('EGPv2, AS 100, seq 7, length 16');
  });
});
