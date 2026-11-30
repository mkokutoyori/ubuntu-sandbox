/**
 * print-wb.c at tcpdump 4.99.4 (the MBone whiteboard, UDP destination port 4567 and -T wb). The tests tree has wb-oobr.pcap (-v, three datagrams to port 4567 inside a PPP-in-HDLC capture,
 * link types 9, 50 or 166, which this capture reader does not decode yet: TODO.md) and one datagram of rsvp_uni-oobr-3.pcap, a fuzzed packet of unknown type 29 printed " wb-29! (invalid)",
 * read here. The packet kinds are built from the structures and format strings of print-wb.c and say so in their names. Two behaviours of the C are kept on purpose: the page-state loop of a
 * page reply reads the identifier count from the FIRST byte of its 16-bit field, and only a datagram whose DESTINATION port is 4567 is a whiteboard packet (the source port does not count).
 * Measured with git stash on TcpdumpFormat.ts and TcpdumpCli.ts: the real datagram and the wiring cases fall, the direct printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-wb-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { wbText } from '@/network/devices/linux/network/tcpdump/TcpdumpWb';

const same = (address: string): string => address;

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function packet(type: number, body: number[], flags = 0): number[] {
  return [...word(1), ...word(2), 0, 2, type, flags, ...body];
}

const SITE_A = [10, 0, 0, 1];
const SITE_B = [10, 0, 0, 2];
const SITE_C = [10, 0, 0, 3];
const DOP_PAGE = [...SITE_A, ...word(3), ...word(5), ...word(6)];

function operation(type: number, timestamp = 0, bodyLength = 0): number[] {
  return [...word(timestamp), (bodyLength >> 8) & 255, bodyLength & 255, 0, type, ...Array(Math.ceil(bodyLength / 4) * 4).fill(0)];
}

function print(bytes: number[], verbose = 0): string {
  return wbText(bytes, bytes.length, verbose, same);
}

function udpFrame(sourcePort: number, destinationPort: number, payload: number[]): number[] {
  const total = 28 + payload.length;
  const ip = [0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2];
  const udp = [sourcePort >> 8, sourcePort & 255, destinationPort >> 8, destinationPort & 255, (8 + payload.length) >> 8, (8 + payload.length) & 255, 0, 0];
  return [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, ...ip, ...udp, ...payload];
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const decoded = decodeCapturedBytes(Uint8Array.from(frame), frame.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

describe('Whiteboard real datagram of tcpdump 4.99.4', () => {
  it('prints the unknown-type datagram of rsvp_uni-oobr-3 like the real tool', () => {
    const [vector] = vectors as { hex: string; wireLength?: number; args: string[]; texts: { default: string } }[];
    const frame = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
    const invocation = parseInvocation(['-n', ...vector.args]);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
    expect(formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '')).toBe(vector.texts.default);
  });
});

describe('Whiteboard, built from print-wb.c', () => {
  it('hand-built: a kill message, with and without the user flag', () => {
    expect(print(packet(4, []))).toBe(' wb-kill');
    expect(print(packet(4, [], 1))).toBe('* wb-kill');
  });

  it('hand-built: a drawing operation names its page and its sequence range', () => {
    expect(print(packet(0, DOP_PAGE))).toBe(' wb-dop: 10.0.0.1:3<5:6>');
  });

  it('hand-built: at -v the operations of the range are listed by name', () => {
    expect(print(packet(0, [...DOP_PAGE, ...operation(2), ...operation(3)]), 1)).toBe(' wb-dop: 10.0.0.1:3<5:6> < RECT LINE >');
  });

  it('hand-built: an unknown operation type is named with its number', () => {
    expect(print(packet(0, [...DOP_PAGE, ...operation(77), ...operation(9)]), 1)).toBe(' wb-dop: 10.0.0.1:3<5:6> < dop-77! STR >');
  });

  it('hand-built: operations of different length are skipped by their rounded size', () => {
    expect(print(packet(0, [...DOP_PAGE, ...operation(8, 0, 5), ...operation(7)]), 1)).toBe(' wb-dop: 10.0.0.1:3<5:6> < CHAR ELL >');
  });

  it('hand-built: a SKIP operation jumps the sequence number and prints the distance', () => {
    const page = [...SITE_A, ...word(3), ...word(5), ...word(9)];
    expect(print(packet(0, [...page, ...operation(14, 8), ...operation(2)]), 1)).toBe(' wb-dop: 10.0.0.1:3<5:9> < SKIP4 RECT >');
  });

  it('hand-built: a HOLE that points outside the range is marked [|] and ends the list when it points backwards', () => {
    const page = [...SITE_A, ...word(3), ...word(5), ...word(9)];
    expect(print(packet(0, [...page, ...operation(15, 2)]), 1)).toBe(' wb-dop: 10.0.0.1:3<5:9> < HOLE4294967294[|]');
  });

  it('hand-built: a repair request names the source, the page and the range', () => {
    expect(print(packet(2, [...SITE_B, ...SITE_A, ...word(3), ...word(5), ...word(6)]))).toBe(' wb-rreq: please repair 10.0.0.2 10.0.0.1:3<5:6>');
  });

  it('hand-built: a repair reply names the original site and the range', () => {
    expect(print(packet(3, [...SITE_B, ...DOP_PAGE]))).toBe(' wb-rrep: for 10.0.0.2 10.0.0.1:3<5:6>');
  });

  it('hand-built: a page request names the lowest sequence number and the page', () => {
    expect(print(packet(5, [...SITE_A, ...word(3), ...word(7), ...word(8)]))).toBe(' wb-preq: need 7/10.0.0.1:3');
  });

  it('hand-built: a page reply lists each page state with the identifiers announced by the first byte of its count', () => {
    const state = (countBytes: number[]): number[] => [...word(2), ...SITE_A, ...word(3), ...countBytes, 0, 0, ...SITE_B, ...word(4)];
    expect(print(packet(7, [...word(1), ...state([1, 0])]))).toBe(' wb-prep: 2/10.0.0.1:3<10.0.0.2:4>');
    expect(print(packet(7, [...word(1), ...word(2), ...SITE_A, ...word(3), 0, 1, 0, 0]))).toBe(' wb-prep: 2/10.0.0.1:3>');
  });

  it('hand-built: an announcement lists its page, the maximum page, the identifiers and the site name', () => {
    const body = [...word(9), ...SITE_B, ...word(4), ...word(1), ...SITE_A, ...word(3), 0, 1, 0, 0, ...SITE_C, ...word(5), 0x73, 0x69, 0x74, 0x65, 0];
    expect(print(packet(1, body))).toBe(' wb-id: 1/10.0.0.1:3 (max 9/10.0.0.2:4) <10.0.0.3:5> "site"');
  });

  it('hand-built: an unknown packet type is flagged and invalid', () => {
    expect(print(packet(29, []))).toBe(' wb-29! (invalid)');
  });

  it('hand-built: a datagram shorter than the header is invalid', () => {
    expect(print([1, 2, 3])).toBe(' (invalid)');
  });

  it('hand-built: a body shorter than its structure is invalid after its name', () => {
    expect(print(packet(2, [1, 2, 3]))).toBe(' wb-rreq: (invalid)');
  });

  it('hand-built: a datagram cut by the capture is truncated after the name', () => {
    const bytes = packet(2, [...SITE_B, ...SITE_A, ...word(3), ...word(5), ...word(6)]);
    expect(wbText(bytes.slice(0, 20), bytes.length, 0, same)).toBe(' wb-rreq: [|wb]');
  });
});

describe('Whiteboard through the UDP layer', () => {
  it('wiring: a datagram to UDP 4567 is read by the whiteboard printer', () => {
    expect(render(udpFrame(3503, 4567, packet(4, [], 1)), [])).toBe('IP 10.0.0.1.3503 > 10.0.0.2.4567: * wb-kill');
  });

  it('wiring: the source port alone does not make a whiteboard packet', () => {
    expect(render(udpFrame(4567, 6000, packet(4, [])), [])).toBe('IP 10.0.0.1.4567 > 10.0.0.2.6000: UDP, length 12');
  });

  it('wiring: -T wb reads a datagram on any port', () => {
    expect(render(udpFrame(1000, 2000, packet(4, [])), ['-T', 'wb'])).toBe('IP 10.0.0.1.1000 > 10.0.0.2.2000:  wb-kill');
  });
});
