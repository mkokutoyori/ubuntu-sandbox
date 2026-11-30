/**
 * print-rsvp.c at tcpdump 4.99.4 (RFC 2205 and the extensions it decodes). Real captures of the tests tree: rsvp_cap.pcap (a Hello with Restart Capability and Capability objects),
 * rsvp-inf-loop-2.pcapng (a Path with an ERO that ends in an invalid prefix length), rsvp-infinite-loop.pcap (five Hello messages whose ERO has a zero-length subobject, from printf_z.tests), rsvp_fast_reroute-oobr, rsvp_uni-oobr-1/2/3 and rsvp-rsvp_obj_print-oobr (fuzzed), all at -v and
 * compared on the whole text of the RSVP packets (the records of the same files that belong to other printers, TIPC, whiteboard, a zero-length frame, are not RSVP and are left out).
 * The objects those captures do not carry are built from the structures and format strings of print-rsvp.c, gmpls.c and af.c and say so in their names. Measured with git stash
 * on TcpdumpFormat.ts and TcpdumpTokens.ts: 16 of 41 fall (the thirteen real packets, the two wiring cases and Administrative Status, whose 0x80000000 flag needs the unsigned
 * test added to bitTokens); the 25 others call the printer directly and pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-rsvp-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { rsvpText } from '@/network/devices/linux/network/tcpdump/TcpdumpRsvp';

const same = (address: string): string => address;

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function floatBytes(value: number): number[] {
  const view = new DataView(new ArrayBuffer(4));
  view.setFloat32(0, value);
  return [view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3)];
}

function object(classNumber: number, ctype: number, body: number[]): number[] {
  const length = 4 + body.length;
  return [length >> 8, length & 255, classNumber, ctype, ...body];
}

function message(type: number, objects: number[][], ttl = 64, versionFlags = 0x10): number[] {
  const body = objects.flat();
  const length = 8 + body.length;
  return [versionFlags, type, 0, 0, ttl, 0, length >> 8, length & 255, ...body];
}

function print(bytes: number[], verbose = 1): string {
  return rsvpText(bytes, bytes.length, verbose, same);
}

function frameOf(payload: number[]): number[] {
  const total = 20 + payload.length;
  const ip = [0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, 46, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2];
  return [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, ...ip, ...payload];
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const decoded = decodeCapturedBytes(Uint8Array.from(frame), frame.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

const PATH = '\n\tRSVPv1 Path Message (1), Flags: [none], length: ';

describe('RSVP real captures of tcpdump 4.99.4', () => {
  const real = (vectors as { capture: string; hex: string; wireLength?: number; texts: { verbose: string } }[]).filter((vector) => vector.texts.verbose.includes('RSVPv'));

  it('has thirteen RSVP packets from the tests tree', () => {
    expect(real.length).toBe(13);
  });

  for (const [index, vector] of real.entries()) {
    it(`prints ${vector.capture} (${index + 1}) like the real tool`, () => {
      const frame = bytesOf(vector.hex);
      const invocation = parseInvocation(['-n', '-v']);
      if (invocation.kind !== 'capture') throw new Error('options refused');
      const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
      const actual = formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
      expect(actual).toBe(vector.texts.verbose);
    });
  }
});

describe('RSVP objects, built from print-rsvp.c', () => {
  it('hand-built: a Path message with a tunnel session prints endpoint, tunnel id and extended id', () => {
    const session = object(1, 7, [10, 0, 0, 1, 0, 0, 0, 7, 10, 0, 0, 2]);
    expect(print(message(1, [session]))).toBe(
      `${PATH}24, ttl: 64, checksum: 0x0000\n\t  Session Object (1) Flags: [reject if unknown], Class-Type: Tunnel IPv4 (7), length: 16`
      + '\n\t    IPv4 Tunnel EndPoint: 10.0.0.1, Tunnel ID: 0x0007, Extended Tunnel ID: 10.0.0.2',
    );
  });

  it('hand-built: Style names the reservation style and prints the flags byte', () => {
    expect(print(message(2, [object(8, 1, [0, 0, 0, 10])]))).toContain('\n\t    Reservation Style: Fixed Filter, Flags: [0x00]');
  });

  it('hand-built: Label prints the label value', () => {
    expect(print(message(1, [object(16, 1, word(100))]))).toContain('Label Object (16) Flags: [reject if unknown], Class-Type: Label (1), length: 8\n\t    Label: 100');
  });

  it('hand-built: Label Request names the layer-3 protocol by its EtherType', () => {
    expect(print(message(1, [object(19, 1, [0, 0, 0x08, 0x00])]))).toContain('Class-Type: without label range (1), length: 8\n\t    L3 Protocol ID: IPv4');
    expect(print(message(1, [object(19, 1, [0, 0, 0x12, 0x34])]))).toContain('\n\t    L3 Protocol ID: Unknown Protocol (0x1234)');
  });

  it('hand-built: Label Request of type 4 names the encoding, the switching type and the payload', () => {
    expect(print(message(1, [object(19, 4, [1, 1, 0, 33])]))).toContain(
      '\n\t    LSP Encoding Type: Packet (1)\n\t    Switching Type: Packet-Switch Capable-1 (1), Payload ID: Ethernet PHY (0x0021)',
    );
  });

  it('hand-built: Session Attribute prints the name, the priorities and the flag names', () => {
    const body = [7, 7, 0x05, 4, 0x61, 0x62, 0x63, 0x64];
    expect(print(message(1, [object(207, 7, body)]))).toContain(
      'Session Attribute Object (207) Flags: [ignore and forward if unknown], Class-Type: Tunnel IPv4 (7), length: 12'
      + '\n\t    Session Name: abcd\n\t    Setup Priority: 7, Holding Priority: 7, Flags: [Local Protection, SE Style] (0x5)',
    );
  });

  it('hand-built: Error Spec decodes the routing error code', () => {
    expect(print(message(3, [object(6, 1, [10, 0, 0, 9, 0, 24, 0, 2])]))).toContain(
      'Error Spec Object (6) Flags: [reject if unknown], Class-Type: IPv4 (1), length: 12'
      + '\n\t    Error Node Address: 10.0.0.9, Flags: [0x00]\n\t    Error Code: Routing Problem (24), Error Value: Bad strict node (2)',
    );
  });

  it('hand-built: Error Spec with a code that has no value table prints the unknown form', () => {
    expect(print(message(3, [object(6, 1, [10, 0, 0, 9, 0, 25, 0, 2])]))).toContain('Error Code: Notify Error (25), Unknown Error Value (2)');
  });

  it('hand-built: Time Values prints the refresh period in milliseconds', () => {
    expect(print(message(1, [object(5, 1, word(30000))]))).toContain('\n\t    Refresh Period: 30000ms');
  });

  it('hand-built: Flowspec prints the token bucket with 32-bit floats converted to Mbps', () => {
    const parameters = [127, 0, 0, 5, ...floatBytes(125000), ...floatBytes(1000), ...floatBytes(250000), ...word(64), ...word(1500)];
    const body = [0, 0, 0, 7, 5, 0, 0, 6, ...parameters];
    expect(print(message(2, [object(9, 2, body)]))).toContain(
      'Flowspec Object (9) Flags: [reject if unknown], Class-Type: IntServ (2), length: 36'
      + '\n\t    Msg-Version: 0, length: 28\n\t    Service Type: Controlled Load (5), break bit not set, Service length: 24'
      + '\n\t      Parameter ID: Token Bucket TSpec (127), length: 20, Flags: [0x00]'
      + '\n\t\tToken Bucket Rate: 1 Mbps\n\t\tToken Bucket Size: 1000 bytes\n\t\tPeak Data Rate: 2 Mbps'
      + '\n\t\tMinimum Policed Unit: 64 bytes\n\t\tMaximum Packet Size: 1500 bytes',
    );
  });

  it('hand-built: Fast Re-Route prints the bandwidth in Mbps and the affinity masks', () => {
    const body = [7, 7, 16, 0, ...floatBytes(125000), ...word(1), ...word(2), ...word(3)];
    expect(print(message(1, [object(205, 1, body)]))).toContain(
      'Fast Re-Route Object (205) Flags: [ignore and forward if unknown], Class-Type: 1 (1), length: 24'
      + '\n\t    Setup Priority: 7, Holding Priority: 7, Hop-limit: 16, Bandwidth: 1 Mbps'
      + '\n\t    Include-any: 0x00000001, Exclude-any: 0x00000002, Include-all: 0x00000003',
    );
  });

  it('hand-built: Integrity prints the key, the sequence, the digest and says the signature is unchecked without -M', () => {
    const body = [0x80, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 2, ...word(1), ...word(2), ...word(3), ...word(4)];
    expect(print(message(1, [object(4, 1, body)]))).toContain(
      '\n\t    Key-ID 0x000100000002, Sequence 0x0000000100000002, Flags [Handshake]'
      + '\n\t    MD5-sum 0x00000001000000020000000300000004  (unchecked)',
    );
  });

  it('hand-built: an ERO prints strict and loose IPv4 hops', () => {
    const body = [0x01, 8, 10, 0, 0, 4, 32, 0, 0x81, 8, 10, 0, 0, 5, 32, 0];
    expect(print(message(1, [object(20, 1, body)]))).toContain(
      '\n\t    Subobject Type: IPv4 prefix, length 8, Strict, 10.0.0.4/32, Flags: [none]'
      + '\n\t    Subobject Type: IPv4 prefix, length 8, Loose, 10.0.0.5/32, Flags: [none]',
    );
  });

  it('hand-built: an ERO hop of length zero stops the loop with its own error', () => {
    expect(print(message(1, [object(20, 1, [0x01, 0, 0, 0])]))).toContain('\n\t    Subobject Type: IPv4 prefix, length 0\n\t    ERROR: zero length ERO subtype');
  });

  it('hand-built: Administrative Status reads its 32-bit flags, the sign bit included', () => {
    expect(print(message(1, [object(196, 1, word(0x80000001))]))).toContain('\n\t    Flags [Reflect, Delete-in-progress]');
  });

  it('hand-built: Message ID lists the epoch and the identifiers', () => {
    expect(print(message(15, [object(23, 1, [0x01, 0, 0, 9, ...word(0x2a)])]))).toContain(
      'Message ID Object (23) Flags: [reject if unknown], Class-Type: 1 (1), length: 12\n\t    Flags [0x01], epoch: 9\n\t      Message-ID 0x0000002a (42)',
    );
  });

  it('hand-built: Capability reports reserved bits that must be zero', () => {
    expect(print(message(20, [object(134, 1, word(0x00000103))]))).toContain(
      '\n\t    [reserved=0x00000100 must be zero]\n\t    Flags: [RecoveryPath Desired, RecoveryPath Srefresh Capable]',
    );
  });

  it('hand-built: an object longer than the objects that remain is refused after its header line', () => {
    const bytes = message(1, [object(1, 7, [10, 0, 0, 1])]);
    bytes[8] = 0;
    bytes[9] = 40;
    expect(print(bytes)).toContain('length: 40\n\t  ERROR: object goes past end of objects TLV');
  });

  it('hand-built: an object length that is not a multiple of four is refused', () => {
    const bytes = message(1, [object(1, 7, [10, 0, 0, 1])]);
    bytes[9] = 7;
    expect(print(bytes)).toContain('\n\t  ERROR: object header size 7 not a multiple of 4');
  });

  it('hand-built: a Bundle prints each sub-message one level deeper', () => {
    const first = message(20, [object(22, 1, [...word(1), ...word(2)])], 1);
    const second = message(20, [object(22, 2, [...word(3), ...word(4)])], 1);
    expect(print(message(12, [first, second]))).toBe(
      '\n\tRSVPv1 Bundle Message (12), Flags: [none], length: 48, ttl: 64, checksum: 0x0000'
      + '\n\t  RSVPv1 Hello Message (20), Flags: [none], length: 20, ttl: 1, checksum: 0x0000'
      + '\n\t    Hello Object (22) Flags: [reject if unknown], Class-Type: Hello Request (1), length: 12'
      + '\n\t      Source Instance: 0x00000001, Destination Instance: 0x00000002'
      + '\n\t  RSVPv1 Hello Message (20), Flags: [none], length: 20, ttl: 1, checksum: 0x0000'
      + '\n\t    Hello Object (22) Flags: [reject if unknown], Class-Type: Hello Ack (2), length: 12'
      + '\n\t      Source Instance: 0x00000003, Destination Instance: 0x00000004',
    );
  });

  it('hand-built: an unknown message type is dumped in hexadecimal', () => {
    expect(print([0x10, 99, 0, 0, 1, 0, 0, 12, 1, 2, 3, 4])).toBe('\n\tRSVPv1 unknown, type: 99 Message (99), Flags: [none], length: 12, ttl: 1, checksum: 0x0000\n\t    0x0000:  0102 0304');
  });

  it('hand-built: without -v only the message type and the length are printed', () => {
    expect(print(message(1, []), 0)).toBe('RSVPv1 Path Message, length: 8');
    expect(print([0x10, 99, 0, 0, 1, 0, 0, 8], 0)).toBe('RSVPv1 unknown (99) Message, length: 8');
  });

  it('hand-built: another version is not supported', () => {
    expect(print([0x20, 1, 0, 0, 1, 0, 0, 8])).toBe('ERROR: RSVP version 2 packet not supported');
  });

  it('hand-built: a header cut short is truncated', () => {
    expect(print([0x10, 1, 0, 0])).toBe(' [|rsvp]');
    expect(print([0x10, 1, 0, 0], 0)).toBe(' [|rsvp]');
  });

  it('hand-built: an object cut by the end of the capture is truncated after the lines already printed', () => {
    const bytes = message(1, [object(1, 7, [10, 0, 0, 1, 0, 0, 0, 7, 10, 0, 0, 2])]).slice(0, 20);
    expect(print(bytes)).toBe(`${PATH}24, ttl: 64, checksum: 0x0000\n\t  Session Object (1) Flags: [reject if unknown], Class-Type: Tunnel IPv4 (7), length: 16 [|rsvp]`);
  });
});

describe('RSVP through the IP layer', () => {
  it('wiring: protocol 46 prints the message type and length without -v', () => {
    expect(render(frameOf(message(1, [])), [])).toBe('IP 10.0.0.1 > 10.0.0.2: RSVPv1 Path Message, length: 8');
  });

  it('wiring: with -v the IP header comes first and the message follows the addresses', () => {
    const lines = render(frameOf(message(20, [object(22, 1, [...word(1), ...word(2)])], 1)), ['-v']).split('\n');
    expect(lines[0].startsWith('IP (tos 0x0, ttl 64, id 1, offset 0, flags [none], proto RSVP (46), length 40')).toBe(true);
    expect(lines[1]).toBe('    10.0.0.1 > 10.0.0.2: ');
    expect(lines[2]).toBe('\tRSVPv1 Hello Message (20), Flags: [none], length: 20, ttl: 1, checksum: 0x0000');
  });
});
