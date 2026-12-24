/**
 * print-aodv.c at tcpdump 4.99.4 (RFC 3561, UDP 654, and -T aodv). The tests tree has one capture, hoobr_aodv_extension.pcap: a fuzzed route reply whose declared length runs past the datagram,
 * printed up to the truncation of its extension. The other messages are built from the structures and format strings of print-aodv.c and say so in their names; two behaviours of the C are kept
 * on purpose: the request and reply flag letters are tested against the TYPE byte, not the flags byte, so only the IPv6 draft types (16 and 17, whose bit 0x10 is "destination only") ever print
 * "[D]", and the plain IPv6 reply says "rrep", not "v6 rrep". Measured with git stash on TcpdumpFormat.ts and TcpdumpCli.ts: the real capture and the wiring cases fall, the direct printer cases
 * pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-aodv-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { aodvText } from '@/network/devices/linux/network/tcpdump/TcpdumpAodv';

const same = (address: string): string => address;

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

const ADDRESS_6_A = [0xfe, 0x80, ...Array(13).fill(0), 1];
const ADDRESS_6_B = [0xfe, 0x80, ...Array(13).fill(0), 2];

function print(bytes: number[], isIpv6 = false): string {
  return aodvText(bytes, bytes.length, isIpv6, same);
}

function udpFrame(payload: number[]): number[] {
  const total = 28 + payload.length;
  const ip = [0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2];
  const udp = [0x02, 0x8e, 0x02, 0x8e, (8 + payload.length) >> 8, (8 + payload.length) & 255, 0, 0];
  return [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, ...ip, ...udp, ...payload];
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const decoded = decodeCapturedBytes(Uint8Array.from(frame), frame.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

const REQUEST_4 = [1, 0, 0, 3, ...word(16), 10, 0, 0, 1, ...word(5), 10, 0, 0, 2, ...word(6)];
const REPLY_4 = [2, 0, 8, 2, 10, 0, 0, 1, ...word(5), 10, 0, 0, 2, ...word(1000)];

describe('AODV real capture of tcpdump 4.99.4', () => {
  it('prints hoobr_aodv_extension like the real tool', () => {
    const [vector] = vectors as { hex: string; wireLength?: number; texts: { default: string } }[];
    const frame = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
    const invocation = parseInvocation(['-n']);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
    expect(formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '')).toBe(vector.texts.default);
  });
});

describe('AODV, built from print-aodv.c', () => {
  it('hand-built: an IPv4 route request prints its hop count, id, destination and originator', () => {
    expect(print(REQUEST_4)).toBe(' aodv rreq 24  hops 3 id 0x00000010\n\tdst 10.0.0.1 seq 5 src 10.0.0.2 seq 6');
  });

  it('hand-built: the IPv6 route request says v6 and reads the 16-byte addresses', () => {
    const bytes = [1, 0, 0, 3, ...word(16), ...ADDRESS_6_A, ...word(5), ...ADDRESS_6_B, ...word(6)];
    expect(print(bytes, true)).toBe(' aodv v6 rreq 48  hops 3 id 0x00000010\n\tdst fe80::1 seq 5 src fe80::2 seq 6');
  });

  it('hand-built: the IPv6 draft request puts its sequence numbers before the addresses and tests the type byte for the flag letters', () => {
    const bytes = [16, 0, 0, 3, ...word(16), ...word(5), ...word(6), ...ADDRESS_6_A, ...ADDRESS_6_B];
    expect(print(bytes)).toBe(' aodv rreq 48 [D] hops 3 id 0x00000010\n\tdst fe80::1 seq 5 src fe80::2 seq 6');
  });

  it('hand-built: an IPv4 route reply prints the prefix, the hops and the lifetime', () => {
    expect(print(REPLY_4)).toBe(' aodv rrep 20  prefix 8 hops 2\n\tdst 10.0.0.1 dseq 5 src 10.0.0.2 1000 ms');
  });

  it('hand-built: the plain IPv6 reply says rrep, not v6 rrep', () => {
    const bytes = [2, 0, 64, 1, ...ADDRESS_6_A, ...word(5), ...ADDRESS_6_B, ...word(77)];
    expect(print(bytes, true)).toBe(' aodv rrep 44  prefix 0 hops 1\n\tdst fe80::1 dseq 5 src fe80::2 77 ms');
  });

  it('hand-built: the IPv6 draft reply has its sequence number before the addresses', () => {
    const bytes = [17, 0, 3, 1, ...word(5), ...ADDRESS_6_A, ...ADDRESS_6_B, ...word(77)];
    expect(print(bytes)).toBe(' aodv rrep 44  prefix 3 hops 1\n\tdst fe80::1 dseq 5 src fe80::2 77 ms');
  });

  it('hand-built: a route error lists the unreachable destinations with their sequence numbers', () => {
    const bytes = [3, 0x80, 0, 2, 10, 0, 0, 1, ...word(7), 10, 0, 0, 2, ...word(8)];
    expect(print(bytes)).toBe(' aodv rerr [D] [items 2] [20]: {10.0.0.1}(7) {10.0.0.2}(8)');
  });

  it('hand-built: an IPv6 route error reads 16-byte addresses', () => {
    expect(print([3, 0, 0, 1, ...ADDRESS_6_A, ...word(9)], true)).toBe(' aodv rerr  [items 1] [24]: {fe80::1}(9)');
  });

  it('hand-built: the acknowledgements print only their length, and an unknown type its number', () => {
    expect(print([4, 0])).toBe(' aodv rrep-ack 2');
    expect(print([19, 0])).toBe(' aodv rrep-ack 2');
    expect(print([99, 1, 2, 3, 4])).toBe(' aodv type 99 5');
  });

  it('hand-built: a HELLO extension prints its interval and a short one its bad length', () => {
    const reply = ' aodv rrep 26  prefix 8 hops 2\n\tdst 10.0.0.1 dseq 5 src 10.0.0.2 1000 ms';
    expect(print([...REPLY_4, 1, 6, 0, 0, 3, 232])).toBe(`${reply}\n\text HELLO 1000 ms`);
    expect(print([...REPLY_4, 1, 2, 0, 0, 0, 0])).toBe(`${reply}\n\text HELLO - bad length 2`);
    expect(print([...REPLY_4, 9, 2, 0, 0, 0, 0])).toBe(`${reply}\n\text 9 2`);
  });

  it('hand-built: a message shorter than its structure is truncated after the word aodv', () => {
    expect(print(REQUEST_4.slice(0, 10))).toBe(' aodv [|aodv]');
    expect(print([])).toBe(' [|aodv]');
  });

  it('hand-built: a route error whose list runs past the datagram prints what fits, then truncates', () => {
    expect(print([3, 0, 0, 2, 10, 0, 0, 1, ...word(7)])).toBe(' aodv rerr  [items 2] [12]: {10.0.0.1}(7) [|aodv]');
  });
});

describe('AODV through the UDP layer', () => {
  it('wiring: a datagram to UDP 654 is read by the AODV printer', () => {
    expect(render(udpFrame(REPLY_4), [])).toBe('IP 10.0.0.1.654 > 10.0.0.2.654:  aodv rrep 20  prefix 8 hops 2\n\tdst 10.0.0.1 dseq 5 src 10.0.0.2 1000 ms');
  });

  it('wiring: -T aodv reads a datagram on any port', () => {
    const frame = udpFrame(REPLY_4);
    frame[14 + 20] = 0x27;
    frame[14 + 20 + 2] = 0x28;
    expect(render(frame, ['-T', 'aodv'])).toContain(':  aodv rrep 20  prefix 8 hops 2');
  });
});
