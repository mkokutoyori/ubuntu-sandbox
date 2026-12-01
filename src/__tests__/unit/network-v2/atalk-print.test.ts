/**
 * print-atalk.c at tcpdump 4.99.4: AppleTalk (EtherTalk DDP behind ethertype 0x809b, AARP behind 0x80f3, LocalTalk LLAP behind DLT_LTALK and the AppleTalk type of ARCNET). Real captures of the tests
 * tree: heapoverflow-atalk_print, heapoverflow-atalk_2, aarp-heapoverflow-1 and aarp-heapoverflow-2 (-v); the fixture holds the files and the .out texts, timestamps stripped. Cases built from the C
 * structures say so in their names. Kept from the C: `AT` before the DDP addresses without -e, `et1` before them under -v, addresses as `net.node` (or `net` when the node is 255; the C never
 * loads /etc/atalk.names because its `first` flag starts at 1), well-known sockets named (`rtmp`, `nis`, `echo`, `zip`) unless -n, NBP lookups and replies with their counted strings and anomaly
 * brackets, ATP requests, responses and releases with their bitmap, `at-#N` for a DDP type without a name, AARP who-has, reply and probe, and the truncation markers of the protocol that was running.
 *
 * Measured with git stash on src/network: the 4 captures and the 7 hand-built cases all fall (ethertypes 0x809b and 0x80f3 and DLT_LTALK were not printed). The run helper passes -n, so the socket names
 * printed without it (`rtmp`, `nis`, `echo`, `zip`) are not exercised here.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Entry { name: string; flags: string; hex: string; out: string }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-atalk-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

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

describe('AppleTalk captures of the tcpdump 4.99.4 tests tree', () => {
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
const savefile = (link: number, data: number[]): Uint8Array => Uint8Array.from([
  ...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(link, 4),
  ...le(1, 4), ...le(0, 4), ...le(data.length, 4), ...le(data.length, 4), ...data,
]);
const ETHERNET = 1;
const ARCNET = 7;
const LOCALTALK = 114;
const ethernet = (type: number, payload: number[]): number[] => [0x09, 0, 7, 255, 255, 255, 0, 0xaa, 0, 0, 1, 2, ...be(type, 2), ...payload];
const ddp = (dstNet: number, srcNet: number, dstNode: number, srcNode: number, dstSkt: number, srcSkt: number, type: number, body: number[]): number[] => [
  ...be(13 + body.length, 2), 0, 0, ...be(dstNet, 2), ...be(srcNet, 2), dstNode, srcNode, dstSkt, srcSkt, type, ...body,
];
const text = (value: string): number[] => [value.length, ...[...value].map((character) => character.charCodeAt(0))];
const name = (object: string, type: string, zone: string): number[] => [...text(object), ...text(type), ...text(zone)];
const tuple = (net: number, node: number, socket: number, enumerator: number): number[] => [...be(net, 2), node, socket, enumerator];
const lookup = ddp(0, 7, 255, 9, 2, 2, 2, [0x21, 5, ...tuple(7, 9, 2, 0), ...name('Mac', 'AFPServer', '*')]);
const aarp = (op: number): number[] => [...be(1, 2), ...be(0x809b, 2), 6, 4, ...be(op, 2), 0x08, 0, 7, 1, 2, 3, 0, 0, 8, 10, 0, 0, 0, 0, 0, 0, 0, 0, 9, 11];

describe('print-atalk.c, built from the C structures', () => {
  it('hand-built: an NBP lookup prints its counted strings and the numeric socket of the -n option', async () => {
    expect(await run(savefile(ETHERNET, ethernet(0x809b, lookup)), '-nn')).toEqual(['AT 7.9.2 > 0.2:  nbp-lkup 5: "Mac:AFPServer@*"']);
  });

  it('hand-built: -v puts et1 first, an NBP reply names its tuples and flags a socket different from the source', async () => {
    const reply = ddp(7, 8, 9, 10, 2, 2, 2, [0x31, 5, ...tuple(8, 10, 250, 1), ...name('Srv', 'LaserWriter', 'Zone')]);
    expect(await run(savefile(ETHERNET, ethernet(0x809b, reply)), '-nn -v')).toEqual(['et1 AT 8.10.2 > 7.9.2:  nbp-reply 5: "Srv:LaserWriter@Zone" 250']);
  });

  it('hand-built: ATP requests, responses and releases print their transaction, bitmap and flags', async () => {
    const atp = (...body: number[]): number[] => ethernet(0x809b, ddp(7, 8, 9, 10, 128, 129, 3, body));
    expect(await run(savefile(ETHERNET, atp(0x60, 0x05, 0x12, 0x34, 0, 0, 0, 1)), '-nn')).toEqual(['AT 8.10.129 > 7.9.128:  atp-req  4660<0,2> 0x1']);
    expect(await run(savefile(ETHERNET, atp(0x90, 0x03, 0x12, 0x34, 0xde, 0xad, 0xbe, 0xef, 1, 2)), '-nn')).toEqual(['AT 8.10.129 > 7.9.128:  atp-resp*4660:3 (2) 0xdeadbeef']);
    expect(await run(savefile(ETHERNET, atp(0xf8, 0xff, 0x12, 0x34, 0, 0, 0, 0)), '-nn')).toEqual(['AT 8.10.129 > 7.9.128:  atp-rel  4660<0-7>[XO,EOM,STS]']);
  });

  it('hand-built: a DDP type without a name is #N, a known one is named, and -e keeps only the Ethernet header before the addresses', async () => {
    expect(await run(savefile(ETHERNET, ethernet(0x809b, ddp(7, 8, 9, 10, 128, 129, 77, [1, 2, 3]))), '-nn')).toEqual(['AT 8.10.129 > 7.9.128:  at-#77 3']);
    expect(await run(savefile(ETHERNET, ethernet(0x809b, ddp(7, 8, 9, 10, 6, 4, 1, [1, 2, 3]))), '-nn -e')).toEqual([
      '00:aa:00:00:01:02 > 09:00:07:ff:ff:ff, ethertype Appletalk (0x809b), length 30: 8.10.4 > 7.9.6:  at-rtmp 3',
    ]);
  });

  it('hand-built: AARP says who-has, reply and probe, and anything else its raw fields', async () => {
    expect(await run(savefile(ETHERNET, ethernet(0x80f3, aarp(1))), '-nn')).toEqual(['aarp who-has 9.11 tell 8.10']);
    expect(await run(savefile(ETHERNET, ethernet(0x80f3, aarp(2))), '-nn')).toEqual(['aarp reply 8.10 is-at 08:00:07:01:02:03']);
    expect(await run(savefile(ETHERNET, ethernet(0x80f3, aarp(3))), '-nn')).toEqual(['aarp probe 9.11 tell 8.10']);
    expect(await run(savefile(ETHERNET, ethernet(0x80f3, aarp(9))), '-nn')).toEqual(['aarp len 28 op 9 htype 1 ptype 0x809b halen 6 palen 4']);
  });

  it('hand-built: LocalTalk prints the LLAP header, with the short DDP form, and an unknown LAP type', async () => {
    expect(await run(savefile(LOCALTALK, [9, 8, 2, ...lookup]), '-nn')).toEqual(['7.9.2 > 0.2: nbp-lkup 5: "Mac:AFPServer@*"']);
    expect(await run(savefile(LOCALTALK, [9, 8, 1, 0, 6, 0x81, 0x82, 1, 2, 3]), '-nn')).toEqual(['0.8.130 > 0.9.129: at-rtmp 2']);
    expect(await run(savefile(LOCALTALK, [9, 8, 77, 1]), '-nn')).toEqual(['8 > 9 at-lap#77 1']);
  });

  it('hand-built: the AppleTalk type of ARCNET goes to the same printer', async () => {
    expect(await run(savefile(ARCNET, [5, 6, 221, 0, 0, 0, ...lookup]), '-nn -v')).toEqual(['et1 AT 7.9.2 > 0.2:  nbp-lkup 5: "Mac:AFPServer@*"']);
  });
});
