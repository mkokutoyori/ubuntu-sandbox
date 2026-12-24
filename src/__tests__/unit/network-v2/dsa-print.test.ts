/**
 * print-dsa.c at tcpdump 4.99.4 (LINKTYPE_DSA_TAG_DSA 284 and LINKTYPE_DSA_TAG_EDSA 285, Marvell switch tags) with ether_switch_tag_print of print-ether.c, read through `tcpdump -r`.
 * Real captures of the tests tree: dsa.pcap, dsa-high-vid.pcap, edsa.pcap and edsa-high-vid.pcap, each read without and with -e (the fixture holds the files and the texts of the eight
 * .out files). Records are built from the tag layout of print-dsa.c for the modes the captures do not reach (To CPU with its code, To Sniffer, trunk, CFI, tagged) and say so in their
 * names. Kept from the C: the tag sits between the Ethernet addresses and the EtherType, -e prints the addresses, then the tag, then the EtherType and the length of the whole record (tag
 * included), without -e only the short form precedes the IP line, a record shorter than the Ethernet header plus the tag is ` [|dsa]` or ` [|edsa]`. Measured with git stash on the sources: the
 * eight real runs and every hand-built case fall ("link-layer printer" refusal).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Capture { capture: string; hex: string; runs: { flags: string; texts: string[] }[] }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-dsa-vectors-4.99.4.json', import.meta.url), 'utf8')) as Capture[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

function le32(value: number): number[] {
  return [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255];
}

function le16(value: number): number[] {
  return [value & 255, (value >>> 8) & 255];
}

function savefile(linkType: number, records: { data: number[]; originalLength?: number }[]): Uint8Array {
  const bytes = [...le32(0xa1b2c3d4), ...le16(2), ...le16(4), ...le32(0), ...le32(0), ...le32(65535), ...le32(linkType)];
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

describe('Marvell DSA and EDSA real captures of tcpdump 4.99.4', () => {
  for (const capture of real) {
    for (const entry of capture.runs) {
      it(`prints ${capture.capture}.pcap${entry.flags === '' ? '' : ` with ${entry.flags}`} like the real tool`, async () => {
        expect(await run(bytesOf(capture.hex), entry.flags)).toEqual(entry.texts);
      });
    }
  }
});

const addresses = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const ipv4 = [0x08, 0x00, 0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 0x04, 0xd2, 0x16, 0x2e, 0, 8, 0, 0];
const dsa = (tag: number[]): number[] => [...addresses, ...tag, ...ipv4];
const edsa = (tag: number[]): number[] => [...addresses, 0xda, 0xda, 0, 0, ...tag, ...ipv4];

describe('Marvell DSA tags, built from print-dsa.c', () => {
  it('hand-built: To CPU names its code and source port with -e', async () => {
    const lines = await run(savefile(284, [{ data: dsa([0x05, 0x0a, 0x10, 0x07]) }]), '-e');
    expect(lines.at(-1)).toBe('06:07:08:09:0a:0b > 00:01:02:03:04:05, Marvell DSA mode To CPU, source dev 5, port 1, code Policy Trap, untagged, VID 7, FPri 0, ethertype IPv4 (0x0800), length 46: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: To CPU in the short form is "port D.P > CPU"', async () => {
    const lines = await run(savefile(284, [{ data: dsa([0x05, 0x0a, 0x10, 0x07]) }]), '');
    expect(lines.at(-1)).toBe('DSA port 5.1 > CPU, VLAN 7u, IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: To Sniffer tells ingress from egress sniffing, tagged from untagged, and shows CFI', async () => {
    const lines = await run(savefile(284, [{ data: dsa([0xa2, 0x05, 0xe0, 0x01]) }]), '-e');
    expect(lines.at(-1)).toContain('mode To Sniffer, source dev 2, port 0, ingress sniff, tagged, CFI, VID 1, FPri 7, ethertype IPv4');
    expect((await run(savefile(284, [{ data: dsa([0xa2, 0x05, 0xe0, 0x01]) }]), '')).at(-1)).toBe('DSA port 2.0 > Rx Sniffer, VLAN 1t, IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: Forward on a trunk names the trunk instead of the port', async () => {
    const lines = await run(savefile(284, [{ data: dsa([0xc3, 0x0c, 0x00, 0x00]) }]), '');
    expect(lines.at(-1)).toBe('DSA Forward trunk 3.1, VLAN 0u, IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: the EDSA header shows its EtherType, and with -e its name and reserved bytes', async () => {
    const data = edsa([0xc1, 0x10, 0x00, 0x00]);
    expect((await run(savefile(285, [{ data }]), '')).at(-1)).toBe('EDSA 0xdada, Forward port 1.2, VLAN 0u, IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
    expect((await run(savefile(285, [{ data }]), '-e')).at(-1)).toContain('Marvell EDSA ethertype 0xdada (Unknown), rsvd 0 0, mode Forward, dev 1, port 2, untagged, VID 0, FPri 0, ethertype IPv4 (0x0800), length 50:');
  });

  it('hand-built: a record shorter than the Ethernet header plus the tag is the truncation mark', async () => {
    expect((await run(savefile(284, [{ data: addresses.concat([1, 2]), originalLength: 60 }]), '')).at(-1)).toBe(' [|dsa]');
    expect((await run(savefile(285, [{ data: addresses.concat([1, 2, 3, 4, 5]), originalLength: 60 }]), '')).at(-1)).toBe(' [|edsa]');
  });
});
