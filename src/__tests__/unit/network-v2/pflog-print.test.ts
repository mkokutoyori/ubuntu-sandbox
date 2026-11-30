/**
 * print-pflog.c at tcpdump 4.99.4 (OpenBSD pf log, LINKTYPE_PFLOG 117), built on Linux so only the platform-independent entries of the reason, action and direction tables exist. The tests
 * tree holds no capture of this link type, so every record is built from pflog.h and the format strings of print-pflog.c and says so in its name. Kept from the C: the header length byte
 * (at least 45, rounded up to a multiple of 4), the 64-byte structure that must be fully captured, `rule N/` or `rule N.ruleset.M/` according to the sub-rule, the first entry that matches a
 * table value wins (value 4 is `3(short)` and `4(normalize)` can never be printed), an unknown value is `unkn(N)`, the text is printed with -e or when the address family has no printer
 * (then followed by the data in hexadecimal and ASCII), `[pflog: invalid header length!]` for a length byte under 45 and ` [|pflog]` for a cut record. Measured with git stash on the
 * sources: all the cases fall (the link type was not printed at all).
 */
import { describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

function le(value: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
}

function savefile(records: { data: number[]; originalLength?: number }[]): Uint8Array {
  const bytes = [...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(117, 4)];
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
const udp6 = [0x60, 0, 0, 0, 0, 8, 17, 64, ...new Array(15).fill(0), 1, ...new Array(15).fill(0), 2, 0x04, 0xd2, 0x16, 0x2e, 0, 8, 0, 0];
const be = (value: number): number[] => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
const text = (value: string, width: number): number[] => [...Array.from(value, (c) => c.charCodeAt(0)), ...new Array(width - value.length).fill(0)];
interface Fields { length?: number; af?: number; action?: number; reason?: number; rule?: number; subrule?: number; ruleset?: string; direction?: number }
const header = (f: Fields = {}): number[] => [
  f.length ?? 61, f.af ?? 2, f.action ?? 0, f.reason ?? 0, ...text('em0', 16), ...text(f.ruleset ?? '', 16), ...be(f.rule ?? 5), ...be(f.subrule ?? 0xffffffff),
  ...be(0), ...be(0), ...be(0), ...be(0), f.direction ?? 1, 0, 0, 0,
];
const IP = 'IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0';
const PLAIN = '10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0';

describe('pflog records, built from print-pflog.c', () => {
  it('hand-built: without -e the datagram is printed alone', async () => {
    expect((await run(savefile([{ data: [...header(), ...udp] }]), '')).at(-1)).toBe(IP);
  });

  it('hand-built: -e prints the rule, the reason, the action, the direction and the interface', async () => {
    expect((await run(savefile([{ data: [...header(), ...udp] }]), '-e')).at(-1)).toBe(`rule 5/0(match): pass in on em0: ${PLAIN}`);
  });

  it('hand-built: a sub-rule prints the rule set between the numbers', async () => {
    const data = [...header({ subrule: 3, ruleset: 'anchor', action: 1, direction: 2, reason: 9 }), ...udp];
    expect((await run(savefile([{ data }]), '-e')).at(-1)).toBe(`rule 5.anchor.3/9(proto-cksum): block out on em0: ${PLAIN}`);
  });

  it('hand-built: value 4 is the first table entry that matches, 3 is unknown, so is the action 3 and the direction 9', async () => {
    const four = (await run(savefile([{ data: [...header({ reason: 4 }), ...udp] }]), '-e')).at(-1)!;
    expect(four).toContain('3(short): ');
    const odd = (await run(savefile([{ data: [...header({ reason: 3, action: 3, direction: 9 }), ...udp] }]), '-e')).at(-1)!;
    expect(odd).toBe(`rule 5/unkn(3): unkn(3) unkn(9) on em0: ${PLAIN}`);
  });

  it('hand-built: the length byte is rounded up to a multiple of four before the datagram', async () => {
    const data = [...header({ length: 61 }), ...udp];
    expect((await run(savefile([{ data }]), '')).at(-1)).toBe(IP);
  });

  it('hand-built: families 24, 28 and 30 are IPv6', async () => {
    for (const af of [24, 28, 30]) {
      const line = (await run(savefile([{ data: [...header({ af }), ...udp6] }]), '')).at(-1)!;
      expect(line.startsWith('IP6 ')).toBe(true);
    }
  });

  it('hand-built: another family prints the text once, then the data in hexadecimal and ASCII', async () => {
    const lines = await run(savefile([{ data: [...header({ af: 99 }), 1, 2, 3, 4] }]), '');
    expect(lines.slice(-2)).toEqual(['rule 5/0(match): pass in on em0: ', '\t0x0000:  0102 0304                                ....']);
  });

  it('hand-built: a length byte under 45 is an invalid header', async () => {
    expect((await run(savefile([{ data: [...header({ length: 30 }), ...udp] }]), '')).at(-1)).toBe('[pflog: invalid header length!]');
  });

  it('hand-built: a record shorter than the header is cut, and so is one that stops before the 64 bytes of the structure', async () => {
    expect((await run(savefile([{ data: header().slice(0, 40), originalLength: 100 }]), '')).at(-1)).toBe(' [|pflog]');
    expect((await run(savefile([{ data: header({ length: 45 }).slice(0, 50), originalLength: 100 }]), '')).at(-1)).toBe(' [|pflog]');
  });
});
