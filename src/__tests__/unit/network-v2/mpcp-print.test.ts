/**
 * print-mpcp.c at tcpdump 4.99.4 (Multi-Point Control Protocol of EPON, EtherType 0x8808) read through `tcpdump -r`. The tests tree holds no capture of MPCP, so every record is built
 * from the structures and format strings of print-mpcp.c and says so in its name. Kept from the C: `MPCP, Opcode <name>`, the timestamp in ticks for every opcode but PAUSE, the length
 * of the Ethernet payload, the detail lines only with -v (grants of a GATE with their flags, the queue sets of a REPORT where the C prints the number of sets instead of the set index,
 * the registration flags through bit tokens that do not clear what they matched), an unknown opcode dumped in hexadecimal, a read past the capture ending in ` [|mpcp]`. Measured with
 * git stash on the sources: all the cases fall (EtherType 0x8808 was not decoded).
 */
import { describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';


function le(value: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
}

function savefile(records: { data: number[]; originalLength?: number }[], link = 1): Uint8Array {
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


const be = (value: number, width: number): number[] => Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * (width - 1 - index))) & 255);
const frame = (payload: number[]): number[] => [0, 1, 2, 3, 4, 5, 0, 6, 7, 8, 9, 10, 0x88, 0x08, ...payload];

describe('MPCP records, built from print-mpcp.c', () => {
  it('hand-built: a PAUSE has no timestamp, and -v adds nothing', async () => {
    const data = frame([...be(1, 2), ...be(0, 4)]);
    expect(await run(savefile([{ data }]), '-v')).toEqual(['MPCP, Opcode Pause, length 6']);
  });

  it('hand-built: a GATE prints its grants and its sync time with -v, its first line without', async () => {
    const data = frame([...be(2, 2), ...be(1000, 4), 0x09, ...be(100, 4), ...be(50, 2), ...be(7, 2)]);
    expect(await run(savefile([{ data }]), '')).toEqual(['MPCP, Opcode Gate, Timestamp 1000 ticks, length 15']);
    expect(await run(savefile([{ data }]), '-v')).toEqual([
      'MPCP, Opcode Gate, Timestamp 1000 ticks, length 15', '\tGrant Numbers 1, Flags [ Discovery ]', '\tGrant #1, Start-Time 100 ticks, duration 50 ticks', '\tSync-Time 7 ticks',
    ]);
  });

  it('hand-built: a GATE without any flag prints a question mark', async () => {
    const data = frame([...be(2, 2), ...be(0, 4), 0x00, ...be(9, 2)]);
    expect((await run(savefile([{ data }]), '-v'))[1]).toBe('\tGrant Numbers 0, Flags [ ? ]');
  });

  it('hand-built: a REPORT names the number of queue sets where the C names the set and walks the bitmap bit by bit', async () => {
    const data = frame([...be(3, 2), ...be(5, 4), 2, 0x05, ...be(10, 2), ...be(20, 2)]);
    expect(await run(savefile([{ data }]), '-v')).toEqual([
      'MPCP, Opcode Report, Timestamp 5 ticks, length 12', '\tTotal Queue-Sets 2', '\t  Queue-Set #2, Report-Bitmap [ Q0, Q2 ]', '\t    Q1 Report, Duration 10 ticks', '\t    Q3 Report, Duration 20 ticks',
    ]);
  });

  it('hand-built: registration flags are bit tokens that keep every token a value contains', async () => {
    const request = frame([...be(4, 2), ...be(0, 4), 3, 5]);
    expect((await run(savefile([{ data: request }]), '-v')).at(-1)).toBe('\tFlags [ Register, De-Register ], Pending-Grants 5');
    const register = frame([...be(5, 2), ...be(0, 4), ...be(16, 2), 4, ...be(77, 2), 2]);
    expect((await run(savefile([{ data: register }]), '-v')).slice(1)).toEqual(['\tAssigned-Port 16, Flags [ NACK ]', '\tSync-Time 77 ticks, Echoed-Pending-Grants 2']);
    const ack = frame([...be(6, 2), ...be(0, 4), 1, ...be(16, 2), ...be(77, 2)]);
    expect((await run(savefile([{ data: ack }]), '-v')).slice(1)).toEqual(['\tEchoed-Assigned-Port 16, Flags [ ACK ]', '\tEchoed-Sync-Time 77 ticks']);
  });

  it('hand-built: an unknown opcode is dumped in hexadecimal with -v', async () => {
    const data = frame([...be(9, 2), ...be(0, 4)]);
    expect(await run(savefile([{ data }]), '-v')).toEqual(['MPCP, Opcode Unknown (9), Timestamp 0 ticks, length 6', '\t0x0000:  0009 0000 0000']);
  });

  it('hand-built: a record cut inside the detail ends with the truncation mark', async () => {
    const data = frame([...be(2, 2), ...be(1000, 4), 0x09, 0, 0]);
    expect((await run(savefile([{ data }]), '-v')).at(-1)).toContain('[|mpcp]');
  });
});
