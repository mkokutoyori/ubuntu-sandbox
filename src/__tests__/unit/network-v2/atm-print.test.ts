/**
 * print-atm.c, print-sunatm.c, print-lane.c and print-cip.c at tcpdump 4.99.4: RFC 1483 LLC-encapsulated ATM (DLT_ATM_RFC1483, with the Cisco NLPID form and the 20-byte 802.6 header of the Fore
 * driver), SunATM (direction byte, VPI, VCI, then the signalling, OAM, ILMI, LANE or LLC traffic), Classical IP over ATM (DLT_ATM_CLIP) and LAN Emulation. Real captures of the tests tree:
 * atm-oam-heapoverflow (-v) and atm-heapoverflow (-e), the llc-xid-heapoverflow capture of llc-print.test.ts is RFC 1483 too (the fixture holds the files and the .out texts, timestamps stripped).
 * Cases built from the C structures say so in their names. Kept from the C: the OAM cell (F4 segment and end, F5, payload type, CLP, function type, loopback and AIS/RDI bodies, the CRC-10 check
 * with the polynomial 0x633), Q.2931 signalling by message name and call reference, `SSCOP, proto N`, the LANE control header and the LECID, and a file link type of 11 read as DLT_ATM_RFC1483 as libpcap does.
 *
 * Measured with git stash on src/network: the 2 captures and the 10 hand-built cases (12 in all) all fall (DLT_ATM_RFC1483, DLT_ATM_CLIP and DLT_SUNATM were refused).
 * Not ported: the ILMI payload is handed to the SNMP printer, which has no ILMI-specific case in the C either; DLT_JUNIPER_ATM1 and DLT_JUNIPER_ATM2 wait for print-juniper.c.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Entry { name: string; flags: string; hex: string; out: string }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-atm-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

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

describe('ATM captures of the tcpdump 4.99.4 tests tree', () => {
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
const RFC1483 = 100;
const CLIP = 106;
const SUNATM = 123;
const sun = (direction: number, vpi: number, vci: number, ...body: number[]): number[] => [direction, vpi, vci >> 8, vci & 255, ...body];
const datagram = [0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 4, 210, 22, 46, 0, 8, 0, 0];
const snapIp = [0xaa, 0xaa, 0x03, 0, 0, 0, 8, 0, ...datagram];
const ais = [
  0, 0, 16, 6, 74, 16, 170, ...new Array<number>(16).fill(0x11), ...new Array<number>(28).fill(0), 3, 47,
];
const loopback = [
  0, 0, 16, 6, 74, 24, 1, 0, 0, 0, 7, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 3, 4, 3, 4, 3, 4, 3, 4, 3, 4, 3, 4, ...new Array<number>(16).fill(0), 3, 80,
];

describe('print-atm.c, print-sunatm.c, print-lane.c and print-cip.c, built from the C structures', () => {
  it('hand-built: an F5 OAM AIS cell with a good CRC-10 prints its failure type and location', async () => {
    expect(await run(savefile(SUNATM, sun(0x02, 0, 4, ...ais)), '-v')).toEqual([
      'OAM F5, vpi 1, vci 100, payload [ VCC OAM F5 flow end-to-end ], clp 0, length 53',
      '\tcell-type Fault Management (1), func-type AIS (0)',
      '\tFailure-type 0xaa',
      '\tLocation-ID 1111 1111 1111 1111 1111 1111 1111 1100 ',
      '\tcksum 0x32f (correct)',
    ]);
  });

  it('hand-built: a damaged CRC-10 is called incorrect, and without -v only the cell header line is printed', async () => {
    const damaged = ais.slice();
    damaged[52] = 0;
    expect((await run(savefile(SUNATM, sun(0x02, 0, 4, ...damaged)), '-v')).at(-1)).toBe('\tcksum 0x300 (incorrect)');
    expect(await run(savefile(SUNATM, sun(0x02, 0, 4, ...ais)), '')).toEqual(['OAM F5, vpi 1, vci 100, payload [ VCC OAM F5 flow end-to-end ], clp 0, length 53']);
  });

  it('hand-built: a loopback cell prints the indicator, the correlation tag and the two ids at odd offsets as the C does, and -e adds Tx and the VPI/VCI', async () => {
    expect(await run(savefile(SUNATM, sun(0x82, 0, 3, ...loopback)), '-v -e')).toEqual([
      'Tx: VPI:0 VCI:3 OAM F5, vpi 1, vci 100, payload [ VCC OAM F5 flow end-to-end ], clp 0, length 53',
      '\tcell-type Fault Management (1), func-type Loopback (8)',
      '\tLoopback-Indicator Request, Correlation-Tag 0x00000007',
      '\tLocation-ID 0201 0201 0201 0201 0201 0203 ',
      '\tSource-ID   0403 0403 0403 0403 0403 0400 ',
      '\tcksum 0x350 (correct)',
    ]);
  });

  it('hand-built: Q.2931 signalling names the message and the call reference, any other protocol is SSCOP', async () => {
    expect(await run(savefile(SUNATM, sun(0x02, 0, 5, 0x09, 0, 0x01, 0x02, 0x03, 0x05)), '-e')).toEqual(['Rx: VPI:0 VCI:5 Q.2931:Setup CALL_REF:0x010203']);
    expect(await run(savefile(SUNATM, sun(0x02, 0, 5, 0x03, 0)), '')).toEqual(['SSCOP, proto 3 ']);
  });

  it('hand-built: the broadcast and meta signalling channels are named', async () => {
    expect(await run(savefile(SUNATM, sun(0x02, 0, 2)), '-e')).toEqual(['Rx: VPI:0 VCI:2 broadcast sig: ']);
    expect(await run(savefile(SUNATM, sun(0x02, 0, 1)), '-e')).toEqual(['Rx: VPI:0 VCI:1 meta: ']);
  });

  it('hand-built: LANE carries a control message or an Ethernet frame behind its LEC identifier', async () => {
    expect(await run(savefile(SUNATM, sun(0x01, 1, 32, 0xff, 0x00, 1, 1, 0, 2)), '')).toEqual(['lec: proto 1 vers 1 join request']);
    expect((await run(savefile(SUNATM, sun(0x01, 1, 32, 0x00, 0x2a, 1, 2, 3, 4)), ''))[0]).toBe('lecid:2a  [|ether]');
  });

  it('hand-built: RFC 1483 LLC/SNAP prints the datagram, and a file link type of 11 is the same link type', async () => {
    expect(await run(savefile(RFC1483, snapIp), '')).toEqual(['IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0']);
    expect(await run(savefile(11, snapIp), '')).toEqual(['IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0']);
  });

  it('hand-built: the Cisco NLPID form hands the rest to isoclns_print, and -e says so', async () => {
    expect(await run(savefile(RFC1483, [0x03, 0xcc, ...datagram]), '-e')).toEqual(['CNLPID OSI NLPID IPv4 (0xcc): 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0']);
  });

  it('hand-built: a header that is not LLC is taken for the 20-byte 802.6 header of the Fore driver', async () => {
    const output = await run(savefile(RFC1483, [...new Array<number>(20).fill(0x11), ...snapIp]), '-e');
    expect(output[0]).toBe('1111111111111111 1111111111111111 LLC, dsap SNAP (0xaa) Individual, ssap SNAP (0xaa) Command, ctrl 0x03: oui Ethernet (0x000000), ethertype IPv4 (0x0800), length 28: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: Classical IP over ATM takes LLC/SNAP when the header is there and raw IP when not, and -e gives the length', async () => {
    expect(await run(savefile(CLIP, datagram), '-e')).toEqual(['28: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0']);
    expect((await run(savefile(CLIP, snapIp), '-e'))[0]).toContain('36: LLC, dsap SNAP (0xaa) Individual');
  });
});

