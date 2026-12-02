/**
 * print-fddi.c, print-token.c and print-arcnet.c at tcpdump 4.99.4, behind DLT_FDDI (10), DLT_IEEE802 (6, Token Ring), DLT_ARCNET (7) and DLT_ARCNET_LINUX (129). The tests tree of tcpdump
 * holds no capture of these link types, so every case is built from the C structures and says so. Kept from the C: the FDDI frame control names (`async0`, `beacon`, `nrt`, `smt4`...) and the
 * `<SMT printer not yet implemented>` of the SMT frames, no bit swap of the FDDI addresses on Linux, the Token Ring access and frame control bytes under `-e`, the source-routing bit taken
 * from the first byte of the source address and cleared in the printed address, the routing information field printed as `rt = <rcf>:<segments> (<largest frame>)` or, under -v, as
 * indicator, direction and `[ring:bridge]` pairs, the ARCNET header with its protocol-header-fragmentation flag (`seqid`, `first of N fragments`, `fragment N`, a middle fragment printing
 * nothing more), the Linux header whose type name is read from the third byte as arcnet_print() does, and the LLC printer fed the two MAC addresses.
 * Not ported: the AppleTalk type of ARCNET (print-atalk.c), which falls to the raw dump.
 *
 * Measured with git stash on src/network: all 14 cases fall (the four link types were refused).
 */
import { describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';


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


const le = (value: number, width: number): number[] => Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
const savefile = (link: number, data: number[]): Uint8Array => Uint8Array.from([
  ...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(link, 4),
  ...le(1, 4), ...le(0, 4), ...le(data.length, 4), ...le(data.length, 4), ...data,
]);
const TOKEN_RING = 6;
const ARCNET = 7;
const FDDI = 10;
const ARCNET_LINUX = 129;
const destination = [1, 2, 3, 4, 5, 6];
const source = [0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f];
const datagram = [0x45, 0, 0, 28, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 4, 210, 22, 46, 0, 8, 0, 0];
const snapIp = [0xaa, 0xaa, 0x03, 0, 0, 0, 8, 0, ...datagram];
const SNAP_HEADER = 'LLC, dsap SNAP (0xaa) Individual, ssap SNAP (0xaa) Command, ctrl 0x03: oui Ethernet (0x000000), ethertype IPv4 (0x0800), length 28: ';
const UDP = '10.0.0.1.1234 > 10.0.0.2.5678: UDP, length 0';

describe('FDDI, built from print-fddi.c', () => {
  it('hand-built: an asynchronous LLC frame prints its datagram, and -e adds the frame control and the addresses', async () => {
    expect(await run(savefile(FDDI, [0x50, ...destination, ...source, ...snapIp]), '')).toEqual([`IP ${UDP}`]);
    expect(await run(savefile(FDDI, [0x50, ...destination, ...source, ...snapIp]), '-e')).toEqual([`async0 0a:0b:0c:0d:0e:0f > 01:02:03:04:05:06, length 49: ${SNAP_HEADER}${UDP}`]);
  });

  it('hand-built: -q drops the frame control name', async () => {
    expect((await run(savefile(FDDI, [0x50, ...destination, ...source, ...snapIp]), '-e -q'))[0]).toBe(`0a:0b:0c:0d:0e:0f > 01:02:03:04:05:06, length 49: ${SNAP_HEADER}${UDP}`);
  });

  it('hand-built: an SMT frame is announced as not implemented', async () => {
    expect(await run(savefile(FDDI, [0x41, ...destination, ...source, 1, 2]), '')).toEqual(['<SMT printer not yet implemented>']);
  });

  it('hand-built: a frame without a printer gets its header line and a dump, even without -e', async () => {
    const output = await run(savefile(FDDI, [0xc2, ...destination, ...source, 1, 2]), '');
    expect(output[0]).toBe('beacon 0a:0b:0c:0d:0e:0f > 01:02:03:04:05:06, length 15: ');
    expect(output[1]).toContain('0x0000:  0102');
  });

  it('hand-built: a header cut short is a truncation', async () => {
    expect(await run(savefile(FDDI, [0x50, 1, 2]), '')).toEqual([' [|fddi]']);
  });
});

describe('Token Ring, built from print-token.c', () => {
  const frame = (...body: number[]): number[] => [0x10, 0x40, ...destination, ...source, ...body];

  it('hand-built: an LLC frame prints its datagram, and -e adds the access and frame control bytes', async () => {
    expect(await run(savefile(TOKEN_RING, frame(...snapIp)), '')).toEqual([`IP ${UDP}`]);
    expect(await run(savefile(TOKEN_RING, frame(...snapIp)), '-e')).toEqual([`10 40 0a:0b:0c:0d:0e:0f > 01:02:03:04:05:06, length 50: ${SNAP_HEADER}${UDP}`]);
  });

  it('hand-built: a source-routed frame prints its routing information, with the routing bit cleared in the address', async () => {
    const routed = [0x10, 0x40, ...destination, 0x8a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x08, 0x30, 0x00, 0x10, 0x01, 0x00, 0x20, 0x02, ...snapIp];
    expect(await run(savefile(TOKEN_RING, routed), '')).toEqual([`rt = 830:10:100:2002 (4472) IP ${UDP}`]);
    expect(await run(savefile(TOKEN_RING, routed), '-v')).toEqual([
      'Non-Broadcast Forward [1:0] [16:0] [512:2] (4472) IP (tos 0x0, ttl 64, id 1, offset 0, flags [none], proto UDP (17), length 28, bad cksum 0 (->66ce)!)',
      `    ${UDP}`,
    ]);
  });

  it('hand-built: a frame that is not LLC gets its header line and a dump', async () => {
    const output = await run(savefile(TOKEN_RING, [0x10, 0x00, ...destination, ...source, 9, 9]), '');
    expect(output[0]).toBe('10 00 0a:0b:0c:0d:0e:0f > 01:02:03:04:05:06, length 16: ');
    expect(output[1]).toContain('0x0000:  0909');
  });
});

describe('ARCNET, built from print-arcnet.c', () => {
  it('hand-built: an RFC 1201 IP packet reads its unfragmented header and -e prints the type and the sequence id', async () => {
    expect(await run(savefile(ARCNET, [0x05, 0x06, 212, 0, 0, 0, ...datagram]), '-e')).toEqual([`05 06 ip seqid 0000 34: ${UDP}`]);
  });

  it('hand-built: an RFC 1051 packet has the short header and no sequence id', async () => {
    expect(await run(savefile(ARCNET, [0x05, 0x06, 240, ...datagram]), '-e')).toEqual([`05 06 oldip 31: ${UDP}`]);
  });

  it('hand-built: the first fragment names the fragment count, a middle fragment prints only its header', async () => {
    expect(await run(savefile(ARCNET, [0x05, 0x06, 212, 3, 0x12, 0x34, ...datagram]), '-e')).toEqual([`05 06 ip seqid 1234 (first of 3 fragments) 34: ${UDP}`]);
    expect(await run(savefile(ARCNET, [0x05, 0x06, 212, 4, 0x12, 0x34, 1, 2, 3]), '-e')).toEqual(['05 06 ip seqid 1234 (fragment 3) 9: ']);
  });

  it('hand-built: -q gives the two addresses and the length', async () => {
    expect(await run(savefile(ARCNET, [0x05, 0x06, 212, 0, 0, 0, ...datagram]), '-e -q')).toEqual([`05 06 34: ${UDP}`]);
  });

  it('hand-built: a type nobody prints is dumped', async () => {
    const output = await run(savefile(ARCNET, [0x05, 0x06, 0x77, 0, 0, 0, 1, 2, 3]), '');
    expect(output[0]).toBe('');
    expect(output[1]).toContain('0x0000:  0102 03');
  });

  it('hand-built: the Linux header carries an offset field, and the type name is read from the third byte as the C does', async () => {
    expect(await run(savefile(ARCNET_LINUX, [0x05, 0x06, 0, 0, 212, 0, 0, 0, ...datagram]), '-e')).toEqual([`05 06 00 36: ${UDP}`]);
  });
});
