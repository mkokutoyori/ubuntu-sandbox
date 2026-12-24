/**
 * print-lwres.c at tcpdump 4.99.4 (BIND9 lightweight resolver, UDP 921). The tests tree has one capture, lwres_with_extra.pcap (a fuzzed IPv6 datagram whose length field disagrees with the
 * datagram), compared on its whole line. The opcodes it does not reach are built from the structures and format strings of print-lwres.c and say so in their names; the C itself marks
 * getrdatabyname "no trace, not tested". Measured with git stash on TcpdumpFormat.ts and TcpdumpDomain.ts: 3 of 19 fall (the real capture, the wiring case, and the CHAOS class that needs the DNS_CLASS_NAMES export); the other 16 call the printer directly and pass either way.
 * The real capture also pins the datagram length: the C takes it from the IPv6 payload length (428), not from the UDP length field (10487), which datagramDataLength now reads from the written IP header.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-lwres-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { lwresText } from '@/network/devices/linux/network/tcpdump/TcpdumpLwres';

const same = (address: string): string => address;

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function half(value: number): number[] {
  return [(value >> 8) & 255, value & 255];
}

function text(value: string, terminator = 0): number[] {
  return [...Array.from(value).map((character) => character.charCodeAt(0)), terminator];
}

function lwres(opcode: number, body: number[], options: { flags?: number; version?: number; length?: number } = {}): number[] {
  const total = 28 + body.length;
  return [...word(options.length ?? total), ...half(options.version ?? 0), ...half(options.flags ?? 0), ...word(5), ...word(opcode), ...word(0), ...word(0), ...half(0), ...half(0), ...body];
}

function print(bytes: number[], verbose = 0): string {
  return lwresText(bytes, bytes.length, verbose, same);
}

const NAME_ABC = [...half(3), ...text('abc')];

function udpFrame(payload: number[]): number[] {
  const total = 28 + payload.length;
  const ip = [0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2];
  const udp = [0x03, 0x03, 0x03, 0x99, (8 + payload.length) >> 8, (8 + payload.length) & 255, 0, 0];
  return [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, ...ip, ...udp, ...payload];
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const decoded = decodeCapturedBytes(Uint8Array.from(frame), frame.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

describe('lwres real capture of tcpdump 4.99.4', () => {
  it('prints lwres_with_extra like the real tool', () => {
    const [vector] = vectors as { hex: string; wireLength?: number; texts: { default: string } }[];
    const frame = bytesOf(vector.hex);
    const invocation = parseInvocation(['-n']);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
    expect(formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '')).toBe(vector.texts.default);
  });
});

describe('lwres, built from print-lwres.c', () => {
  it('hand-built: a noop query is marked with a question mark and nothing follows', () => {
    expect(print(lwres(0, []))).toBe(' lwres noop?');
  });

  it('hand-built: a noop response with more data than the header announces "[extra]"', () => {
    expect(print(lwres(0, [1, 2, 3, 4], { flags: 1 }))).toBe(' lwres noop[extra]');
  });

  it('hand-built: the verbosity levels add the version, the serial and result, then the authentication fields', () => {
    expect(print(lwres(0, []), 1)).toBe(' lwres v0 noop?');
    expect(print(lwres(0, []), 2)).toBe(' lwres v0 noop? (serial:0x5 result:0x0 recvlen:0)');
    expect(print(lwres(0, []), 3)).toBe(' lwres v0 noop? (serial:0x5 result:0x0 recvlen:0 authtype:0x0 authlen:0)');
  });

  it('hand-built: an opcode without a name prints its number and the packet is not scanned for extra bytes', () => {
    expect(print(lwres(0x99, [1, 2, 3, 4]))).toBe(' lwres #0x99?');
  });

  it('hand-built: packet flags other than the response bit are printed in hexadecimal', () => {
    expect(print(lwres(0, [], { flags: 3 }))).toBe(' lwres noop[0x3]');
  });

  it('hand-built: another version is named and the body is not read', () => {
    expect(print(lwres(0x10001, [1, 2, 3, 4], { version: 1 }))).toBe(' lwres v1');
  });

  it('hand-built: a length field that disagrees with the datagram is reported with both values', () => {
    expect(print(lwres(0, [], { length: 100 }))).toBe(' lwres noop? [len: 100 != 28][extra]');
  });

  it('hand-built: a getaddrsbyname query names the address families asked for and the name', () => {
    const body = [...word(0), ...word(3), ...NAME_ABC];
    expect(print(lwres(0x10001, body))).toBe(' lwres getaddrsbyname? IPv4/6 abc');
    expect(print(lwres(0x10001, [...word(0), ...word(6), ...NAME_ABC]))).toBe(' lwres getaddrsbyname? IPv6[0x6] abc');
    expect(print(lwres(0x10001, [...word(7), ...word(1), ...NAME_ABC]), 3)).toBe(' lwres v0 getaddrsbyname? (serial:0x5 result:0x0 recvlen:0 authtype:0x0 authlen:0) flags:0x7 IPv4 abc');
  });

  it('hand-built: a name that is not NUL-terminated is flagged', () => {
    const body = [...word(0), ...word(1), ...half(3), ...text('abc', 0x58)];
    expect(print(lwres(0x10001, body))).toBe(' lwres getaddrsbyname? IPv4 abc (not NUL-terminated!)');
  });

  it('hand-built: a getaddrsbyname response prints counts, real name, aliases and addresses', () => {
    const body = [...word(0), ...half(1), ...half(1), ...half(3), ...text('abc'), ...half(2), ...text('zz'), ...word(1), ...half(4), 10, 0, 0, 1];
    expect(print(lwres(0x10001, body, { flags: 1 }))).toBe(' lwres getaddrsbyname 1/1 abc zz 10.0.0.1');
  });

  it('hand-built: an address of an unknown family is printed as family and hexadecimal bytes', () => {
    const body = [...word(0), ...half(0), ...half(1), ...half(3), ...text('abc'), ...word(9), ...half(2), 0xde, 0xad];
    expect(print(lwres(0x10001, body, { flags: 1 }))).toBe(' lwres getaddrsbyname 0/1 abc 9/dead');
  });

  it('hand-built: a getnamebyaddr query prints the address and an address too short is invalid', () => {
    expect(print(lwres(0x10002, [...word(0), ...word(1), ...half(4), 192, 0, 2, 1]))).toBe(' lwres getnamebyaddr? 192.0.2.1');
    expect(print(lwres(0x10002, [...word(0), ...word(1), ...half(2), 192, 0]))).toBe(' lwres getnamebyaddr? (invalid)');
  });

  it('hand-built: a getnamebyaddr response prints the alias count and the real name', () => {
    expect(print(lwres(0x10002, [...word(0), ...half(0), ...half(4), ...text('host')], { flags: 1 }))).toBe(' lwres getnamebyaddr 0 host');
  });

  it('hand-built: a getrdatabyname query names the type and hides the class IN', () => {
    expect(print(lwres(0x10003, [...word(0), ...half(1), ...half(1), ...NAME_ABC]))).toBe(' lwres getrdatabyname? A abc');
    expect(print(lwres(0x10003, [...word(0), ...half(3), ...half(16), ...NAME_ABC]))).toBe(' lwres getrdatabyname? TXT CHAOS abc');
    expect(print(lwres(0x10003, [...word(0), ...half(1), ...half(1000), ...NAME_ABC]))).toBe(' lwres getrdatabyname? Type1000 abc');
  });

  it('hand-built: a getrdatabyname response prints the TTL, the counts, the name and the data in hexadecimal', () => {
    const body = [...word(0), ...half(1), ...half(1), ...word(3600), ...half(1), ...half(0), ...half(2), ...text('ab'), ...half(2), 0xde, 0xad];
    expect(print(lwres(0x10003, body, { flags: 1 }))).toBe(' lwres getrdatabyname A TTL 1h 1/0 abdead');
  });

  it('hand-built: a header cut short is truncated', () => {
    expect(print(lwres(0, []).slice(0, 20))).toBe(' [|lwres]');
  });

  it('hand-built: a name cut by the end of the capture is truncated after what was printed', () => {
    const bytes = lwres(0x10001, [...word(0), ...word(1), ...NAME_ABC]);
    expect(lwresText(bytes.slice(0, 40), bytes.length, 0, same)).toBe(' lwres getaddrsbyname? IPv4 ab [|lwres]');
  });
});

describe('lwres through the UDP layer', () => {
  it('wiring: a datagram to UDP 921 is read by the lwres printer', () => {
    expect(render(udpFrame(lwres(0, [])), [])).toBe('IP 10.0.0.1.771 > 10.0.0.2.921:  lwres noop?');
  });
});
