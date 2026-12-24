/**
 * print-chdlc.c at tcpdump 4.99.4 (Cisco HDLC, LINKTYPE_C_HDLC 104, with SLARP) read through `tcpdump -r`. Real captures of the tests tree: chdlc-slarp.pcap and chdlc-slarp-short.pcap (one SLARP
 * keepalive each, with and without the uptime), HDLC.pcap (38 records: keepalives, ICMP echoes, a CDP frame the C calls `unknown CHDLC protocol (0x2000)`) and the fuzzed hoobr_chdlc_print.pcap (26
 * records, a nanosecond file whose link type carries extension bits, the last one cut inside the header); the fixture holds the files and the texts of hdlc1, hdlc2, hdlc3 and hoobr_chdlc_print.out.
 * Records are built from the structures and format strings of print-chdlc.c for the cases the captures do not reach and say so in their names. Kept from the C: the address byte prints as unicast
 * (0x0f), bcast (0x8f) or its hexadecimal value under -e, an unknown protocol prints its number only without -e, SLARP request, reply and keepalive have their own text, a reply carries address and
 * mask, a keepalive shorter than 18 bytes has no uptime, -v adds the trailing-junk count, an unknown code dumps the rest in hexadecimal, a SLARP body shorter than 14 bytes ends with
 * ` [|chdlc_slarp]` and a record shorter than the 4-byte header with ` [|chdlc]`; the ISO protocol (0xfefe) needs the IS-IS printer that this simulator does not have and refuses the way the BSD
 * link types do. Measured with git stash on the sources: the four real captures and every hand-built case fall ("link-layer printer" refusal).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Capture { capture: string; hex: string; runs: { flags: string; texts: string[] }[] }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-chdlc-vectors-4.99.4.json', import.meta.url), 'utf8')) as Capture[];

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

function savefile(records: { data: number[]; originalLength?: number }[]): Uint8Array {
  const bytes = [...le32(0xa1b2c3d4), ...le16(2), ...le16(4), ...le32(0), ...le32(0), ...le32(65535), ...le32(104)];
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

describe('Cisco HDLC real captures of tcpdump 4.99.4', () => {
  for (const capture of real) {
    it(`prints ${capture.capture} like the real tool`, async () => {
      expect(await run(bytesOf(capture.hex), capture.runs[0].flags)).toEqual(capture.runs[0].texts);
    });
  }
});

const frame = (cast: number, protocol: number, payload: number[]): number[] => [cast, 0, protocol >> 8, protocol & 255, ...payload];
const slarp = (payload: number[]): number[] => frame(0x0f, 0x8035, payload);
const ipv4 = [0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 0x04, 0xd2, 0x16, 0x2e, 0, 8, 0, 0];

describe('Cisco HDLC records, built from print-chdlc.c', () => {
  it('hand-built: a SLARP request prints its length and its name', async () => {
    const lines = await run(savefile([{ data: slarp([...word(0), ...new Array(10).fill(0)]) }]), '');
    expect(lines.at(-1)).toBe('SLARP (length: 14), request');
  });

  it('hand-built: a SLARP reply prints the address and the mask', async () => {
    const lines = await run(savefile([{ data: slarp([...word(1), 10, 0, 0, 1, 255, 255, 255, 0, 0, 0]) }]), '');
    expect(lines.at(-1)).toBe('SLARP (length: 14), reply 10.0.0.1/255.255.255.0');
  });

  it('hand-built: -v adds the count of bytes after the uptime of a keepalive', async () => {
    const data = slarp([...word(2), ...word(5), ...word(6), 0xff, 0xff, ...word(1000), 0, 0]);
    expect((await run(savefile([{ data }]), '')).at(-1)).toBe('SLARP (length: 20), keepalive: mineseen=0x00000005, yourseen=0x00000006, reliability=0xffff, link uptime=0d0h0m1s');
    expect((await run(savefile([{ data }]), '-v')).at(-1)).toBe('SLARP (length: 20), keepalive: mineseen=0x00000005, yourseen=0x00000006, reliability=0xffff, link uptime=0d0h0m1s, (trailing junk: 2 bytes)');
  });

  it('hand-built: an unknown SLARP code dumps the rest in hexadecimal', async () => {
    const lines = await run(savefile([{ data: slarp([...word(7), 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) }]), '');
    expect(lines.slice(-2)).toEqual(['SLARP (length: 14), 0x07 unknown', '\t0x0000:  0102 0304 0506 0708 090a']);
  });

  it('hand-built: a SLARP body shorter than 14 bytes ends with the truncation mark', async () => {
    const lines = await run(savefile([{ data: slarp([...word(0), 0, 0]) }]), '');
    expect(lines.at(-1)).toBe('SLARP (length: 6),  [|chdlc_slarp]');
  });

  it('hand-built: -e prints the cast, the EtherType and the whole record length before an IPv4 datagram', async () => {
    const data = frame(0x0f, 0x0800, ipv4);
    expect((await run(savefile([{ data }]), '-e')).at(-1)).toBe(`unicast, ethertype IPv4 (0x0800), length ${data.length}: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0`);
    expect((await run(savefile([{ data }]), '')).at(-1)).toBe('IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: a broadcast address byte is bcast and any other value is hexadecimal', async () => {
    expect((await run(savefile([{ data: frame(0x8f, 0x0800, ipv4) }]), '-e')).at(-1)).toContain('bcast, ethertype IPv4 (0x0800)');
    expect((await run(savefile([{ data: frame(0x42, 0x0800, ipv4) }]), '-e')).at(-1)).toContain('0x42, ethertype IPv4 (0x0800)');
  });

  it('hand-built: an unknown protocol prints its number without -e and only the header with -e', async () => {
    const data = frame(0x0f, 0x2000, [1, 2, 3, 4]);
    expect((await run(savefile([{ data }]), '')).at(-1)).toBe('unknown CHDLC protocol (0x2000)');
    expect((await run(savefile([{ data }]), '-e')).at(-1)).toBe('unicast, ethertype Unknown (0x2000), length 8: ');
  });

  it('hand-built: a record shorter than the four-byte header is the truncation mark', async () => {
    expect((await run(savefile([{ data: [0x0f, 0], originalLength: 40 }]), '')).at(-1)).toBe(' [|chdlc]');
  });

  it('hand-built: the ISO protocol goes to isoclns_print, which names an NLPID it does not know', async () => {
    const pc = new LinuxPC('PC1', 0, 0);
    const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
    vfs.writeFile('/tmp/capture.pcap', bytesToFileText(savefile([{ data: frame(0x0f, 0xfefe, [0xfe, 0xfe, 3]) }])), 0, 0, 0o022);
    expect(await pc.executeCommand('sudo tcpdump -n -r /tmp/capture.pcap')).toContain('OSI NLPID 0xfe unknown, length: 3\n\t0x0000:  fefe 03');
  });
});
