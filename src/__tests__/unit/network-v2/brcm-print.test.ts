/**
 * print-brcmtag.c at tcpdump 4.99.4 (Broadcom switch tag, LINKTYPE_DSA_TAG_BRCM 281 and LINKTYPE_DSA_TAG_BRCM_PREPEND 282) with ether_switch_tag_print of print-ether.c, read through `tcpdump -r`.
 * Real captures of the tests tree: brcm-tag.pcap without and with -e (the 4-byte tag sits between the Ethernet addresses and the EtherType) and brcm-tag-prepend.pcap with -e (the tag comes before the
 * whole Ethernet header and is printed only under -e), the fixture holds the files and the texts of brcm-tag.out, brcm-tag-e.out and brcm-tag-prepend.out. Records are built from the tag layout of
 * print-brcmtag.c for the cases the captures do not reach (every egress reason code, the ingress translation modes, an unknown reason) and say so in their names. Kept from the C: the tag text
 * is printed without -e too for the inline variant, the length printed under -e is the whole record for the inline variant and the record without the tag for the prepended one, a record shorter
 * than the Ethernet header plus the tag ends with ` [|brcm-tag]` and one shorter than the tag with ` [|brcm-tag-prepend]`. Measured with git stash on the sources: every case falls.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Capture { capture: string; hex: string; runs: { flags: string; texts: string[] }[] }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-brcm-vectors-4.99.4.json', import.meta.url), 'utf8')) as Capture[];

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

describe('Broadcom tag real captures of tcpdump 4.99.4', () => {
  for (const capture of real) {
    for (const entry of capture.runs) {
      it(`prints ${capture.capture}.pcap${entry.flags === '' ? '' : ` with ${entry.flags}`} like the real tool`, async () => {
        expect(await run(bytesOf(capture.hex), entry.flags)).toEqual(entry.texts.flatMap((text) => text.split('\n')));
      });
    }
  }
});

const addresses = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const ipv4 = [0x08, 0x00, 0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 0x04, 0xd2, 0x16, 0x2e, 0, 8, 0, 0];
const inline = (tag: number[]): number[] => [...addresses, ...tag, ...ipv4];
const prepended = (tag: number[]): number[] => [...tag, ...addresses, ...ipv4];

describe('Broadcom tags, built from print-brcmtag.c', () => {
  it('hand-built: an egress tag names its reason code, class and port, without -e as well', async () => {
    const lines = await run(savefile(281, [{ data: inline([0x00, 7, 0x20, 0x45]) }]), '');
    expect(lines.at(-1)).toBe('BRCM tag OP: EG, CID: 7, RC: exception, TC: 2, port: 5, IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: each egress reason code has its name and an unknown one is reserved', async () => {
    const reason = async (code: number): Promise<string> => (await run(savefile(281, [{ data: inline([0x00, 0, code, 0]) }]), '')).at(-1)!.replace(/^BRCM tag OP: EG, CID: 0, RC: ([^,]*),.*$/, '$1');
    expect(await reason(1)).toBe('mirror');
    expect(await reason(2)).toBe('MAC learning');
    expect(await reason(4)).toBe('switching');
    expect(await reason(8)).toBe('prot term');
    expect(await reason(16)).toBe('prot snoop');
    expect(await reason(3)).toBe('reserved');
  });

  it('hand-built: an ingress tag names its tag-enforcement mode and keeps nine bits of the destination map', async () => {
    const lines = await run(savefile(281, [{ data: inline([0x20, 0xff, 0xff, 0xff]) }]), '');
    expect(lines.at(-1)).toBe('BRCM tag OP: IG, TC: 7, TE: Reserved, TS: 1, DST map: 0x01ff, IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: -e puts the tag between the addresses and the EtherType, with the whole record length', async () => {
    const data = inline([0x00, 0, 1, 3]);
    expect((await run(savefile(281, [{ data }]), '-e')).at(-1)).toBe(`06:07:08:09:0a:0b > 00:01:02:03:04:05, BRCM tag OP: EG, CID: 0, RC: mirror, TC: 0, port: 3, ethertype IPv4 (0x0800), length ${data.length}: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0`);
  });

  it('hand-built: the prepended tag is printed under -e only, before the addresses, and is not part of the printed length', async () => {
    const data = prepended([0x00, 0, 2, 4]);
    expect((await run(savefile(282, [{ data }]), '-e')).at(-1)).toBe(`BRCM tag OP: EG, CID: 0, RC: MAC learning, TC: 0, port: 4, 06:07:08:09:0a:0b > 00:01:02:03:04:05, ethertype IPv4 (0x0800), length ${data.length - 4}: 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0`);
    expect((await run(savefile(282, [{ data }]), '')).at(-1)).toBe('IP 10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0');
  });

  it('hand-built: a record too short for its tag is the truncation mark of its own protocol', async () => {
    expect((await run(savefile(281, [{ data: [...addresses, 1], originalLength: 60 }]), '')).at(-1)).toBe(' [|brcm-tag]');
    expect((await run(savefile(282, [{ data: [1, 2], originalLength: 60 }]), '')).at(-1)).toBe(' [|brcm-tag-prepend]');
  });
});
