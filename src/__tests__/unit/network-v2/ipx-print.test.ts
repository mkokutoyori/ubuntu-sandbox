/**
 * print-ipx.c at tcpdump 4.99.4 (Novell IPX: EtherType 0x8137, Ethernet_802.2 with the IPX SAP, and Ethernet_802.3 raw) with the SAP name table of addrtoname.c. One real capture of the tests
 * tree, ipx-invalid-length.pcap (an Ethernet_802.2 frame whose IPX length is 29). The datagram kinds are built from the structures and format strings of print-ipx.c and say so in their
 * names. NetBIOS over IPX is printed as "ipx-netbios N" only: its SMB body belongs to print-smb.c, which is not ported (TODO.md). Kept from the C: an unknown SAP type prints its four hex
 * digits, "IPX " is printed only without -e, and the 802.2 and 802.3 variants announce themselves under -e only. Measured with git stash on TcpdumpFormat.ts, CaptureFrame.ts and
 * WireDecoder.ts: the real frame and the wiring cases fall, the direct printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-ipx-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { ipxText } from '@/network/devices/linux/network/tcpdump/TcpdumpIpx';

const plain = { linkLevel: false, verbose: 0, host: (value: string) => value };
const withLink = { ...plain, linkLevel: true };

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function header(destinationSocket: number, bodyLength: number, declared = 30 + bodyLength): number[] {
  return [0xff, 0xff, declared >> 8, declared & 255, 0, 0, ...word(0x0a0b0c0d), 1, 2, 3, 4, 5, 6, destinationSocket >> 8, destinationSocket & 255,
    ...word(0x01020304), 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff, 0x40, 0x2b];
}

function datagram(destinationSocket: number, body: number[], declared?: number): number[] {
  return [...header(destinationSocket, body.length, declared), ...body];
}

function text(value: string, size: number): number[] {
  return [...Array.from(value).map((character) => character.charCodeAt(0)), ...Array(size - value.length).fill(0)];
}

function print(bytes: number[], context = plain): string {
  return ipxText(bytes, context);
}

const SOURCE = '01020304.aa:bb:cc:dd:ee:ff.402b';
const DESTINATION = '0a0b0c0d.01:02:03:04:05:06';

function frame(etherType: number, body: number[]): number[] {
  return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, etherType >> 8, etherType & 255, ...body];
}

function render(bytes: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const decoded = decodeCapturedBytes(Uint8Array.from(bytes), bytes.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

describe('IPX real capture of tcpdump 4.99.4', () => {
  it('prints the invalid-length frame like the real tool', () => {
    const [vector] = vectors as { hex: string; wireLength?: number; args: string[]; texts: { default: string } }[];
    const bytes = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
    const invocation = parseInvocation(['-n', ...vector.args]);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const decoded = decodeCapturedBytes(Uint8Array.from(bytes), vector.wireLength ?? bytes.length, 'eth0', 'in', new Date(0))!;
    expect(formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '')).toBe(vector.texts.default);
  });
});

describe('IPX datagrams, built from print-ipx.c', () => {
  it('hand-built: the header names source and destination, then the socket', () => {
    expect(print(datagram(0x0451, [1, 2, 3, 4, 5, 6]))).toBe(`IPX ${SOURCE} > ${DESTINATION}.0451: ipx-ncp 6`);
    expect(print(datagram(0x0451, [1, 2, 3, 4, 5, 6]), withLink)).toBe(`${SOURCE} > ${DESTINATION}.0451: ipx-ncp 6`);
  });

  it('hand-built: a declared length below the header is invalid', () => {
    expect(print(datagram(0x0451, [], 12))).toBe(`IPX ${SOURCE} > ${DESTINATION}.0451: [length 12 < 30] (invalid)`);
  });

  it('hand-built: a datagram cut inside the header keeps the text printed so far', () => {
    expect(print(datagram(0x0451, []).slice(0, 20))).toBe('IPX  [|ipx]');
  });

  it('hand-built: the other well-known sockets print their name and length', () => {
    expect(print(datagram(0x0455, [0, 0, 0]))).toContain(': ipx-netbios 3');
    expect(print(datagram(0x0456, [0, 0]))).toContain(': ipx-diags 2');
    expect(print(datagram(0x0553, [0]))).toContain(': ipx-nwlink-dgm 1');
    expect(print(datagram(0x1234, [0, 0, 0, 0]))).toContain(': ipx-#1234 4');
  });

  it('hand-built: a SAP request names the service type', () => {
    expect(print(datagram(0x0452, [0, 1, 0, 4]))).toContain(': ipx-sap-req FileServer');
    expect(print(datagram(0x0452, [0, 3, 0x12, 0x34]))).toContain(': ipx-sap-nearest-req 1234');
  });

  it('hand-built: a SAP response lists each server with its name and address', () => {
    const entry = [0, 4, ...text('SRV1', 48), ...word(0x0000abcd), 1, 2, 3, 4, 5, 6, 4, 5, 0, 1];
    expect(print(datagram(0x0452, [0, 2, ...entry]))).toContain(': ipx-sap-resp FileServer \'SRV1\' addr 0000abcd.01:02:03:04:05:06');
    expect(print(datagram(0x0452, [0, 4, ...entry, ...entry])).split('FileServer').length).toBe(3);
  });

  it('hand-built: a SAP response cut inside a name is invalid after the quote', () => {
    expect(print(datagram(0x0452, [0, 2, 0, 4, ...text('SRV1', 20)]))).toBe(`IPX ${SOURCE} > ${DESTINATION}.0452: ipx-sap-resp FileServer '' (invalid)`);
  });

  it('hand-built: an unknown SAP command prints its number', () => {
    expect(print(datagram(0x0452, [0, 9]))).toContain(': ipx-sap-?9');
  });

  it('hand-built: a RIP request and response list networks as net/hops.ticks', () => {
    expect(print(datagram(0x0453, [0, 1, ...word(0xffffffff), 0, 1, 0, 2]))).toContain(': ipx-rip-req ffffffff/1.2');
    expect(print(datagram(0x0453, [0, 1]))).toContain(': ipx-rip-req');
    expect(print(datagram(0x0453, [0, 2, ...word(7), 0, 1, 0, 2, ...word(8), 0, 3, 0, 4]))).toContain(': ipx-rip-resp 00000007/1.2 00000008/3.4');
    expect(print(datagram(0x0453, [0, 7]))).toContain(': ipx-rip-?7');
  });

  it('hand-built: a RIP entry shorter than eight bytes is invalid', () => {
    expect(print(datagram(0x0453, [0, 2, 1, 2, 3])).endsWith('ipx-rip-resp (invalid)')).toBe(true);
    expect(print(datagram(0x0453, [0, 1, 1, 2, 3])).endsWith('ipx-rip-req (invalid)')).toBe(true);
  });

  it('hand-built: a SAP or RIP body shorter than its command is invalid with the length check', () => {
    expect(print(datagram(0x0452, [0, 1], 31)).endsWith('[length 1 < 2] (invalid)')).toBe(true);
  });
});

describe('IPX through the link layer', () => {
  const body = datagram(0x0451, [1, 2, 3, 4, 5, 6]);

  it('wiring: EtherType 0x8137 is read by the IPX printer', () => {
    expect(render(frame(0x8137, body), [])).toBe(`IPX ${SOURCE} > ${DESTINATION}.0451: ipx-ncp 6`);
    expect(render(frame(0x8137, body), ['-e'])).toBe(
      `00:01:02:03:04:05 > 06:07:08:09:0a:0b, ethertype IPX (0x8137), length ${14 + body.length}: ${SOURCE} > ${DESTINATION}.0451: ipx-ncp 6`.replace('00:01:02:03:04:05 > 06:07:08:09:0a:0b', '06:07:08:09:0a:0b > 00:01:02:03:04:05'),
    );
  });

  it('wiring: Ethernet_802.2 with the IPX SAP is read and named under -e', () => {
    const bytes = frame(body.length + 3, [0xe0, 0xe0, 0x03, ...body]);
    expect(render(bytes, [])).toBe(`IPX ${SOURCE} > ${DESTINATION}.0451: ipx-ncp 6`);
    expect(render(bytes, ['-e'])).toBe(
      `06:07:08:09:0a:0b > 00:01:02:03:04:05, 802.3, length ${body.length + 3}: LLC, dsap IPX (0xe0) Individual, ssap IPX (0xe0) Command, ctrl 0x03: IPX 802.2: ${SOURCE} > ${DESTINATION}.0451: ipx-ncp 6`,
    );
  });

  it('wiring: Ethernet_802.3 raw is read and named under -e', () => {
    const bytes = frame(body.length, body);
    expect(render(bytes, [])).toBe(`IPX ${SOURCE} > ${DESTINATION}.0451: ipx-ncp 6`);
    expect(render(bytes, ['-e'])).toContain(`802.3, length ${body.length}: IPX 802.3: ${SOURCE}`);
  });
});
