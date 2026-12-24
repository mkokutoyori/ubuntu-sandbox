/**
 * print-smb.c, smbutil.c, print-netbios.c callers and the NetBIOS entry points of tcpdump 4.99.4: NBT over TCP (139), SMB over TCP (445), NBT datagram and name service over UDP (138, 137),
 * NetBEUI behind LLC (sap 0xf0) and NetBIOS over IPX (sockets 0x0455 and 0x0553). Real captures of the tests tree (eapon1, eapon1-v, ipx, nbns-valgrind, smb_print_trans-oobr1/2 and the two
 * pcapng smb_data_print files, read with the flags of tests/TESTLIST; the fixture holds the captures and the texts of the .out files, timestamps stripped as in the other oracle probes).
 * The printer is compiled out of the default tcpdump (`configure --enable-smb` is off: the Ubuntu 4.99.4 prints `UDP, length 179` for the same captures, fixture
 * tcpdump-smb-default-build-vectors-4.99.4.json, hence TcpdumpBuild.smb is false) while the tests tree's .out files come from a build with it on, which the first two describes switch on.
 * Measured with git stash on src/network (the new printer files stay, the wiring goes): 10 of the 11 enabled-build cases fell, the 8 captures and the 2 NetBEUI cases built from netbeui_print;
 * the one that passes either way is the witness of the supervisory control field, which the C refuses too. The ipx capture also pins the SAP names: addrtoname.c fills the table only without
 * -n. eapon1 pins EAPOL (0x888e), that was not dispatched, and BOOTP option 116 (NOAUTO). The 8 default-build cases fall on the printer-on state and pass with the gate. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tcpdumpBuild } from '@/network/devices/linux/network/tcpdump/TcpdumpBuild';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Entry { name: string; flags: string; hex: string; out: string; pcap: string }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-smb-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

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

async function run(file: Uint8Array, flags: string, name: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  const path = name.endsWith('.pcapng') ? '/tmp/capture.pcapng' : '/tmp/capture.pcap';
  vfs.writeFile(path, bytesToFileText(file), 0, 0, 0o022);
  const output = String(await pc.executeCommand(`sudo tcpdump -n ${flags} -r ${path}`));
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map((line) => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, ''));
}

const defaultBuild = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-smb-default-build-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

describe('the default tcpdump build does not print SMB, NBT or NetBEUI', () => {
  for (const entry of defaultBuild) {
    it(`reads ${entry.name}${entry.flags === '' ? '' : ` with ${entry.flags}`} like the Ubuntu tcpdump 4.99.4`, async () => {
      expect(await run(bytesOf(entry.hex), entry.flags, entry.pcap)).toEqual(entry.out.split('\n').filter((line) => line !== '').map((line) => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, '')));
    });
  }
});

describe('SMB, NBT and NetBEUI captures of the tcpdump 4.99.4 tests tree (a build with --enable-smb)', () => {
  beforeAll(() => { tcpdumpBuild.smb = true; });
  afterAll(() => { tcpdumpBuild.smb = false; });

  for (const entry of real) {
    it(`reads ${entry.name}${entry.flags === '' ? '' : ` with ${entry.flags}`} like the real tool`, async () => {
      expect(await run(bytesOf(entry.hex), entry.flags, entry.pcap)).toEqual(expectedLines(entry.out));
    });
  }
});

const le = (value: number, width: number): number[] => Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
const be = (value: number, width: number): number[] => le(value, width).reverse();
const savefile = (frames: number[][]): Uint8Array => Uint8Array.from([
  ...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(1, 4),
  ...frames.flatMap((data, index) => [...le(index + 1, 4), ...le(0, 4), ...le(data.length, 4), ...le(data.length, 4), ...data]),
]);
const llcFrame = (payload: number[]): number[] => [0x01, 0x80, 0xc2, 0, 0, 0x14, 0, 1, 2, 3, 4, 5, ...be(payload.length + 3, 2), 0xf0, 0xf0, 0x03, ...payload];
const one = async (payload: number[], flags: string): Promise<string[]> => run(savefile([llcFrame(payload)]), flags, 'x.pcap');

describe('NetBEUI behind LLC, built from the C structures of print-smb.c (a build with --enable-smb)', () => {
  beforeAll(() => { tcpdumpBuild.smb = true; });
  afterAll(() => { tcpdumpBuild.smb = false; });

  const sessionAlive = [...le(14, 2), ...le(0xefff, 2), 0x1f, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

  it('prints the NBF name of a command whose non verbose format is empty', async () => {
    const lines = await one(sessionAlive, '');
    expect(lines.join('\n')).toContain('NBF Packet: Session Alive');
  });

  it('prints the header fields and the command on separate lines at -vv', async () => {
    const text = (await one(sessionAlive, '-vv')).join('\n');
    expect(text).toContain('>>> NBF Packet');
    expect(text).toContain('Type=0x3 Length=14 (0xe) Signature=0xEFFF Command=0x1F');
    expect(text).toContain('Session Alive:');
  });

  it('refuses NetBEUI for a supervisory control field', async () => {
    const frame = llcFrame(sessionAlive);
    frame[14] = 0x01;
    const text = (await run(savefile([frame]), '', 'x.pcap')).join('\n');
    expect(text).not.toContain('NBF Packet');
  });
});
