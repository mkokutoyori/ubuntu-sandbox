/**
 * print-unsupported.c at tcpdump 4.99.4, the printer print.c gives to every link type it has no printer for (get_if_printer), and the raw IPv4 and IPv6 link types that raw_if_print serves
 * (LINKTYPE_IPV4 228, LINKTYPE_IPV6 229), read through `tcpdump -r`. The tests tree holds no capture of these, so every record is built from the C and says so in its name. Kept from the
 * C: the printer table of print.c decides which link types are refused (a printer exists in tcpdump and is not ported here: the simulator says so) and which are printed as `UNSUPPORTED`
 * followed by the record in hexadecimal and ASCII (no printer in tcpdump at all, DOCSIS for instance); the banner keeps the assigned name; LINKTYPE_IPV4 and LINKTYPE_IPV6 print as RAW.
 * Measured with git stash on the sources: the 5 cases that print fall (they were refused or not decoded); the two witnesses (a link type with a C printer stays refused, the banner) pass
 * either way.
 */
import { describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

function le(value: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
}

function savefile(records: { data: number[]; originalLength?: number }[], link: number): Uint8Array {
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

const udp = [0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 0x04, 0xd2, 0x16, 0x2e, 0, 8, 0, 0];

async function runRaw(file: Uint8Array, flags: string): Promise<string> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  return String(await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`));
}

describe('link types without a printer and raw IP link types', () => {
  it('hand-built: DOCSIS has no printer in tcpdump and prints UNSUPPORTED with the record dumped', async () => {
    expect(await run(savefile([{ data: [1, 2, 3, 4] }], 143), '')).toEqual(['UNSUPPORTED', '\t0x0000:  0102 0304                                ....']);
  });

  it('hand-built: every record gets its own UNSUPPORTED line', async () => {
    const lines = await run(savefile([{ data: [1, 2] }, { data: [3, 4] }], 143), '');
    expect(lines.filter((line) => line === 'UNSUPPORTED')).toHaveLength(2);
  });

  it('hand-built: the banner keeps the assigned name of the link type', async () => {
    expect(await runRaw(savefile([{ data: [1] }], 143), '')).toContain('link-type DOCSIS (DOCSIS)');
  });

  it('hand-built: -x replaces the dump', async () => {
    expect((await run(savefile([{ data: [1, 2, 3, 4] }], 143), '-x'))[0]).toBe('UNSUPPORTED');
  });

  it('hand-built: LINKTYPE_IPV4 prints a raw IPv4 datagram like RAW', async () => {
    expect((await run(savefile([{ data: udp }], 228), '')).at(-1)).toBe('IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: LINKTYPE_IPV6 prints through raw_if_print too, the banner naming IPV6', async () => {
    const output = await runRaw(savefile([{ data: udp }], 229), '');
    expect(output).toContain('link-type IPV6 (Raw IPv6)');
    expect(output).toContain('IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('witness: 802.11, the last link type tcpdump prints that the simulator refused, is printed now and is not UNSUPPORTED', async () => {
    const output = await runRaw(savefile([{ data: [0, 0, 0, 0] }], 105), '');
    expect(output).not.toContain('this simulator has no');
    expect(output).not.toContain('UNSUPPORTED');
    expect(output).toContain('[|802.11]');
  });
});
