/**
 * print-llc.c at tcpdump 4.99.4 (llc_print and snap_print): the 802.2 LLC header of an 802.3 frame, whatever SAPs it carries. Real captures of the tests tree: llc-xid-heapoverflow (-v) and
 * macsec-snap (-e), whose MACsec payload is an LLC/SNAP frame (the fixture holds the files and the texts of the .out files, timestamps stripped). Cases built from the C structures say so in their
 * names. Kept from the C: U frames (`Unnumbered, xid, Flags [Command], length N`, the XID format identifier and its two bytes), supervisory and information frames with their little-endian
 * 16-bit control field, `Unknown DSAP 0x..` / `Unknown SSAP 0x..` names, the addresses before the SAP name when `-e` is absent, SNAP with an Ethernet OUI (printed through the ethertype printers)
 * and with another OUI (`SNAP, oui Unknown (0x....), pid Unknown (0x....), length N:` and the raw dump), and the `-e` header `LLC, dsap ... ctrl 0x..:`.
 *
 * Measured with git stash on src/network: 8 of the 10 passing cases fall (every LLC frame without a dedicated printer used to print `ethertype Unknown`); macsec-snap and the truncation case pass either way (witnesses: the SNAP
 * frame inside MACsec and the `[|llc]` line were already handled by their own branches). llc-xid-heapoverflow is DLT_ATM_RFC1483 and waits for print-atm.c.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Entry { name: string; flags: string; hex: string; out: string }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-llc-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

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

const OPEN_GAPS: Readonly<Record<string, string>> = { 'llc-xid-heapoverflow': 'DLT_ATM_RFC1483 (print-atm.c) is not ported' };

describe('LLC captures of the tcpdump 4.99.4 tests tree', () => {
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
const savefile = (data: number[]): Uint8Array => Uint8Array.from([
  ...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(1, 4),
  ...le(1, 4), ...le(0, 4), ...le(data.length, 4), ...le(data.length, 4), ...data,
]);
const llcFrame = (...payload: number[]): number[] => [0x01, 0x80, 0xc2, 0, 0, 0x14, 0, 1, 2, 3, 4, 5, ...be(payload.length, 2), ...payload];
const datagram = [0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 4, 210, 22, 46, 0, 8, 0, 0];

describe('print-llc.c, built from the C structures', () => {
  it('hand-built: an XID command with its format identifier prints its two parameter bytes', async () => {
    expect(await run(savefile(llcFrame(0x00, 0x01, 0xbf, 0x81, 0x01, 0x02)), '')).toEqual([
      '00:01:02:03:04:05 > 01:80:c2:00:00:14 Null Unnumbered, xid, Flags [Final], length 6: 01 02',
    ]);
  });

  it('hand-built: unknown SAPs are named by their number, and a TEST frame dumps its payload', async () => {
    const output = await run(savefile(llcFrame(0x30, 0x40, 0xe3, 9, 9)), '');
    expect(output[0]).toBe('00:01:02:03:04:05 Unknown SSAP 0x40 > 01:80:c2:00:00:14 Unknown DSAP 0x30 Unnumbered, test, Flags [Command], length 5');
    expect(output[1]).toContain('0x0000:  3040 e309 09');
  });

  it('hand-built: a supervisory frame reads its 16-bit control field little-endian', async () => {
    const output = await run(savefile(llcFrame(0x04, 0x05, 0x05, 0x06)), '');
    expect(output).toEqual(['00:01:02:03:04:05 > 01:80:c2:00:00:14 SNA Supervisory, Receiver not Ready, rcv seq 3, Flags [Response], length 4']);
  });

  it('hand-built: an information frame names its sequence numbers', async () => {
    const output = await run(savefile(llcFrame(0x04, 0x05, 0x04, 0x02, 1, 2)), '');
    expect(output[0]).toBe('00:01:02:03:04:05 > 01:80:c2:00:00:14 SNA Information, send seq 2, rcv seq 1, Flags [Response], length 6');
  });

  it('hand-built: the RFC 948 IP SAP prints the datagram', async () => {
    expect(await run(savefile(llcFrame(0x06, 0x06, 0x03, ...datagram)), '')).toEqual(['IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0']);
  });

  it('hand-built: SNAP with the Ethernet OUI hands the ethertype to its printer', async () => {
    expect(await run(savefile(llcFrame(0xaa, 0xaa, 0x03, 0, 0, 0, 0x08, 0x00, ...datagram)), '')).toEqual(['IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0']);
  });

  it('hand-built: SNAP with an OUI nobody prints is described and dumped', async () => {
    const output = await run(savefile(llcFrame(0xaa, 0xaa, 0x03, 0x12, 0x34, 0x56, 0x78, 0x9a, 1, 2)), '');
    expect(output[0]).toBe('00:01:02:03:04:05 > 01:80:c2:00:00:14 SNAP, oui Unknown (0x123456), pid Unknown (0x789a), length 2: ');
    expect(output[1]).toContain('0x0000:  aaaa 0312 3456 789a 0102');
  });

  it('hand-built: -e prints the LLC header with the control field in hex, then the SNAP header', async () => {
    const output = await run(savefile(llcFrame(0xaa, 0xaa, 0x03, 0, 0, 0, 0x08, 0x00, ...datagram)), '-e');
    expect(output).toEqual([
      '00:01:02:03:04:05 > 01:80:c2:00:00:14, 802.3, length 36: LLC, dsap SNAP (0xaa) Individual, ssap SNAP (0xaa) Command, ctrl 0x03: oui Ethernet (0x000000), ethertype IPv4 (0x0800), length 28: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0',
    ]);
  });

  it('hand-built: a frame shorter than an LLC header is a truncation', async () => {
    const output = await run(savefile(llcFrame(0x42, 0x42)), '');
    expect(output[0]).toBe(' [|llc]');
  });
});

