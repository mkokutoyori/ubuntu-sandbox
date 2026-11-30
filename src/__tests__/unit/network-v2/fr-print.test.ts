/**
 * print-fr.c at tcpdump 4.99.4: Frame Relay (DLT_FRELAY, fr_print and the Q.922 header with its flags), Multi-Link Frame Relay (DLT_MFR, FRF.16 control and fragment frames, FRF.15
 * fragments behind NLPID 0xb1) and Q.933 (NLPID 0x08: call reference, codeset shifts, the LMI information elements of codesets 0 and 5). Real captures of the tests tree: heapoverflow-q933_printq,
 * q933-heapoverflow-2, frf15-heapoverflow, frf16_magic_ie-oobr, calm-fast-mac-lookup-heapoverflow and wb-oobr, read with the flags of tests/TESTLIST (the fixture holds the files and the .out
 * texts, timestamps stripped); the ten Frame Relay captures of the IS-IS and ES-IS tests are in isoclns-print.test.ts. Cases built from the C structures say so in their names.
 * Kept from the C: the 2 to 4 byte Q.922 address, `UI xx!` when the byte after the address is not 03 and the Cisco-style ethertype is unknown, `Pad!` / `No pad!`, the NLPID dispatch (IPv4, IPv6,
 * OSI, SNAP, Q.933, FRF.15, PPP), the header line of `-e` and the one printed by the default case, and the truncation marker of the printer that was running (`[|fr]`, `[|mfr]`, `[|q.933]`).
 *
 * Measured with git stash on src/network: 14 of the 15 cases fall (DLT_FRELAY and DLT_MFR were refused); wb-oobr passes either way, its expected text being empty of anything the printer adds (witness).
 * Not ported: the OUIs other than Ethernet (0x000000) and Cisco bridged (0x0000f8) behind NLPID SNAP, which print-llc.c's snap_print hands to other printers (TODO.md).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Entry { name: string; flags: string; hex: string; out: string }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-fr-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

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

const OPEN_GAPS: Readonly<Record<string, string>> = {};

describe('Frame Relay captures of the tcpdump 4.99.4 tests tree', () => {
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
const savefile = (link: number, data: number[]): Uint8Array => Uint8Array.from([
  ...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(link, 4),
  ...le(1, 4), ...le(0, 4), ...le(data.length, 4), ...le(data.length, 4), ...data,
]);
const FRELAY = 107;
const MFR = 182;
const frame = (...payload: number[]): number[] => [0x18, 0x41, 0x03, ...payload];
const datagram = [0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 4, 210, 22, 46, 0, 8, 0, 0];

describe('Frame Relay, built from print-fr.c', () => {
  it('hand-built: an IPv4 NLPID prints the datagram, and -e adds the Q.922 header with its DLCI and NLPID name', async () => {
    expect(await run(savefile(FRELAY, frame(0xcc, ...datagram)), '')).toEqual(['IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0']);
    expect(await run(savefile(FRELAY, frame(0xcc, ...datagram)), '-e')).toEqual([
      'Q.922, hdr-len 2, DLCI 100, Flags [none], NLPID IPv4 (0xcc), length 32: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0',
    ]);
  });

  it('hand-built: a pad byte after the control byte is flagged when the address is not three bytes long', async () => {
    expect(await run(savefile(FRELAY, frame(0x00, 0x08, 0, 0x7d, 0x51, 1, 0, 0x53, 2, 5, 9)), '-v')).toEqual([
      'Pad! Q.933, CCITT, codeset 0, Status Reply (0x7d), length 9',
      '\tCCITT Report Type IE (0x51), length 1: Full Status (0)',
      '\tCCITT Link Verify IE (0x53), length 2: TX Seq:   5, RX Seq:   9',
    ]);
  });

  it('hand-built: Q.933 without -v keeps the link verify and the PVC status, which are the interesting ones', async () => {
    expect(await run(savefile(FRELAY, frame(0x08, 0, 0x75, 0x51, 1, 1, 0x53, 2, 5, 9)), '')).toEqual(['Q.933, CCITT, codeset 0, Status Enquiry, TX Seq:   5, RX Seq:   9, length 9']);
    expect(await run(savefile(FRELAY, frame(0x08, 0, 0x7d, 0x57, 3, 0x04, 0x86, 0x82)), '-v')).toEqual([
      'Q.933, CCITT, codeset 0, Status Reply (0x7d), length 7',
      '\tCCITT PVC Status IE (0x57), length 3: DLCI 64: status Active',
    ]);
  });

  it('hand-built: an FRF.15 fragment prints its sequence number and flags', async () => {
    expect(await run(savefile(FRELAY, frame(0xb1, 0xc3, 0x05, 1, 2, 3)), '')).toEqual(['FRF.15, seq 0x105, Flags [Begin, End],Interface Fragmentation, length 5']);
  });

  it('hand-built: an NLPID without a printer is described by its header line and dumped', async () => {
    const output = await run(savefile(FRELAY, frame(0x77, 1, 2, 3)), '');
    expect(output[0]).toBe('Q.922, hdr-len 2, DLCI 100, Flags [none], NLPID unknown (0x77), length 7: ');
    expect(output[1]).toContain('0x0000:  0102 03');
  });

  it('hand-built: -q shortens the header line to the DLCI and the length', async () => {
    const output = await run(savefile(FRELAY, frame(0x77, 1, 2, 3)), '-q');
    expect(output[0]).toBe('Q.922, DLCI 100, length 7: ');
  });
});

describe('Multi-Link Frame Relay, built from print-fr.c', () => {
  const hello = [0xe0, 0, 4, 1, 4, 0x41, 0x42, 3, 6, 0xde, 0xad, 0xbe, 0xef];

  it('hand-built: a control frame names its message, and -v walks the information elements', async () => {
    expect(await run(savefile(MFR, hello), '')).toEqual(['FRF.16 Control, Flags [Begin, End, Control], Hello, length 13']);
    expect(await run(savefile(MFR, hello), '-v')).toEqual([
      'FRF.16 Control, Flags [Begin, End, Control], Hello, length 13',
      '\tIE Bundle ID (1), length 4: AB',
      '\tIE Magic Number (3), length 6: 0xdeadbeef',
    ]);
  });

  it('hand-built: a whole-packet fragment prints its sequence number and then the Frame Relay frame', async () => {
    expect(await run(savefile(MFR, [0xc0, 7, ...frame(0xcc, ...datagram)]), '')).toEqual([
      'FRF.16 Frag, seq 7, Flags [Begin, End], IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0',
    ]);
  });

  it('hand-built: a middle fragment is dumped', async () => {
    const output = await run(savefile(MFR, [0x00, 7, 1, 2, 3]), '');
    expect(output[0]).toBe('FRF.16 Frag, seq 7, Flags [none]');
    expect(output[1]).toContain('0x0000:  0007 0102 03');
  });
});

