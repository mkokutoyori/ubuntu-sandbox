/**
 * print-sl.c at tcpdump 4.99.4 (SLIP, LINKTYPE_SLIP 8, with the 16-byte BPF pseudo header and the Van Jacobson compressed headers of slcompress.h) read through `tcpdump -r`. Real captures of
 * the tests tree: slip-bad-direction.pcap (-v -e), slip-compressed_sl_print-oobr.pcap and slip-sliplink_print-oobr.pcap (-e), three fuzzed files, one record each; the fixture holds the files
 * and the texts of the three .out files. Records are built from the structures and format strings of print-sl.c for the cases the captures do not reach and say so in their names. Kept from
 * the C: the direction byte and the compression type are printed only under -e, an invalid direction prints its value and stops, an uncompressed TCP header records the connection and the
 * length of the data, compressed headers print their connection (or `*`), the special forms `*SA+N` and `*S+N` with the length remembered for the connection and the direction, and the
 * changes U=, W, A+, S+, I+, the lengths are computed in unsigned arithmetic, a cut inside a header ends with ` [|slip]`, an IP version other than 4 and 6 prints `ip vN`; the BSD/OS flavour (link type 102, sl_bsdos_if_print) skips the pseudo header text altogether and hands every datagram to the IPv4 printer. Measured with git
 * stash on the sources: the three real runs and every hand-built case fall ("link-layer printer" refusal).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Capture { capture: string; hex: string; runs: { flags: string; texts: string[] }[] }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-slip-vectors-4.99.4.json', import.meta.url), 'utf8')) as Capture[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

function le32(value: number): number[] {
  return [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255];
}

function le16(value: number): number[] {
  return [value & 255, (value >>> 8) & 255];
}

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function savefile(records: { data: number[]; originalLength?: number }[], linkType = 8): Uint8Array {
  const bytes = [...le32(0xa1b2c3d4), ...le16(2), ...le16(4), ...le32(0), ...le32(0), ...le32(65535), ...le32(linkType)];
  for (const record of records) bytes.push(...le32(1_000_000), ...le32(0), ...le32(record.data.length), ...le32(record.originalLength ?? record.data.length), ...record.data);
  return Uint8Array.from(bytes);
}

async function run(file: Uint8Array, flags: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  const output = await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`);
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map((line) => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, ''));
}

describe('SLIP real captures of tcpdump 4.99.4', () => {
  for (const capture of real) {
    it(`prints ${capture.capture}.pcap with ${capture.runs[0].flags} like the real tool`, async () => {
      expect(await run(bytesOf(capture.hex), capture.runs[0].flags)).toEqual(capture.runs[0].texts);
    });
  }
});


const header = (direction: number, chdr: number[]): number[] => [direction, ...chdr, ...new Array(15 - chdr.length).fill(0)];
const ipTcp = (payload: number[]): number[] => [0x45, 0, 0, 40 + payload.length, 0, 1, 0, 0, 64, 6, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 0x04, 0xd2, 0x16, 0x2e, 0, 0, 0, 1, 0, 0, 0, 0, 0x50, 0x10, 0x20, 0, 0, 0, 0, 0, ...payload];
const slip = (direction: number, chdr: number[], ip: number[]): number[] => [...header(direction, chdr), ...ip];

describe('SLIP records, built from print-sl.c', () => {
  it('hand-built: without -e only the IP datagram is printed', async () => {
    const data = slip(0, [0x40], ipTcp([1, 2, 3, 4]));
    expect((await run(savefile([{ data }]), '')).at(-1)).toBe('IP 10.0.0.1.1234 > 10.0.0.2.5678: Flags [.], seq 1:5, ack 0, win 8192, length 4');
  });

  it('hand-built: -e prints the direction, the type and the length with the pseudo header', async () => {
    const data = slip(1, [0x40], ipTcp([1, 2, 3, 4]));
    expect((await run(savefile([{ data }]), '-e')).at(-1)).toBe(`O ip ${data.length}: 10.0.0.1.1234 > 10.0.0.2.5678: Flags [.], seq 1:5, ack 0, win 8192, length 4`);
    expect((await run(savefile([{ data: slip(0, [0x40], ipTcp([])) }]), '-e')).at(-1)).toContain('I ip 56: ');
  });

  it('hand-built: an uncompressed TCP header prints the connection taken from the protocol field of the pseudo header', async () => {
    const data = slip(0, [0x70, 0, 0, 0, 0, 0, 0, 0, 0, 7], ipTcp([1, 2, 3]));
    expect((await run(savefile([{ data }]), '-e')).at(-1)).toBe('I utcp 7: 10.0.0.1.1234 > 10.0.0.2.5678: Flags [.], seq 1:4, ack 0, win 8192, length 3');
  });

  it('hand-built: a compressed header without a connection and with changes prints them, then the data length and the size of the compressed header', async () => {
    const data = slip(0, [0x87, 0, 0, 5, 3, 2], ipTcp([1, 2, 3]));
    expect((await run(savefile([{ data }]), '-e')).at(-1)).toContain('I ctcp * U=5 W+3 A+2 3 (6): ');
  });

  it('hand-built: the special forms reuse the length remembered by an uncompressed header of the same connection and direction', async () => {
    const first = slip(0, [0x70, 0, 0, 0, 0, 0, 0, 0, 0, 9], ipTcp([1, 2, 3, 4, 5]));
    const second = slip(0, [0xcb, 9, 0, 0], ipTcp([1]));
    const lines = await run(savefile([{ data: first }, { data: second }]), '-e');
    expect(lines.at(-1)).toContain('I ctcp 9 *SA+5 1 (4): ');
  });

  it('hand-built: an invalid direction is printed and the rest of the pseudo header is not read', async () => {
    const data = slip(9, [0x70, 0, 0, 0, 0, 0, 0, 0, 0, 7], ipTcp([]));
    expect((await run(savefile([{ data }]), '-e')).at(-1)).toBe('Invalid direction 9 utcp 7: 10.0.0.1.1234 > 10.0.0.2.5678: Flags [.], ack 0, win 8192, length 0');
  });

  it('hand-built: an unknown compression type prints slip-N!', async () => {
    const data = slip(0, [0x10], ipTcp([]));
    expect((await run(savefile([{ data }]), '-e')).at(-1)).toContain('I slip-16!: ');
  });

  it('hand-built: an IP version other than 4 and 6 prints ip vN', async () => {
    const data = slip(0, [0x40], [0x95, 0, 0, 0]);
    expect((await run(savefile([{ data }]), '')).at(-1)).toBe('ip v9');
  });

  it('hand-built: the BSD/OS flavour (link type 102) prints the datagram only, even under -e and whatever the version byte says', async () => {
    const data = slip(1, [0x40], ipTcp([1, 2, 3, 4]));
    expect((await run(savefile([{ data }], 102), '-e')).at(-1)).toBe('10.0.0.1.1234 > 10.0.0.2.5678: Flags [.], seq 1:5, ack 0, win 8192, length 4');
    expect((await run(savefile([{ data: slip(0, [0x40], [0x95, 0, 0, 0]) }], 102), ''))).toEqual(['IP9 (invalid)']);
  });

  it('hand-built: a record shorter than the pseudo header is the truncation mark', async () => {
    expect((await run(savefile([{ data: [0, 0x40, 0], originalLength: 60 }]), '')).at(-1)).toBe(' [|slip]');
  });
});
