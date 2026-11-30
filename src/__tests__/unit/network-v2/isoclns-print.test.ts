/**
 * print-isoclns.c at tcpdump 4.99.4: IS-IS (isis_print and its TLV decoders), CLNP and ES-IS behind the NLPID dispatcher isoclns_print, reached from an 802.3 frame with the LLC header fe fe 03
 * and from a Cisco HDLC frame of protocol 0xfefe. Real captures of the tests tree (all the isis_*, isis-*, esis_* and isoclns-* entries of tests/TESTLIST, 28 files read with the flags of the list; the
 * fixture holds the captures and the texts of the .out files, whose timestamps are stripped as in the other oracle probes); the three IS-IS captures that are pcapng files are replayed by pcapng-read.test.ts.
 * Cases built from the C structures say so in their names. Kept from the C: the PDU names and the sys-id-len / max-area quirks (0 means 6 and 3), the LSP checksum verified with the OSI Fletcher
 * sum ((correct), (incorrect should be 0x....) or (unverified) when it is zero), the ND_TCHECK/GET_ split between silent aborts and " [|isis]", the double marker of a sub-TLV that fails inside a
 * truncated reachability TLV, uint8 wraparound of the remaining length, and the fall back to a hex dump when isis_print returns 0.
 * Measured with git stash on src/network: the 16 captures that pass and the 14 hand-built cases all fell (OSI frames were refused as "no OSI printer"); the 12 captures marked as open gaps read through a
 * link type the simulator does not print yet (Frame Relay: print-fr.c, Juniper Ethernet: print-juniper.c) and pass the day those printers exist. Not ported here: the NLPID Q.933 branch of isoclns_print (print-fr.c).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Entry { name: string; flags: string; hex: string; out: string }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-isoclns-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

function expectedLines(out: string): string[] {
  const lines: string[] = [];
  for (const line of out.split('\n')) {
    const match = /^\s*\d+  (?:\d\d:\d\d:\d\d\.\d+ )?(.*)$/.exec(line);
    if (match !== null) lines.push(match[1]);
    else if (line !== '' && lines.length > 0) lines[lines.length - 1] += `\n${line}`;
    else if (line !== '') lines.push(line);
  }
  return lines.flatMap((line) => line.split('\n'));
}

async function runRaw(file: Uint8Array, flags: string): Promise<string> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  return String(await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`));
}

async function run(file: Uint8Array, flags: string): Promise<string[]> {
  const output = await runRaw(file, flags);
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map((line) => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, ''));
}

const FRAME_RELAY = 'DLT_FRELAY (print-fr.c) is not ported';
const JUNIPER_ETHER = 'DLT_JUNIPER_ETHER (print-juniper.c) is not ported';
const OPEN_GAPS: Readonly<Record<string, string>> = {
  'isis_poi-v': JUNIPER_ETHER,
  'isis_poi2-v': JUNIPER_ETHER,
  'esis_snpa_asan': FRAME_RELAY,
  'esis_snpa_asan-2': FRAME_RELAY,
  'esis_snpa_asan-3': FRAME_RELAY,
  'esis_snpa_asan-4': FRAME_RELAY,
  'esis_snpa_asan-5': FRAME_RELAY,
  'isis_stlv_asan': FRAME_RELAY,
  'isis_stlv_asan-2': FRAME_RELAY,
  'isis_stlv_asan-3': FRAME_RELAY,
  'isis_stlv_asan-4': FRAME_RELAY,
  'isis_sysid_asan': FRAME_RELAY,
};

describe('IS-IS, CLNP and ES-IS captures of the tcpdump 4.99.4 tests tree', () => {
  for (const entry of real) {
    const gap = OPEN_GAPS[entry.name];
    const check = async (): Promise<void> => {
      expect(await run(bytesOf(entry.hex), entry.flags)).toEqual(expectedLines(entry.out));
    };
    if (gap === undefined) it(`reads ${entry.name}${entry.flags === '' ? '' : ` with ${entry.flags}`} like the real tool`, check);
    else it.fails(`reads ${entry.name} with ${entry.flags} like the real tool once its printer is complete (${gap})`, check);
  }
});

const le = (value: number, width: number): number[] => Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
const be = (value: number, width: number): number[] => le(value, width).reverse();
const savefile = (frames: number[][]): Uint8Array => Uint8Array.from([
  ...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(1, 4),
  ...frames.flatMap((data, index) => [...le(index + 1, 4), ...le(0, 4), ...le(data.length, 4), ...le(data.length, 4), ...data]),
]);
const llcFrame = (payload: number[]): number[] => [0x01, 0x80, 0xc2, 0, 0, 0x14, 0, 1, 2, 3, 4, 5, ...be(payload.length + 3, 2), 0xfe, 0xfe, 0x03, ...payload];
const one = async (payload: number[], flags: string): Promise<string[]> => run(savefile([llcFrame(payload)]), flags);

const sys = [0, 0, 0, 0, 0, 1];
const isisHeader = (type: number, headerLength: number): number[] => [0x83, headerLength, 1, 0, type, 1, 0, 0];
const destination = [0x49, 0, 1, 0xaa, 0xbb, 0xcc, 0];
const source = [0x49, 0, 2, 0x11, 0x22, 0x33, 0];
const addresses = [destination.length, ...destination, source.length, ...source];
const clnp = (type: number, options: number[], body: number[]): number[] => {
  const indicator = 9 + addresses.length + options.length;
  return [0x81, indicator, 1, 100, type, ...be(indicator + body.length, 2), 0, 0, ...addresses, ...options, ...body];
};
const esis = (type: number, body: number[]): number[] => [0x82, 9 + body.length, 1, 0, type, ...be(300, 2), 0, 0, ...body];

describe('print-isoclns.c, built from the C structures', () => {
  it('hand-built: a point-to-point hello without -v names the PDU and the sender', async () => {
    expect(await one([...isisHeader(17, 20), 1, ...sys, ...be(30, 2), ...be(40, 2), 5], '')).toEqual(['IS-IS, p2p IIH, src-id 0000.0000.0001, length 20']);
  });

  it('hand-built: a point-to-point hello with -v decodes the header and the protocols TLV', async () => {
    expect(await one([...isisHeader(17, 20), 1, ...sys, ...be(30, 2), ...be(40, 2), 5, 129, 1, 0xcc], '-v')).toEqual([
      'IS-IS, length 23',
      '\tp2p IIH, hlen: 20, v: 1, pdu-v: 1, sys-id-len: 6 (0), max-area: 3 (0)',
      '\t  source-id: 0000.0000.0001, holding time: 30s, Flags: [Level 1 only]',
      '\t  circuit-id: 0x05, PDU length: 40',
      '\t    Protocols supported TLV #129, length: 1',
      '\t      NLPID(s): IPv4 (0xcc)',
    ]);
  });

  it('hand-built: a CSNP prints its source and its LSP range', async () => {
    const body = [...be(33, 2), ...sys, 0, ...sys, 0, 0, ...new Array<number>(8).fill(0)];
    expect(await one([...isisHeader(25, 33), ...body], '-v')).toEqual([
      'IS-IS, length 33',
      '\tL2 CSNP, hlen: 33, v: 1, pdu-v: 1, sys-id-len: 6 (0), max-area: 3 (0)',
      '\t  source-id:    0000.0000.0001.00, PDU length: 33',
      '\t  start lsp-id: 0000.0000.0001.00-00',
      '\t  end lsp-id:   0000.0000.0000.00-00',
    ]);
  });

  it('hand-built: a PSNP prints the LSP entries of its TLV', async () => {
    const entry = [...be(1200, 2), ...sys, 0, 0, ...be(5, 4), ...be(0, 2)];
    expect(await one([...isisHeader(27, 17), ...be(35, 2), ...sys, 0, 9, 16, ...entry], '-v')).toEqual([
      'IS-IS, length 35',
      '\tL2 PSNP, hlen: 17, v: 1, pdu-v: 1, sys-id-len: 6 (0), max-area: 3 (0)',
      '\t  source-id:    0000.0000.0001.00, PDU length: 35',
      '\t    LSP entries TLV #9, length: 16',
      '\t      lsp-id: 0000.0000.0001.00-00, seq: 0x00000005, lifetime:  1200s, chksum: 0x0000',
    ]);
  });

  it('hand-built: a PDU type nobody knows is named and, with -v, dumped twice as the C does when isis_print returns 0', async () => {
    expect(await one([...isisHeader(99, 8), 1, 2, 3], '')).toEqual(['IS-IS, unknown PDU-Type 99, length 11']);
    expect(await one([...isisHeader(99, 8), 1, 2, 3], '-v')).toEqual([
      'IS-IS, length 11',
      '\tunknown, type 99, hlen: 8, v: 1, pdu-v: 1, sys-id-len: 6 (0), max-area: 3 (0)',
      '\t  0x0000:  0102 03',
      '\t0x0000:  8308 0100 6301 0000 0102 03',
    ]);
  });

  it('hand-built: header checks refuse the packet with the words of the C and dump it', async () => {
    expect(await one([0x83, 8, 2, 0, 17, 1, 0, 0], '')).toEqual(['IS-ISversion 2 packet not supported', '\t0x0000:  8308 0200 1101 0000']);
    expect(await one([0x83, 8, 1, 0, 17, 2, 0, 0], '')).toEqual(['IS-ISversion 2 packet not supported', '\t0x0000:  8308 0100 1102 0000']);
    expect(await one([0x83, 4, 1, 0, 17, 1, 0, 0], '')).toEqual(['IS-ISfixed header length 4 < minimum header size 8', '\t0x0000:  8304 0100 1101 0000']);
    expect(await one([0x83, 8, 1, 5, 17, 1, 0, 0], '')).toEqual(['IS-ISsystem ID length of 5 is not supported', '\t0x0000:  8308 0105 1101 0000']);
    expect(await one([0x83, 8, 1, 0, 17, 1, 0, 255], '')).toEqual(['IS-ISbad packet -- 255 areas', '\t0x0000:  8308 0100 1101 00ff']);
  });

  it('hand-built: the NULL network layer id and an unknown one, with and without -e', async () => {
    expect(await one([0x00, 1, 2, 3], '')).toEqual([', length: 4']);
    expect(await one([0x66, 1, 2, 3], '')).toEqual(['OSI NLPID 0x66 unknown, length: 4', '\t0x0000:  6601 0203']);
    expect(await one([0x66, 1, 2, 3], '-e')).toEqual([
      '00:01:02:03:04:05 > 01:80:c2:00:00:14, 802.3, length 7: LLC, dsap OSI (0xfe) Individual, ssap OSI (0xfe) Command, ctrl 0x03: OSI NLPID Unknown (0x66): length: 4',
      '\t0x0000:  6601 0203',
    ]);
  });

  it('hand-built: CLNP names the addresses and the PDU without -v', async () => {
    expect(await one(clnp(0x1c, [], [1, 2, 3, 4]), '')).toEqual(['CLNP, 49.0002.1122.3300 > 49.0001.aabb.cc00, Data, length 29']);
  });

  it('hand-built: CLNP with -v prints the header, the lifetime in seconds and the undecoded data', async () => {
    expect(await one(clnp(0x1c, [], [1, 2, 3, 4]), '-v')).toEqual([
      'CLNP, length 29',
      '\tData PDU, hlen: 25, v: 1, lifetime: 50.0s, Segment PDU length: 29, checksum: 0x0000 (unverified)',
      '\tFlags [none]',
      '\tsource address (length 7): 49.0002.1122.3300',
      '\tdest   address (length 7): 49.0001.aabb.cc00',
      '\t  undecoded non-header data, length 4',
      '\t  0x0000:  0102 0304',
    ]);
  });

  it('hand-built: CLNP options are decoded one by one, and -vv dumps each value again', async () => {
    const options = [205, 1, 0x07, 195, 1, 0xc3, 197, 2, 0x80, 9, 193, 1, 0x82, 204, 3, 0, 0, 0];
    expect(await one(clnp(0x1c, options, [9, 9]), '-vv')).toEqual([
      'CLNP, length 45',
      '\tData PDU, hlen: 43, v: 1, lifetime: 50.0s, Segment PDU length: 45, checksum: 0x0000 (unverified)',
      '\tFlags [none]',
      '\tsource address (length 7): 49.0002.1122.3300',
      '\tdest   address (length 7): 49.0001.aabb.cc00',
      '\t  Priority Option #205, length 1, value: 0x7',
      '\t  0x0000:  07',
      '\t  QoS Maintenance Option #195, length 1, value: ',
      '\t    Format Code: Globally unique',
      '\t    QoS Flags [error vs. delay, error vs. cost]',
      '\t  0x0000:  c3',
      '\t  Security Option #197, length 2, value: ',
      '\t    Format Code: Destination Address Specific, Security-Level 9',
      '\t  0x0000:  8009',
      '\t  Discard Reason Option #193, length 1, value: ',
      '\t    Class: Address Error (0x8), Unknown (0x2)',
      '\t  0x0000:  82',
      '\t  Padding Option #204, length 3, value: padding data',
      '\t  0x0000:  0000 00',
      '\t  undecoded non-header data, length 2',
      '\t  0x0000:  0909',
    ]);
  });

  it('hand-built: an error report that carries a CLNP header prints the original packet', async () => {
    const original = [0x81, 0x0b, 1, 100, 0x1c, 0, 12, 0, 0, 1, 0xaa, 1, 0xbb];
    expect(await one(clnp(0x01, [], original), '-v')).toEqual([
      'CLNP, length 38',
      '\tError Report PDU, hlen: 25, v: 1, lifetime: 50.0s, Segment PDU length: 38, checksum: 0x0000 (unverified)',
      '\tFlags [none]',
      '\tsource address (length 7): 49.0002.1122.3300',
      '\tdest   address (length 7): 49.0001.aabb.cc00',
      '\t-----original packet-----',
      '\tCLNPli < size of fixed part of CLNP header and addresses',
    ]);
  });

  it('hand-built: CLNP header sanity failures', async () => {
    expect(await one([0x81, 4, 1, 0, 28, 0, 0, 0, 0], '')).toEqual(['CLNP length indicator 4 < min PDU size:810401001C00000000', '\t0x0000:  8104 0100 1c00 0000 00']);
    expect(await one([0x81, 40, 1, 0, 28, 0, 0, 0, 0], '')).toEqual(['CLNP length indicator(40) > PDU size (9)!', '\t0x0000:  8128 0100 1c00 0000 00']);
    expect(await one([0x81, 9, 2, 0, 28, 0, 0, 0, 0], '')).toEqual(['CLNPversion 2 packet not supported', '\t0x0000:  8109 0200 1c00 0000 00']);
    expect(await one([0x81, 9, 1, 0, 28, 0, 0, 0, 0], '-v')).toEqual(['CLNPli < size of fixed part of CLNP header and addresses', '\t0x0000:  8109 0100 1c00 0000 00']);
  });

  it('hand-built: ES-IS ISH, ESH and redirect', async () => {
    expect(await one(esis(4, [7, ...destination]), '')).toEqual(['ES-IS, ISH, length 17']);
    expect(await one(esis(4, [7, ...destination]), '-v')).toEqual([
      'ES-IS, length 17',
      '\tISH (4), v: 1, checksum: 0x0000 (unverified), holding time: 300s, length indicator: 17',
      '\t  NET (length: 7): 49.0001.aabb.cc00',
    ]);
    expect(await one(esis(2, [2, 7, ...destination, 7, ...source]), '-v')).toEqual([
      'ES-IS, length 26',
      '\tESH (2), v: 1, checksum: 0x0000 (unverified), holding time: 300s, length indicator: 26',
      '\t  Number of Source Addresses: 2',
      '\t  NET (length: 7): 49.0001.aabb.cc00',
      '\t  NET (length: 7): 49.0002.1122.3300',
    ]);
    expect(await one(esis(6, [7, ...destination, 6, 1, 2, 3, 4, 5, 6, 7, ...source]), '-v')).toEqual([
      'ES-IS, length 32',
      '\tredirect (6), v: 1, checksum: 0x0000 (unverified), holding time: 300s, length indicator: 32',
      '\t  49.0001.aabb.cc00',
      '\t  SNPA (length: 6): 01:02:03:04:05:06',
      '\t  NET (length: 7) 49.0002.1122.3300, bad opts/li',
    ]);
  });

  it('hand-built: ES-IS options, and the packets too short for a header', async () => {
    expect(await one(esis(4, [7, ...destination, 198, 2, 1, 44, 129, 2, 0xcc, 0x8e, 99, 1, 7]), '-v')).toEqual([
      'ES-IS, length 28',
      '\tISH (4), v: 1, checksum: 0x0000 (unverified), holding time: 300s, length indicator: 28',
      '\t  NET (length: 7): 49.0001.aabb.cc00',
      '\t  ES Configuration Time Option #198, length 2, value: 300s',
      '\t  Protocols supported Option #129, length 2, value: IPv4 (0xcc), IPv6 (0x8e)',
      '\t  Unknown Option #99, length 1, value: ',
      '\t  0x0000:  07',
    ]);
    expect(await one([0x82, 1, 1], '')).toEqual(['ES-IS [|esis]']);
  });

  it('hand-built: the NULL link type carries OSI with family 7 and hands the rest to isoclns_print', async () => {
    const data = [...le(7, 4), ...isisHeader(17, 20), 1, ...sys, ...be(30, 2), ...be(40, 2), 5];
    const file = Uint8Array.from([
      ...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(0, 4),
      ...le(1, 4), ...le(0, 4), ...le(data.length, 4), ...le(data.length, 4), ...data,
    ]);
    expect(await run(file, '')).toEqual(['IS-IS, p2p IIH, src-id 0000.0000.0001, length 20']);
    expect(await run(file, '-e')).toEqual(['AF ISO (7), length 24: OSI NLPID IS-IS (0x83): p2p IIH, src-id 0000.0000.0001, length 20']);
  });
});
