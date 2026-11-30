/**
 * print-802_15_4.c at tcpdump 4.99.4 (IEEE 802.15.4, LINKTYPE_IEEE802_15_4 195, _NOFCS 230 and _TAP 283) read through `tcpdump -r`. Real captures of the tests tree: 802_15_4-data.pcap,
 * 802_15_4_beacon.pcap, 802_15_4-oobr-1.pcap and 802_15_4-oobr-2.pcap read with -vvv -e (the files hold a record cut by the savefile snaplen of 13 or 39 bytes, so every one ends in an
 * `[ERROR: Truncated ...]` text; the fixture holds the files and the texts of the .out files). Records are built from the structures and format strings of print-802_15_4.c for the cases
 * the captures do not reach and say so in their names. Kept from the C: the frame type name, `v<version>` and the flag names only above -vv, the sequence number only with -v, the PAN
 * identifier rules of frame versions below and above 2, the destination before the source in the text and the source marked `<`, an 8-byte address written byte-reversed with colons, the
 * header and payload information elements only above -vvv (IE data in hexadecimal below that), the auxiliary security header, the MAC command names and data, and the FCS (4 then 2 octets,
 * CRC checked, `wrong FCS x vs y` when neither matches). Measured with git stash on the sources: all the cases fall (the link types were not printed at all).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Capture { capture: string; hex: string; runs: { flags: string; texts: string[] }[] }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-802154-vectors-4.99.4.json', import.meta.url), 'utf8')) as Capture[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

function le(value: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
}

function savefile(records: { data: number[]; originalLength?: number }[], link = 195): Uint8Array {
  const bytes = [...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(link, 4)];
  for (const record of records) bytes.push(...le(1, 4), ...le(0, 4), ...le(record.data.length, 4), ...le(record.originalLength ?? record.data.length, 4), ...record.data);
  return Uint8Array.from(bytes);
}

async function run(file: Uint8Array, flags: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  const output = await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`);
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map((line) => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, ''));
}

describe('IEEE 802.15.4 real captures of tcpdump 4.99.4', () => {
  for (const capture of real) {
    for (const entry of capture.runs) {
      it(`prints ${capture.capture}.pcap with ${entry.flags} like the real tool`, async () => {
        expect(await run(bytesOf(capture.hex), entry.flags)).toEqual(entry.texts.flatMap((text) => text.split('\n')));
      });
    }
  }
});

const frameControl = (f: { type: number; security?: boolean; compression?: boolean; sequenceSuppressed?: boolean; ie?: boolean; destination?: number; version?: number; source?: number }): number[] => {
  const value = f.type | ((f.security ? 1 : 0) << 3) | ((f.compression ? 1 : 0) << 6) | ((f.sequenceSuppressed ? 1 : 0) << 8) | ((f.ie ? 1 : 0) << 9)
    | ((f.destination ?? 0) << 10) | ((f.version ?? 0) << 12) | ((f.source ?? 0) << 14);
  return [value & 255, value >> 8];
};

describe('IEEE 802.15.4 frames, built from print-802_15_4.c', () => {
  it('hand-built: a version 0 data frame has a PAN identifier for each address and the sequence number only with -v', async () => {
    const data = [...frameControl({ type: 1, destination: 2, source: 2 }), 5, 0x34, 0x12, 0xcd, 0xab, 0x78, 0x56, 0x02, 0x01, 0xaa, 0xbb, 0xcc, 0xdd];
    const file = savefile([{ data }]);
    expect(await run(file, '')).toEqual(['IEEE 802.15.4 Data packet v0 1234:abcd < 5678:0102 ', '\t0x0000:  aabb ccdd                                ....']);
    expect((await run(file, '-v'))[0]).toBe('IEEE 802.15.4 Data packet v0 seq 05 1234:abcd < 5678:0102 ');
  });

  it('hand-built: PAN ID compression drops the source PAN identifier', async () => {
    const data = [...frameControl({ type: 1, destination: 2, source: 2, compression: true }), 5, 0x34, 0x12, 0xcd, 0xab, 0x02, 0x01];
    expect((await run(savefile([{ data }]), '')).at(-1)).toBe('IEEE 802.15.4 Data packet v0 1234:abcd < -:0102 ');
  });

  it('hand-built: the flag names, a valid two-octet FCS and the FCS value come with -vvv', async () => {
    const data = [0x41, 0x88, 0x07, 0x34, 0x12, 0xcd, 0xab, 0x02, 0x01, 0x72, 0x4b];
    expect((await run(savefile([{ data }]), '-vvv'))[0]).toBe('IEEE 802.15.4 Data packet v0 PAN ID Compression, seq 07 1234:abcd < -:0102 FCS 4b72 ');
  });

  it('hand-built: a valid four-octet FCS is tried first', async () => {
    const data = [0x41, 0x88, 0x07, 0x34, 0x12, 0xcd, 0xab, 0x02, 0x01, 0xb2, 0xe0, 0x60, 0x1d];
    expect((await run(savefile([{ data }]), '-vvv'))[0]).toBe('IEEE 802.15.4 Data packet v0 PAN ID Compression, seq 07 1234:abcd < -:0102 FCS 1d60e0b2 ');
  });

  it('hand-built: a wrong FCS shows both values and keeps the octets as data', async () => {
    const data = [0x41, 0x88, 0x07, 0x34, 0x12, 0xcd, 0xab, 0x02, 0x01, 0x00, 0x00];
    expect((await run(savefile([{ data }]), '-vvv'))[0]).toMatch(/^IEEE 802\.15\.4 Data packet v0 PAN ID Compression, seq 07 1234:abcd < -:0102 wrong FCS 0 vs [0-9a-f]+ \(assume no FCS stored\) $/);
  });

  it('hand-built: a beacon of version 0 prints the superframe, the GTS and the pending addresses with -v', async () => {
    const data = [...frameControl({ type: 0, source: 2 }), 1, 0x34, 0x12, 0x02, 0x01, 0x0f, 0xcf, 0x00, 0x00];
    expect(await run(savefile([{ data }]), '-v')).toEqual([
      'IEEE 802.15.4 Beacon packet v0 seq 01 -:none < 1234:0102 ',
      '\tBeacon order = 15, Superframe order = 0, Final CAP Slot = 15, PAN Coordinator, Association Permit',
      '\tGTS Descriptor Count = 0, ',
      '\tPending address list, # short addresses = 0, # extended addresses = 0',
    ]);
  });

  it('hand-built: a MAC command names itself and decodes an association request', async () => {
    const data = [...frameControl({ type: 3, destination: 2, source: 2, compression: true }), 1, 0x34, 0x12, 0xcd, 0xab, 0x02, 0x01, 0x01, 0x8e];
    expect((await run(savefile([{ data }]), '')).at(-1)).toBe('IEEE 802.15.4 Command packet v0 1234:abcd < -:0102 Command ID = Association Request command FFD, AC powered, Receiver on when idle, Allocate address, ');
  });

  it('hand-built: a command without data and a reserved command identifier', async () => {
    const base = [...frameControl({ type: 3, destination: 2, source: 2, compression: true }), 1, 0x34, 0x12, 0xcd, 0xab, 0x02, 0x01];
    expect((await run(savefile([{ data: [...base, 0x04] }]), '')).at(-1)).toBe('IEEE 802.15.4 Command packet v0 1234:abcd < -:0102 Command ID = Data Request command ');
    expect((await run(savefile([{ data: [...base, 0x31] }]), '')).at(-1)).toContain('Command ID = Reserved 0x31 ');
  });

  it('hand-built: a wrong command length is reported and the data is dumped', async () => {
    const data = [...frameControl({ type: 3, destination: 2, source: 2, compression: true }), 1, 0x34, 0x12, 0xcd, 0xab, 0x02, 0x01, 0x02, 0x01, 0x02];
    const lines = await run(savefile([{ data }]), '');
    expect(lines[0]).toBe('IEEE 802.15.4 Command packet v0 1234:abcd < -:0102 Command ID = Association Response command Invalid Association response command length');
    expect(lines[1]).toBe('\t0x0000:  0102                                     ..');
  });

  it('hand-built: header information elements are decoded above -vvv and listed in hexadecimal below', async () => {
    const data = [...frameControl({ type: 1, ie: true, sequenceSuppressed: true, version: 2 }), 0x04, 0x0d, 0x01, 0x00, 0x02, 0x00, 0x80, 0x3f];
    expect(await run(savefile([{ data }]), '-vvvv')).toEqual([
      'IEEE 802.15.4 Data packet v2 Sequence Number Suppression, IE present, seq suppressed -:none < -:none ',
      '\tLE CSL IE [ length = 4, CSL Phase = 1, CSL Period = 2] ',
      '\tHeader Termination 2 IE [] wrong FCS 3f80 vs 981 (assume no FCS stored) ',
    ]);
    expect((await run(savefile([{ data }]), '-v')).slice(1)).toEqual(['\tLE CSL IE [ length = 4, IE Data = 01 00 02 00 ] ', '\tHeader Termination 2 IE [] ']);
  });

  it('hand-built: the auxiliary security header and the MIC length follow the security level', async () => {
    const data = [...frameControl({ type: 1, destination: 2, source: 2, compression: true, security: true }), 1, 0x34, 0x12, 0xcd, 0xab, 0x02, 0x01, 0x0d, 1, 0, 0, 0, 2, 0xaa, 0xbb, 0xcc, 0xdd, 9, 9, 9, 9];
    expect(await run(savefile([{ data }]), '-vv')).toEqual([
      'IEEE 802.15.4 Data packet v0 seq 01 1234:abcd < -:0102 ',
      '\tSecurity Level 5, Key Id Mode 1, Frame Counter 0x00000001 KeyIndex 0x02, ',
      '\t0x0000:  aabb ccdd                                ....',
    ]);
  });

  it('hand-built: a reserved address mode is refused', async () => {
    const data = [...frameControl({ type: 1, destination: 1 }), 1, 0, 0, 0, 0];
    expect((await run(savefile([{ data }]), '')).at(-1)).toBe('IEEE 802.15.4 Data packet v0 [ERROR: Invalid dst address mode]');
  });

  it('hand-built: reserved and extended frame types print their name only, a one-byte frame is cut', async () => {
    expect((await run(savefile([{ data: [0x04, 0x00] }]), '')).at(-1)).toBe('IEEE 802.15.4 Reserved packet ');
    expect((await run(savefile([{ data: [0x07, 0x00] }]), '')).at(-1)).toBe('IEEE 802.15.4 Extended packet ');
    expect((await run(savefile([{ data: [0x01] }]), '')).at(-1)).toBe(' [|802.15.4]');
  });

  it('hand-built: a multipurpose frame of the short format prints its sequence number and its addresses, the source with a leading blank', async () => {
    expect((await run(savefile([{ data: [0x05, 0x09] }]), '-v')).at(-1)).toBe('IEEE 802.15.4 Multipurpose packet seq 09 -:none <  -:none ');
  });

  it('hand-built: the TAP link type skips its TLV header and rejects a bad version', async () => {
    const inner = [...frameControl({ type: 1, destination: 2, source: 2, compression: true }), 5, 0x34, 0x12, 0xcd, 0xab, 0x02, 0x01];
    expect((await run(savefile([{ data: [0, 0, 4, 0, ...inner] }], 283), '')).at(-1)).toBe('IEEE 802.15.4 Data packet v0 1234:abcd < -:0102 ');
    expect((await run(savefile([{ data: [1, 0, 4, 0, ...inner] }], 283), '')).at(-1)).toBe(' (invalid)');
    expect((await run(savefile([{ data: [0, 0] }], 283), '')).at(-1)).toBe(' [|802.15.4_tap]');
  });
});
