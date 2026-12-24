/**
 * print-vsock.c at tcpdump 4.99.4 (Linux vsock monitor, LINKTYPE_VSOCK 271) read through `tcpdump -r`. Real capture of the tests tree: vsock-1.pcapng (ten VIRTIO records, a
 * connection, three payloads and a shutdown) read without flag, with -v and with -vv; the pcapng was converted to a classic savefile of the same ten records (link type 271, the
 * timestamps kept) and the fixture holds that file with the texts of vsock-1.out, vsock-1-v.out and vsock-1-vv.out, whose timestamps are stripped like the other link-type probes.
 * Records are built from the structures and format strings of print-vsock.c for the cases the capture does not reach and say so in their names. Kept from the C: the transport name
 * comes first, followed by a blank when -v is absent and by the virtio header between parentheses then a newline and a tab otherwise, `length` is the captured length (monitor header
 * included), an unknown operation or transport keeps the format text of tok2str, a header cut before the 32-byte monitor header ends with ` [|vsock]`, a virtio header cut under -v
 * prints no separator before the addresses, and the payload dump of -vv is only for the PAYLOAD operation. Measured with git stash on the sources: all the cases fall (the link type
 * was not printed at all).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Capture { capture: string; hex: string; runs: { flags: string; texts: string[] }[] }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-vsock-vectors-4.99.4.json', import.meta.url), 'utf8')) as Capture[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

function le(value: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
}

function savefile(records: number[][]): Uint8Array {
  const bytes = [...le(0xa1b2c3d4, 4), ...le(2, 2), ...le(4, 2), ...le(0, 4), ...le(0, 4), ...le(65535, 4), ...le(271, 4)];
  for (const data of records) bytes.push(...le(1, 4), ...le(0, 4), ...le(data.length, 4), ...le(data.length, 4), ...data);
  return Uint8Array.from(bytes);
}

async function run(file: Uint8Array, flags: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  const output = await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`);
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map((line) => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, ''));
}

describe('vsock real capture of tcpdump 4.99.4', () => {
  for (const entry of real[0].runs) {
    it(`prints vsock-1${entry.flags === '' ? '' : ` with ${entry.flags}`} like the real tool`, async () => {
      expect(await run(bytesOf(real[0].hex), entry.flags)).toEqual(entry.texts.flatMap((text) => text.split('\n')));
    });
  }
});

const monitor = (transport: number, operation: number, extra: number[] = []): number[] => [
  ...le(3, 8), ...le(2, 8), ...le(1024, 4), ...le(1234, 4), ...le(operation, 2), ...le(transport, 2), ...le(extra.length, 2), 0, 0, ...extra,
];
const virtio = (length: number, operation: number): number[] => [
  ...le(3, 8), ...le(2, 8), ...le(1024, 4), ...le(1234, 4), ...le(length, 4), ...le(1, 2), ...le(operation, 2), ...le(0xa, 4), ...le(4096, 4), ...le(7, 4),
];

describe('vsock monitor records, built from print-vsock.c', () => {
  it('hand-built: without -v the transport and the addresses share one line', async () => {
    expect(await run(savefile([monitor(2, 1, virtio(0, 1))]), '')).toEqual(['VIRTIO 3.1024 > 2.1234 CONNECT, length 76']);
  });

  it('hand-built: -v prints the virtio header, flags in hexadecimal, on the first line', async () => {
    expect(await run(savefile([monitor(2, 3, virtio(0, 6))]), '-v')).toEqual([
      'VIRTIO (len 0, type STREAM, op CREDIT UPDATE, flags a, buf_alloc 4096, fwd_cnt 7)', '\t3.1024 > 2.1234 CONTROL, length 76',
    ]);
  });

  it('hand-built: -vv dumps the payload of a PAYLOAD record only', async () => {
    const payload = [0x48, 0x69, 0x21];
    const lines = await run(savefile([monitor(2, 4, [...virtio(3, 5), ...payload]), monitor(2, 3, [...virtio(0, 6), ...payload])]), '-vv');
    expect(lines.filter((line) => line.startsWith('\t0x'))).toEqual(['\t0x0000:  4869 21']);
  });

  it('hand-built: a transport without header prints a newline and a tab under -v', async () => {
    expect(await run(savefile([monitor(1, 2)]), '-v')).toEqual(['NO_INFO', '\t3.1024 > 2.1234 DISCONNECT, length 32']);
  });

  it('hand-built: unknown transport, operation, type and virtio operation keep the tok2str text', async () => {
    expect(await run(savefile([monitor(9, 9)]), '')).toEqual(['Invalid transport (9) 3.1024 > 2.1234  invalid op (9), length 32']);
    const odd = virtio(0, 42);
    odd[28] = 9;
    expect(await run(savefile([monitor(2, 1, odd)]), '-v')).toEqual([
      'VIRTIO (len 0, type Invalid type (9), op Invalid op (42), flags a, buf_alloc 4096, fwd_cnt 7)', '\t3.1024 > 2.1234 CONNECT, length 76',
    ]);
  });

  it('hand-built: a record shorter than the monitor header is cut', async () => {
    expect(await run(savefile([[1, 2, 3]]), '')).toEqual([' [|vsock]']);
  });

  it('hand-built: a virtio header cut under -v has no separator and ends with the truncation mark', async () => {
    expect(await run(savefile([monitor(2, 1, virtio(0, 1).slice(0, 10))]), '-v')).toEqual(['VIRTIO3.1024 > 2.1234 CONNECT, length 42 [|vsock]']);
  });
});
