/**
 * print-usb.c at tcpdump 4.99.4 (Linux USB monitor captures: LINKTYPE_USB_LINUX 189 with a 48-byte header and LINKTYPE_USB_LINUX_MMAPPED 220 with a 64-byte header). The tests tree holds no
 * capture of these link types, so every record is built from the structures and the format strings of print-usb.c and says so in its name. Kept from the C: the line is `USB`, the transfer
 * type, the event, `from` or `to` according to the direction table (control, bulk and isochronous submit go to the device, interrupt submit comes from it, completions are the opposite),
 * then bus:device:endpoint with the direction bit of the endpoint dropped; an unknown transfer or event type is ` ?` and prints no direction; -q keeps only `USB`; a record shorter than
 * the header ends with ` [|usb_linux_48_byte]` or ` [|usb_linux_64_byte]`. Measured with git stash on the sources: all the cases fall (the link types were not printed at all).
 */
import { describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

function le(value: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => Math.floor(value / 2 ** (8 * index)) & 255);
}

function savefile(records: { data: number[]; originalLength?: number }[], link = 189): Uint8Array {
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

const header = (transfer: number, event: string, endpoint = 0x81, size = 48): number[] => {
  const bytes = new Array(size).fill(0);
  bytes[8] = event.charCodeAt(0);
  bytes[9] = transfer;
  bytes[10] = endpoint;
  bytes[11] = 5;
  bytes[12] = 1;
  return bytes;
};

describe('Linux USB records, built from print-usb.c', () => {
  it('hand-built: a control submit goes to the device, the endpoint loses its direction bit', async () => {
    expect(await run(savefile([{ data: header(2, 'S') }]), '')).toEqual(['USB CONTROL SUBMIT to 1:5:1']);
  });

  it('hand-built: a control completion comes from the device', async () => {
    expect(await run(savefile([{ data: header(2, 'C') }]), '')).toEqual(['USB CONTROL COMPLETE from 1:5:1']);
  });

  it('hand-built: an interrupt submit is the other way round, and an error counts as a completion', async () => {
    expect(await run(savefile([{ data: header(1, 'S') }]), '')).toEqual(['USB INTERRUPT SUBMIT from 1:5:1']);
    expect(await run(savefile([{ data: header(1, 'E') }]), '')).toEqual(['USB INTERRUPT ERROR to 1:5:1']);
  });

  it('hand-built: bulk and isochronous follow the control direction', async () => {
    expect(await run(savefile([{ data: header(3, 'S') }]), '')).toEqual(['USB BULK SUBMIT to 1:5:1']);
    expect(await run(savefile([{ data: header(0, 'C') }]), '')).toEqual(['USB ISOCHRONOUS COMPLETE from 1:5:1']);
  });

  it('hand-built: an unknown transfer or event type is a question mark and prints no direction', async () => {
    expect(await run(savefile([{ data: header(9, 'X') }]), '')).toEqual(['USB  ? ? 1:5:1']);
  });

  it('hand-built: -q keeps the protocol name only', async () => {
    expect(await run(savefile([{ data: header(2, 'S') }]), '-q')).toEqual(['USB']);
  });

  it('hand-built: the padded 64-byte header is read the same way', async () => {
    expect(await run(savefile([{ data: header(2, 'S', 0x02, 64) }], 220), '')).toEqual(['USB CONTROL SUBMIT to 1:5:2']);
  });

  it('hand-built: a record shorter than its header is cut under the name of its format', async () => {
    expect(await run(savefile([{ data: header(2, 'S').slice(0, 47), originalLength: 80 }]), '')).toEqual([' [|usb_linux_48_byte]']);
    expect(await run(savefile([{ data: header(2, 'S', 0x81, 64).slice(0, 63), originalLength: 80 }], 220), '')).toEqual([' [|usb_linux_64_byte]']);
  });
});
