/**
 * print-cfm.c at tcpdump 4.99.4 (IEEE 802.1ag Connectivity Fault Management, EtherTypes 0x8902 and the old 0xabcd). One real record of the tests tree, cfm_sender_id-oobr.pcap (-v: a fuzzed
 * Sender ID TLV on a 65556 byte message cut by the 31 byte snapshot length). The message families are built from the structures and format strings of print-cfm.c and say so in their names.
 * Kept from the C: a type 4 chassis identifier of the wrong length prints "(invalid MAC address length)" then dumps what is left of the TLV, the CCM interval table is single precision,
 * and a version other than 0 prints only its own line. Measured with git stash on TcpdumpFormat.ts, CaptureFrame.ts and WireDecoder.ts: the real frame and the two wiring cases fall, the
 * direct printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-cfm-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { cfmText } from '@/network/devices/linux/network/tcpdump/TcpdumpCfm';

const same = (value: string): string => value;

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function text(value: string): number[] {
  return Array.from(value).map((character) => character.charCodeAt(0));
}

function header(opcode: number, flags = 0, firstTlvOffset = 0, level = 0, version = 0): number[] {
  return [(level << 5) | version, opcode, flags, firstTlvOffset];
}

function ccmNames(md: number[], ma: number[]): number[] {
  const names = [...md, ...ma];
  return [...names, ...Array(48 - names.length).fill(0)];
}

function ccm(flags: number, names: number[]): number[] {
  return [...header(1, flags, 70), ...word(0x01020304), 0x00, 0x2a, ...names, ...Array(16).fill(0)];
}

function tlv(type: number, body: number[]): number[] {
  return [type, body.length >> 8, body.length & 255, ...body];
}

function tlvPart(output: string): string {
  const lines = output.split('\n');
  const first = lines.findIndex((line) => /^\t[A-Za-z ]+ TLV \(0x/.test(line));
  return lines.slice(first).join('\n');
}

function print(bytes: number[], verbose = 1, length = bytes.length): string {
  return cfmText(bytes, length, verbose, same, same);
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const decoded = decodeCapturedBytes(Uint8Array.from(frame), frame.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

function ethernet(etherType: number, payload: number[]): number[] {
  return [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, etherType >> 8, etherType & 255, ...payload];
}

describe('CFM real record of tcpdump 4.99.4', () => {
  it('prints the fuzzed Sender ID record like the real tool', () => {
    const [vector] = vectors as { hex: string; wireLength?: number; args: string[]; texts: { default: string } }[];
    const frame = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
    const invocation = parseInvocation(['-n', ...vector.args]);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
    expect(formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '')).toBe(vector.texts.default);
  });
});

describe('CFM, built from print-cfm.c', () => {
  it('hand-built: without -v only the opcode, the level and the length', () => {
    expect(print(ccm(0, ccmNames([1], [2, 1, 0x41])), 0)).toBe('CFMv0 Continuity Check Message, MD Level 0, length 74');
  });

  it('hand-built: a version other than 0 stops after its own line', () => {
    expect(print([0x03, 1, 0, 0])).toBe('CFMv3 not supported, length 4');
  });

  it('hand-built: an unknown opcode is numbered', () => {
    expect(print([0x40, 99, 0, 3, 0xaa, 0xbb, 0xcc])).toBe('CFMv0 unknown (99), MD Level 2, length 7\n\tFirst TLV offset 3');
  });

  it('hand-built: a CCM with no MD name and a character MA name', () => {
    expect(print(ccm(0x03, ccmNames([1], [2, 4, ...text('abcd')])))).toBe(
      'CFMv0 Continuity Check Message, MD Level 0, length 74\n\tFirst TLV offset 70, Flags [CCM Interval 3]\n\t  CCM Interval 0.100s, min CCM Lifetime 0.325s, max CCM Lifetime 0.350s'
      + '\n\t  Sequence Number 0x01020304, MA-End-Point-ID 0x002a\n\t  MD Name Format No MD Name present (1)\n\t  MA Name-Format Character string (2), MA name length 4\n\t  MA Name: abcd',
    );
  });

  it('hand-built: the RDI flag and the interval table', () => {
    expect(print(ccm(0x85, ccmNames([1], [2, 0]))).split('\n')[2]).toBe('\t  CCM Interval 10.000s, min CCM Lifetime 32.500s, max CCM Lifetime 35.000s');
    expect(print(ccm(0x85, ccmNames([1], [2, 0]))).split('\n')[1]).toBe('\tFirst TLV offset 70, Flags [CCM Interval 5, RDI]');
  });

  it('hand-built: a zero interval prints no lifetime line', () => {
    expect(print(ccm(0x00, ccmNames([1], [2, 0]))).split('\n').length).toBe(6);
  });

  it('hand-built: a DNS MD name and a primary VID MA name dumped in hexadecimal', () => {
    const output = print(ccm(0, ccmNames([2, 3, ...text('lab')], [1, 2, 0x00, 0x64])));
    expect(output).toContain('\n\t  MD Name Format DNS string (2), MD Name length 3\n\t  MD Name: lab');
    expect(output).toContain('\n\t  MA Name-Format Primary VID (1), MA name length 2\n\t  MA Name: \n\t    0x0000:  0064');
  });

  it('hand-built: a MAC MD name of the right and of the wrong length', () => {
    expect(print(ccm(0, ccmNames([3, 6, 0, 1, 2, 3, 4, 5], [2, 0])))).toContain('\n\t  MD Name: \n\t  MAC 00:01:02:03:04:05');
    expect(print(ccm(0, ccmNames([3, 4, 0, 1, 2, 3], [2, 0])))).toContain('\n\t  MD Name: \n\t  MAC (length invalid)');
  });

  it('hand-built: an MD name longer than the names field is refused', () => {
    expect(print(ccm(0, ccmNames([4, 44], [2, 0])))).toContain('MD Name length 44 (too large, must be <= 44)');
  });

  it('hand-built: an MA name longer than what is left is refused', () => {
    expect(print(ccm(0, ccmNames([1], [2, 48])))).toContain('MA name length 48 (too large, must be <= 45)');
  });

  it('hand-built: a CCM whose first TLV offset is smaller than the message', () => {
    expect(print([...header(1, 0, 10), ...Array(20).fill(0)])).toBe(
      'CFMv0 Continuity Check Message, MD Level 0, length 24\n\tFirst TLV offset 10 (too small 1, must be >= 70)',
    );
  });

  it('hand-built: a first TLV offset beyond the message', () => {
    expect(print([...header(3, 0, 30), 1, 2, 3])).toBe('CFMv0 Loopback Message, MD Level 0, length 7\n\tFirst TLV offset 30 (too large, must be <= 3)');
  });

  it('hand-built: a CCM shorter than its structure is too short', () => {
    expect(print([...header(1, 0, 70), ...Array(20).fill(0)], 1, 24)).toBe(
      'CFMv0 Continuity Check Message, MD Level 0, length 24\n\tFirst TLV offset 70 (too large, must be <= 20)',
    );
    expect(print([...header(1, 0, 20), ...Array(30).fill(0)], 1, 34)).toBe(
      'CFMv0 Continuity Check Message, MD Level 0, length 34\n\tFirst TLV offset 20 (too small 1, must be >= 70)',
    );
    expect(print([...header(1, 0, 70), ...Array(70).fill(0)].slice(0, 60), 1, 74)).toContain(' [|cfm]');
  });

  it('hand-built: a message shorter than the common header', () => {
    expect(print([1, 2], 1, 2)).toBe('\n\t\t packet is too short');
  });

  it('hand-built: a linktrace message names its flags, identifier and addresses', () => {
    const message = [...header(5, 0x80, 17, 1), ...word(0xdeadbeef), 64, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    expect(print(message)).toBe(
      'CFMv0 Linktrace Message, MD Level 1, length 21\n\tFirst TLV offset 17, Flags [Use Forwarding-DB only]\n\t  Transaction-ID 0xdeadbeef, ttl 64'
      + '\n\t  Original-MAC 00:01:02:03:04:05, Target-MAC 06:07:08:09:0a:0b',
    );
  });

  it('hand-built: a linktrace reply names its flags and replay action', () => {
    const message = [...header(4, 0x60, 6), ...word(1), 3, 2];
    expect(print(message)).toBe(
      'CFMv0 Linktrace Reply, MD Level 0, length 10\n\tFirst TLV offset 6, Flags [FwdYes, Terminal MEP]\n\t  Transaction-ID 0x00000001, ttl 3\n\t  Replay-Action Filtering DB (2)',
    );
    expect(print([...header(4, 0, 6), ...word(1), 3, 9])).toContain('Replay-Action Unknown (9)');
    expect(print([...header(4, 0, 6), ...word(1), 3, 1])).toContain('Flags [none]');
  });

  it('hand-built: a loopback message dumps the message length minus the first TLV offset, as the C does', () => {
    expect(print([...header(3, 0, 4), ...word(7), ...tlv(4, [1, 2])])).toBe(
      'CFMv0 Loopback Message, MD Level 0, length 13\n\tFirst TLV offset 4\n\t  0x0000:  0000 0007 04\n\tData TLV (0x04), length 2\n\t  0x0000:  0102',
    );
  });

  it('hand-built: port status and interface status TLVs', () => {
    const message = [...header(3, 0, 0), ...tlv(2, [2]), ...tlv(3, [7]), ...tlv(3, [4]), 0];
    expect(tlvPart(print(message))).toBe(
      '\tPort status TLV (0x02), length 1, Status: Up (2)'
      + '\n\tInterface status TLV (0x03), length 1, Status: lower Layer down (7)\n\tInterface status TLV (0x03), length 1, Status: Unknown (4)\n\tEnd TLV (0x00)',
    );
  });

  it('hand-built: an empty status TLV is too short', () => {
    expect(print([...header(3, 0, 0), ...tlv(2, [])]).endsWith('Port status TLV (0x02), length 0 (too short, must be >= 1)')).toBe(true);
    expect(print([...header(3, 0, 0), ...tlv(3, [])]).endsWith('Interface status TLV (0x03), length 0 (too short, must be >= 1)')).toBe(true);
  });

  it('hand-built: an organisation specific TLV names its vendor and dumps itself', () => {
    expect(tlvPart(print([...header(3, 0, 0), ...tlv(31, [0x00, 0x00, 0x0c, 9, 0xaa])]))).toBe(
      '\tOrganization Specific TLV (0x1f), length 5, Vendor: Cisco (12), Sub-Type 9\n\t  0x0000:  0000 0c09 aa',
    );
    expect(print([...header(3, 0, 0), ...tlv(31, [0, 0, 1])]).endsWith('length 3 (too short, must be >= 4)')).toBe(true);
  });

  it('hand-built: a Sender ID TLV with a MAC chassis identifier and no management address', () => {
    expect(tlvPart(print([...header(3, 0, 0), ...tlv(1, [5, 4, 0, 1, 2, 3, 4])]))).toBe(
      '\tSender ID TLV (0x01), length 7\n\t  Chassis-ID Type MAC address (4), Chassis-ID length 5 (invalid MAC address length)',
    );
  });

  it('hand-built: a Sender ID TLV with a six byte MAC chassis identifier', () => {
    expect(tlvPart(print([...header(3, 0, 0), ...tlv(1, [6, 4, 0, 1, 2, 3, 4, 5])]))).toBe(
      '\tSender ID TLV (0x01), length 8\n\t  Chassis-ID Type MAC address (4), Chassis-ID length 6\n\t  MAC 00:01:02:03:04:05',
    );
  });

  it('hand-built: a Sender ID TLV with an interface name and a management address', () => {
    const body = [4, 6, ...text('eth0'), 2, 0x2b, 0x06, 4, 10, 0, 0, 1];
    expect(tlvPart(print([...header(3, 0, 0), ...tlv(1, body)]))).toBe(
      '\tSender ID TLV (0x01), length 14\n\t  Chassis-ID Type Interface name (6), Chassis-ID length 4eth0'
      + '\n\t  Management Address Domain Length 2\n\t  Management Address Domain: 0x0000:  2b06'
      + '\n\t  Management Address Length 4\n\t  Management Address: 0x0000:  0a00 0001',
    );
  });

  it('hand-built: a network address chassis identifier names its family and prints an IPv4 address', () => {
    const output = print([...header(3, 0, 0), ...tlv(1, [5, 5, 1, 10, 0, 0, 9])]);
    expect(output).toContain('Chassis-ID Type Network address (5), Chassis-ID length 5\n\t  Network Address Type IPv4 (1), 10.0.0.9');
  });

  it('hand-built: a network address of the wrong length is dumped', () => {
    const output = print([...header(3, 0, 0), ...tlv(1, [3, 5, 1, 10, 0])]);
    expect(output.endsWith('Network Address Type IPv4 (1)(invalid IPv4 address length 2)')).toBe(true);
  });

  it('hand-built: an IPv6 network address', () => {
    const body = [17, 5, 2, 0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
    expect(print([...header(3, 0, 0), ...tlv(1, body)])).toContain('Network Address Type IPv6 (2), 2001:db8::1');
  });

  it('hand-built: a Sender ID TLV shorter than its chassis identifier', () => {
    expect(print([...header(3, 0, 0), ...tlv(1, [9, 6, 65])])).toContain('Chassis-ID Type Interface name (6), Chassis-ID length 9\n\t  (TLV too short)');
    expect(print([...header(3, 0, 0), ...tlv(1, [])]).endsWith('Sender ID TLV (0x01), length 0 (too short, must be >= 1)')).toBe(true);
  });

  it('hand-built: a management address domain without its length', () => {
    const output = print([...header(3, 0, 0), ...tlv(1, [0, 2, 0x2b, 0x06])]);
    expect(output).toContain('Management Address Domain Length 2\n\t  Management Address Domain: 0x0000:  2b06 (Management Address Length is missing)');
  });

  it('hand-built: -vv dumps every TLV', () => {
    expect(print([...header(3, 0, 0), ...tlv(2, [2])], 2).endsWith('Status: Up (2)\n\t  0x0000:  02')).toBe(true);
  });

  it('hand-built: an unknown TLV type is dumped', () => {
    expect(print([...header(3, 0, 0), ...tlv(77, [1, 2, 3])]).endsWith('Unknown TLV (0x4d), length 3\n\t  0x0000:  0102 03')).toBe(true);
  });

  it('hand-built: a TLV longer than what is left is too short', () => {
    expect(print([...header(3, 0, 0), 4, 0, 9, 1], 1, 8)).toContain('Data TLV (0x04), length 9\n\t\t packet is too short');
  });

  it('hand-built: a TLV header cut by the capture is truncated', () => {
    expect(print([...header(3, 0, 0), 4, 0], 1, 10)).toBe('CFMv0 Loopback Message, MD Level 0, length 10\n\tFirst TLV offset 0\n\t  0x0000:  0400\n\tData TLV (0x04) [|cfm]');
  });
});

describe('CFM through the link layer', () => {
  it('wiring: EtherType 0x8902 is read by the CFM printer', () => {
    expect(render(ethernet(0x8902, [...header(3, 0, 4), ...word(7)]), [])).toBe('CFMv0 Loopback Message, MD Level 0, length 8');
    expect(render(ethernet(0x8902, [...header(3, 0, 4), ...word(7)]), ['-e'])).toBe(
      '00:00:00:00:00:01 > 00:00:00:00:00:02, ethertype CFM (0x8902), length 22: CFMv0 Loopback Message, MD Level 0, length 8',
    );
  });

  it('wiring: the old EtherType 0xabcd is read too', () => {
    expect(render(ethernet(0xabcd, header(5, 0, 17)), ['-e'])).toContain('ethertype CFM (old) (0xabcd)');
  });
});
