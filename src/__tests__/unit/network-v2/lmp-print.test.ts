/**
 * print-lmp.c at tcpdump 4.99.4 (Link Management Protocol, RFC 4204, UDP 701 and -T lmp). Real captures of the tests tree: lmp.pcap (-T lmp: eighteen messages of every type, printed
 * without options), lmpv1_busyloop.pcap (-vvv -e) and lmp-lmp_print_data_link_subobjs-oobr.pcap (-v, two fuzzed datagrams), twenty-one datagrams in all. The objects they do not reach at -v
 * are built from the structures and format strings of print-lmp.c and say so in their names; one bug of the C is kept: the transport mechanism tests "& 8000" in decimal, not 0x8000.
 * Measured with git stash on TcpdumpFormat.ts and TcpdumpCli.ts: the twenty-one real datagrams fall (the module is not reached), the direct printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-lmp-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { lmpText } from '@/network/devices/linux/network/tcpdump/TcpdumpLmp';

const same = (address: string): string => address;

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function half(value: number): number[] {
  return [(value >> 8) & 255, value & 255];
}

function float(value: number): number[] {
  const view = new DataView(new ArrayBuffer(4));
  view.setFloat32(0, value);
  return [view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3)];
}

function object(classNumber: number, ctype: number, body: number[]): number[] {
  return [ctype, classNumber, ...half(4 + body.length), ...body];
}

function message(type: number, objects: number[][], flags = 0, version = 1): number[] {
  const body = objects.flat();
  return [version << 4, 0, flags, type, ...half(8 + body.length), 0, 0, ...body];
}

function print(bytes: number[], verbose = 1): string {
  return lmpText(bytes, bytes.length, verbose, same);
}

describe('LMP real captures of tcpdump 4.99.4', () => {
  const real = vectors as { capture: string; hex: string; wireLength?: number; args: string[]; texts: { default: string } }[];

  it('has twenty-one datagrams', () => {
    expect(real.length).toBe(21);
  });

  for (const [index, vector] of real.entries()) {
    it(`prints ${vector.capture} (${index + 1}) like the real tool`, () => {
      const frame = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
      const invocation = parseInvocation(['-n', ...vector.args]);
      if (invocation.kind !== 'capture') throw new Error('options refused');
      const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
      expect(formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '')).toBe(vector.texts.default);
    });
  }
});

describe('LMP objects, built from print-lmp.c', () => {
  const HEADER = (type: string, length: number): string => `\n\tLMPv1, msg-type: ${type}, Flags: [none], length: ${length}`;

  it('hand-built: without -v only the message type and the length are printed', () => {
    expect(print(message(4, []), 0)).toBe('LMPv1 Hello Message, length: 8');
    expect(print(message(99, []), 0)).toBe('LMPv1 unknown (99) Message, length: 8');
  });

  it('hand-built: another version is not supported', () => {
    expect(print(message(4, [], 0, 2))).toBe('LMP version 2 packet not supported');
  });

  it('hand-built: the header flags are named', () => {
    expect(print(message(4, [], 3))).toBe('\n\tLMPv1, msg-type: Hello, Flags: [Control Channel Down, LMP restart], length: 8');
  });

  it('hand-built: a Configuration object prints the hello and dead intervals', () => {
    expect(print(message(1, [object(6, 0x81, [...half(5), ...half(15)])]))).toBe(
      `${HEADER('Config', 16)}\n\t  Configuration Object (6), Class-Type: 1 (1) Flags: [negotiable], length: 8\n\t    Hello Interval: 5\n\t    Hello Dead Interval: 15`,
    );
  });

  it('hand-built: a Hello object prints the sequence numbers and a non-negotiable flag', () => {
    expect(print(message(4, [object(7, 1, [...word(1), ...word(2)])]))).toContain('Hello Object (7), Class-Type: 1 (1) Flags: [non-negotiable], length: 12\n\t    Tx Seq: 1, Rx Seq: 2');
  });

  it('hand-built: node, control channel and message identifiers print their value and its hexadecimal form', () => {
    expect(print(message(1, [object(2, 1, [10, 0, 0, 1])]))).toContain('Node ID Object (2), Class-Type: Local (1) Flags: [non-negotiable], length: 8\n\t    Node ID: 10.0.0.1 (0x0a000001)');
    expect(print(message(1, [object(1, 2, word(258))]))).toContain('Class-Type: Remote (2)');
    expect(print(message(1, [object(1, 1, word(258))]))).toContain('\n\t    Control Channel ID: 258 (0x00000102)');
    expect(print(message(1, [object(5, 2, word(7))]))).toContain('\n\t    Message ID Ack: 7 (0x00000007)');
  });

  it('hand-built: an object of the wrong size is flagged on its header line', () => {
    expect(print(message(1, [object(1, 1, [...word(1), ...word(2)])]))).toContain('length: 12 (not correct for object)');
  });

  it('hand-built: an object shorter than its header or not a multiple of four stops the print', () => {
    expect(print([0x10, 0, 0, 1, 0, 12, 0, 0, 1, 1, 0, 2])).toContain('length: 2 (too short)');
    const odd = message(1, [object(1, 1, word(1))]);
    odd[8 + 3] = 6;
    expect(print(odd)).toContain('length: 6 (not a multiple of 4)');
  });

  it('hand-built: a header length above the datagram length is clamped', () => {
    const bytes = message(1, [object(6, 1, [...half(5), ...half(15)])]);
    bytes[5] = 100;
    expect(print(bytes)).toContain('length: 100 (too long)');
  });

  it('hand-built: the Data Link object lists its interfaces and the switching sub-object with floats in Mbps', () => {
    const sub = [1, 12, 1, 1, ...float(125000), ...float(250000)];
    const body = [1, 0, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, ...sub];
    expect(print(message(14, [object(12, 1, body)])).split('\n\t    ').slice(1)).toEqual([
      'Flags: [Data Link Port]',
      'Local Interface ID: 10.0.0.1 (0x0a000001)',
      'Remote Interface ID: 10.0.0.2 (0x0a000002)',
      'Subobject, Type: Interface Switching Type (1), Length: 12',
      '  Switching Type: Packet-Switch Capable-1 (1)',
      '  Encoding Type: Packet (1)',
      '  Min Reservable Bandwidth: 1.000 Mbps',
      '  Max Reservable Bandwidth: 2.000 Mbps',
    ]);
  });

  it('hand-built: a data link sub-object shorter than four bytes is flagged', () => {
    const body = [1, 0, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 1, 2, 0, 0];
    expect(print(message(14, [object(12, 1, body)]))).toContain('Subobject, Type: Interface Switching Type (1), Length: 2 (too short)');
  });

  it('hand-built: a TE Link object prints its flags and the two link identifiers', () => {
    expect(print(message(14, [object(11, 1, [3, 0, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2])])).split('\n\t    ').slice(1)).toEqual([
      'Flags: [Fault Management Supported, Link Verification Supported]',
      'Local Link-ID: 10.0.0.1 (0x0a000001)',
      'Remote Link-ID: 10.0.0.2 (0x0a000002)',
    ]);
  });

  it('hand-built: Channel Status decodes the active bit, the direction and the status per interface', () => {
    expect(print(message(17, [object(13, 1, [10, 0, 0, 1, ...word(0xc0000001)])])).split('\n\t')).toContain('\t    Active: Allocated (1)');
    expect(print(message(17, [object(13, 1, [10, 0, 0, 1, ...word(0xc0000002)])]))).toContain('\n\t\t    Direction: Transmit (1)\n\t\t    Channel Status: Signal Degraded (2)');
  });

  it('hand-built: a Channel Status Request lists the interface identifiers', () => {
    expect(print(message(19, [object(14, 1, [10, 0, 0, 1, 10, 0, 0, 2])]))).toContain('\n\t    Interface ID: 10.0.0.1 (0x0a000001)\n\t    Interface ID: 10.0.0.2 (0x0a000002)');
  });

  it('hand-built: Verify Begin prints its flags, interval, data link count, encoding, mechanism, rate and wavelength', () => {
    const body = [...half(3), ...half(100), ...word(8), 1, 0, ...half(8000), ...float(125000), ...word(1550)];
    expect(print(message(5, [object(8, 1, body)]))).toContain(
      '\n\t    Flags: Verify all links, Data link type\n\t    Verify Interval: 100\n\t    Data links: 8\n\t    Encoding type: Packet'
      + '\n\t    Verify Transport Mechanism: 8000 (0x1f40) (Payload test messages capable)\n\t    Transmission Rate: 1.000 Mbps\n\t    Wavelength: 1550',
    );
  });

  it('hand-built: Verify Begin ACK and Verify ID print their fields', () => {
    expect(print(message(6, [object(9, 1, [...half(30), ...half(2)])]))).toContain('\n\t    Verify Dead Interval: 30\n\t    Verify Transport Response: 2');
    expect(print(message(8, [object(10, 1, word(77))]))).toContain('\n\t    Verify ID: 77');
  });

  it('hand-built: Error Code names the set bits of the two error families', () => {
    expect(print(message(7, [object(20, 1, word(3))]))).toContain('\n\t    Error Code: Link Verification Procedure Not supported, Unwilling to verify');
    expect(print(message(16, [object(20, 2, word(5))]))).toContain('\n\t    Error Code: Unacceptable non-negotiable LINK-SUMMARY parameters, Invalid TE-LINK Object');
  });

  it('hand-built: Service Config prints the supported protocols and the client port attributes', () => {
    expect(print(message(50, [object(51, 1, [3, 2, 0, 0])]))).toContain('\n\t Flags: RSVP Supported, LDP Supported\n\t  UNI Version: 2');
    const cpsa = [5, 8, 7, 1, ...half(1), ...half(2), ...half(3), ...half(4), 10, 0, 0, 1];
    expect(print(message(50, [object(51, 2, cpsa)]))).toContain(
      '\n\t Link Type: SDH ITU-T G.707 (5)\n\t Signal Type: STM-1 (8)\n\t Transparency: Path/VC Overhead Transparency Supported, Line/MS Overhead Transparency Supported, Section/RS Overhead Transparency Supported'
      + '\n\t Contiguous Concatenation Types: Contiguous Concatenation Types Supported\n\t Minimum NCC: 1\n\t Maximum NCC: 2\n\t Minimum NVC:3\n\t Maximum NVC:4\n\t    Local Interface ID: 10.0.0.1 (0x0a000001)',
    );
  });

  it('hand-built: an object class without a decoder is dumped in hexadecimal', () => {
    expect(print(message(1, [object(99, 1, [1, 2, 3, 4])]))).toContain('Unknown Object (99), Class-Type: Unknown (1) Flags: [non-negotiable], length: 8\n\t    0x0000:  0102 0304');
  });

  it('hand-built: a datagram cut by the capture is truncated after the lines printed', () => {
    const bytes = message(1, [object(6, 1, [...half(5), ...half(15)])]);
    expect(lmpText(bytes.slice(0, 12), bytes.length, 1, same)).toBe(`${HEADER('Config', 16)}\n\t  Configuration Object (6), Class-Type: 1 (1) Flags: [non-negotiable], length: 8 [|lmp]`);
  });
});
