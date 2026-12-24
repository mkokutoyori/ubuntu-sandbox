/**
 * print-bt.c at tcpdump 4.99.4 (Bluetooth HCI H4 with pseudo-header, LINKTYPE_BLUETOOTH_HCI_H4_WITH_PHDR 201). The tests tree holds no capture of this link type, so every record is built
 * from the structure and the format strings of print-bt.c and says so in its name. Kept from the C: the line starts with the lower-case protocol name, a four-byte big-endian pseudo-header
 * whose low bit is the direction (set means in), `, hci length N, direction in|out` only with -e (N is the length off the wire without the pseudo-header), then the HCI data in hexadecimal
 * and ASCII unless -x is given, and a record shorter than the pseudo-header prints the protocol name followed by ` [|bluetooth]`. Measured with git stash on the sources: all the cases fall
 * (the link type was not printed at all).
 */
import { describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

function le(value: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
}

function savefile(records: { data: number[]; originalLength?: number }[], link = 201): Uint8Array {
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

const record = (direction: number, payload: number[]): number[] => [0, 0, 0, direction, ...payload];

describe('Bluetooth H4 records, built from print-bt.c', () => {
  it('hand-built: without -e the protocol name is followed by the HCI data', async () => {
    expect(await run(savefile([{ data: record(1, [1, 2, 3, 4]) }]), '')).toEqual(['bluetooth', '\t0x0000:  0102 0304                                ....']);
  });

  it('hand-built: -e adds the HCI length and the direction taken from the low bit', async () => {
    expect((await run(savefile([{ data: record(1, [1, 2, 3, 4]) }]), '-e'))[0]).toBe('bluetooth, hci length 4, direction in');
    expect((await run(savefile([{ data: record(2, [1, 2, 3, 4]) }]), '-e'))[0]).toBe('bluetooth, hci length 4, direction out');
  });

  it('hand-built: the length is the one off the wire, not the captured one', async () => {
    expect((await run(savefile([{ data: record(0, [1, 2]), originalLength: 20 }]), '-e'))[0]).toBe('bluetooth, hci length 16, direction out');
  });

  it('hand-built: -x replaces the default dump', async () => {
    const lines = await run(savefile([{ data: record(1, [1, 2, 3, 4]) }]), '-x');
    expect(lines[0]).toBe('bluetooth');
    expect(lines.join('\n')).not.toContain('....');
  });

  it('hand-built: a record shorter than the pseudo-header repeats the protocol name in the truncation mark', async () => {
    expect(await run(savefile([{ data: [0, 0], originalLength: 30 }]), '')).toEqual(['bluetooth [|bluetooth]']);
  });
});
