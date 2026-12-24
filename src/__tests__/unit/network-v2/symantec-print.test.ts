/**
 * print-symantec.c at tcpdump 4.99.4 (Symantec Enterprise Firewall, LINKTYPE_SYMANTEC_FIREWALL 99) read through `tcpdump -r`. The tests tree holds no capture of this link type, so every
 * record is built from the structure and the format strings of print-symantec.c and says so in its name. Kept from the C: a 44-byte header whose EtherType sits at offset 6, the header
 * text `ethertype <name> (0x%04x), length N: ` printed first under -e and, otherwise, only when the EtherType has no printer, `-q` replaces it with the bare name (or `Unknown Ethertype
 * (0x%04x)`), an EtherType of 1500 or less is `invalid ethertype N`, N is the length off the wire, the data of an unknown EtherType is dumped in hexadecimal and ASCII unless -x is given,
 * a record cut inside the header ends with ` [|symantec]`. Measured with git stash on the sources: all the cases fall (the link type was not printed at all).
 */
import { describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

function le(value: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
}

function savefile(records: { data: number[]; originalLength?: number }[]): Uint8Array {
  const bytes = [...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(99, 4)];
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

const udp = [0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 0x04, 0xd2, 0x16, 0x2e, 0, 8, 0, 0];
const record = (etherType: number, payload: number[]): number[] => [1, 2, 3, 4, 5, 6, etherType >> 8, etherType & 255, ...new Array(36).fill(0xaa), ...payload];

describe('Symantec firewall records, built from print-symantec.c', () => {
  it('hand-built: without -e an IPv4 datagram is printed without a link header', async () => {
    expect((await run(savefile([{ data: record(0x0800, udp) }]), '')).at(-1)).toBe('IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: -e prints the EtherType and the length off the wire before the datagram', async () => {
    const data = record(0x0800, udp);
    expect((await run(savefile([{ data }]), '-e')).at(-1)).toBe(`ethertype IPv4 (0x0800), length ${data.length}: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0`);
  });

  it('hand-built: -q -e keeps the name and drops the hexadecimal value and the word ethertype', async () => {
    const data = record(0x0800, udp);
    expect((await run(savefile([{ data }]), '-q -e')).at(-1)).toBe(`IPv4, length ${data.length}: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0`);
  });

  it('hand-built: an EtherType without a printer prints the header, then the data in hexadecimal and ASCII', async () => {
    const data = record(0x2000, [1, 2, 3, 4]);
    expect((await run(savefile([{ data }]), '')).slice(-2)).toEqual([`ethertype Unknown (0x2000), length ${data.length}: `, '\t0x0000:  0102 0304                                ....']);
  });

  it('hand-built: -q gives an unknown EtherType the long name Unknown Ethertype', async () => {
    const data = record(0x2000, [1, 2, 3, 4]);
    expect((await run(savefile([{ data }]), '-q')).slice(-2)[0]).toBe(`Unknown Ethertype (0x2000), length ${data.length}: `);
  });

  it('hand-built: an EtherType of 1500 or less is invalid and its data is dumped', async () => {
    const data = record(0x0100, [9, 8, 7, 6]);
    expect((await run(savefile([{ data }]), '')).slice(-2)).toEqual([`invalid ethertype 256, length ${data.length}: `, '\t0x0000:  0908 0706                                ....']);
  });

  it('hand-built: with -e the header is printed once for an unknown EtherType', async () => {
    const data = record(0x2000, [1, 2, 3, 4]);
    const lines = await run(savefile([{ data }]), '-e');
    expect(lines.filter((line) => line.includes('ethertype Unknown'))).toHaveLength(1);
  });

  it('hand-built: a record shorter than the 44-byte header is the truncation mark', async () => {
    expect((await run(savefile([{ data: new Array(30).fill(0), originalLength: 100 }]), '')).at(-1)).toBe(' [|symantec]');
  });
});
