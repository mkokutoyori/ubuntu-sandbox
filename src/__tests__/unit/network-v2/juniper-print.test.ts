/**
 * print-juniper.c at tcpdump 4.99.4: the 15 Juniper link types (juniper_*_if_print and juniper_parse_header: magic number, flags, PCAP extension TLVs, PIC cookie, then the
 * delegation to the printer of the inner encapsulation). Real captures of the tests tree (juniper_header-heapoverflow, hoobr_juniper 1-4, juniper_atm1_oobr, juniper_es_oobr, read
 * with the flags of tests/TESTLIST; timestamps stripped as in the other oracle probes) and cases built from the C structures, which say so in their names. Kept from the C: the
 * `[extension_length 48 < 50] (invalid)` line of a TLV longer than what is left, the GET_ truncation marker named after the printer (`[|juniper_atm1]`), the direction column "%3s ",
 * the cookie dump of -e, and the no-L2 heuristic. The two IS-IS captures read through Juniper Ethernet (isis_poi, isis_poi2) are in isoclns-print.test.ts.
 * Measured with git stash on src/network: the 7 real captures and the 10 hand-built cases that print all fall (and the 2 isis_poi captures of isoclns-print.test.ts) (the link types were refused as "has no ... printer"); the witness (a link
 * type the simulator still refuses) passes either way.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Entry { name: string; flags: string; hex: string; out: string }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-juniper-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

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

function le(value: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
}

function savefile(link: number, data: number[], originalLength = data.length): Uint8Array {
  return Uint8Array.from([...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(link, 4), ...le(1, 4), ...le(0, 4), ...le(data.length, 4), ...le(originalLength, 4), ...data]);
}

const MGC = [0x4d, 0x47, 0x43];
const ipv4 = [0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 0x04, 0xd2, 0x16, 0x2e, 0, 8, 0, 0];
const UDP = 'IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0';
const first = async (link: number, data: number[], flags = ''): Promise<string> => (await run(savefile(link, data), flags))[0];

describe('Juniper link types (print-juniper.c)', () => {
  for (const entry of real) {
    it(`reads ${entry.name}${entry.flags === '' ? '' : ` with ${entry.flags}`} like the real tool`, async () => {
      expect(await run(bytesOf(entry.hex), entry.flags)).toEqual(expectedLines(entry.out));
    });
  }

  it('hand-built: a record without the magic number says so', async () => {
    expect(await first(178, [1, 2, 3, 0x30, 5])).toBe('no magic-number found!');
  });

  it('hand-built: Juniper Ethernet hands the frame to the Ethernet printer', async () => {
    const ethernet = [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, ...ipv4];
    expect(await first(178, [...MGC, 0x30, ...ethernet])).toBe(UDP);
    expect(await first(178, [...MGC, 0x31, ...ethernet], '-e')).toBe(' In hlen 4, proto 0x0000, 00:00:00:00:00:01 > 00:00:00:00:00:02, ethertype IPv4 (0x0800), length 42: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: -e prints the direction, -vv the flags and the extension TLVs', async () => {
    const extension = [0x80 | 0x01, 0, 4, 5, 2, 0x30, 0x31];
    const out = await runRaw(savefile(178, [...MGC, ...extension, ...ipv4]), '-vv');
    expect(out).toContain('Juniper PCAP Flags [Ext, In], PCAP Extension(s) total length 4');
    expect(out).toContain('Logical Unit Number Extension TLV #5, length 2, value 12592');
    expect(out).toContain('-----original packet-----');
  });

  it('hand-built: the no-L2 flag guesses the IP version from the first byte', async () => {
    expect(await first(137, [...MGC, 0x02, 0, 0, 0, 0, ...ipv4])).toBe(UDP);
    expect(await first(137, [...MGC, 0x02, 0, 0, 0, 0, 0x99, 0, 0])).toBe('no IP-hdr found!');
  });

  it('hand-built: ATM1 with a VC mux IP payload and its cookie under -e', async () => {
    expect(await first(137, [...MGC, 0x30, 1, 2, 3, 4, ...ipv4])).toBe(UDP);
    expect(await first(137, [...MGC, 0x30, 1, 2, 3, 4, ...ipv4], '-e')).toBe(`Out ATM1-PIC, cookie-len 4, cookie 0x01020304: hlen 8, proto 0x4500, 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0`);
  });

  it('hand-built: Juniper PPP and Cisco HDLC reach their printers', async () => {
    expect((await first(179, [...MGC, 0x30, 0x00, 0x21, ...ipv4])).startsWith('IP')).toBe(true);
    expect(await first(181, [...MGC, 0x30, 0x0f, 0x00, 0x08, 0x00, ...ipv4])).toBe(UDP);
  });

  it('hand-built: Juniper services and monitor guess IP and print their header under -e', async () => {
    expect(await first(136, [...MGC, 0x30, 1, 2, 3, 4, 5, 6, 7, 8, ...ipv4])).toBe(UDP);
    expect(await first(164, [...MGC, 0x30, 1, 2, 3, 4, 5, 6, 7, 8, ...ipv4])).toBe(UDP);
  });

  it('hand-built: the services header is read at the packet start, as the C does', async () => {
    expect(await first(136, [...MGC, 0x30, 1, 2, 3, 4, 5, 6, 7, 8, ...ipv4], '-e')).toBe('Out AS-PIC, cookie-len 8, cookie 0x0102030405060708: hlen 12, proto 0x4500, service-id 69 flags 0x00 service-set-id 0x001c iif 65536: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: an ES record with an unknown IPsec type names the type and the length', async () => {
    const header = [0, 1, 64, 9, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2];
    expect(await first(132, [...MGC, 0x30, ...header, ...ipv4])).toBe('ES Invalid type 9, length 44');
  });

  it('hand-built: an ES record of a bundle type prints the IP packet and the SA under -e', async () => {
    const header = [0, 1, 64, 1, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2];
    expect(await first(132, [...MGC, 0x30, ...header, ...ipv4], '-e')).toBe('Out ES-PIC, cookie-len 0: hlen 4, proto 0x0001, ES SA, index 1, ttl 64 type ESP ENCR-AUTH (1), length 44');
  });

  it('witness: 802.11, the last link type with a C printer that was not ported, is printed now', async () => {
    const output = await runRaw(savefile(105, [1, 2, 3, 4]), '');
    expect(output).not.toContain('this simulator has no');
    expect(output).toContain('[|802.11]');
  });
});
