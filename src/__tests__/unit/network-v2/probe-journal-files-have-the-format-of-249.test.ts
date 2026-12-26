/*
 * The journal files of the machine, in the format of its systemd (249), read back here by a reader written from systemd v249,
 * src/libsystemd/sd-journal/journal-def.h: header of 256 bytes, 64-bit offsets, entry items of 16 bytes (offset, hash), data payload at 64.
 * Measured before: header of 272 bytes, flags COMPACT and TAIL_ENTRY_BOOT_ID, SEALED_CONTINUOUS once sealed, which 252 and 254 introduced.
 * The writer follows journal-file.c and journal-authenticate.c, `journalctl --verify` journal-verify.c, `--header` journal_file_print_header.
 * The compact writer stays pinned byte for byte on recordings of a real 255 by journal-image-oracle.test.ts; no recording of a 249 was reachable.
 * Discriminated on the parent commit: 5 of the 7 cases fall. Pass either way: the WITNESS (the entries of the file are those of journalctl) and the
 * reopening of a journal written in the compact format, as in a topology saved before.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { fileTextToBytes } from '@/crypto/encoding';
import { openJournal } from '@/network/devices/linux/journal/format/JournalView';
import { JournalFile } from '@/network/devices/linux/journal/JournalFileSet';
import { COMPACT_FORMAT } from '@/network/devices/linux/journal/format/JournalLayout';
import { verifyJournalBytes } from '@/network/devices/linux/journal/format/JournalVerifyRun';

let server: LinuxServer;
const run = async (command: string): Promise<string> => String(await server.executeCommand(command)).replace(/\n$/, '');
const stamp = (usec: number): string => String(usec);

async function journalBytes(): Promise<Uint8Array> {
  const path = await run('ls -1 /var/log/journal/*/system.journal');
  await run('journalctl --sync');
  return fileTextToBytes((server as unknown as { executor: { vfs: { readFile(path: string): string | null } } }).executor.vfs.readFile(path) ?? '');
}

class Reader249 {
  private readonly view: DataView;
  constructor(readonly bytes: Uint8Array) { this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length); }
  u64(at: number): number { return Number(this.view.getBigUint64(at, true)); }
  hash(at: number): bigint { return this.view.getBigUint64(at, true); }
  u32(at: number): number { return this.view.getUint32(at, true); }
  entries(): number[] {
    const found: number[] = [];
    for (let array = this.u64(176); array !== 0; array = this.u64(array + 16)) {
      for (let at = array + 24; at < array + this.u64(array + 8) && this.u64(at) !== 0; at += 8) found.push(this.u64(at));
    }
    return found;
  }
  items(entry: number): { data: number; hash: bigint }[] {
    const count = (this.u64(entry + 8) - 64) / 16;
    return Array.from({ length: count }, (_, index) => ({ data: this.u64(entry + 64 + index * 16), hash: this.hash(entry + 64 + index * 16 + 8) }));
  }
  payload(data: number): string { return new TextDecoder().decode(this.bytes.subarray(data + 64, data + this.u64(data + 8))); }
}

beforeEach(() => { server = new LinuxServer('linux-server', 'SRV'); });

it('WITNESS: the file holds the entries journalctl shows', async () => {
  await run('logger -t probe hello');
  const opened = openJournal(await journalBytes());
  expect(opened.ok && Number(opened.journal.header(152))).toBe((await run('journalctl -o export | grep -c ^__CURSOR=')) === '' ? 0 : Number(await run('journalctl -o export | grep -c ^__CURSOR=')));
});

describe('the layout of 249', () => {
  it('is read by the offsets of journal-def.h', async () => {
    await run('logger -t probe hello');
    const file = new Reader249(await journalBytes());
    expect(new TextDecoder().decode(file.bytes.subarray(0, 8))).toBe('LPKSHHRH');
    expect([file.u32(8), file.u32(12), file.u64(88)]).toEqual([0, 4 | 8, 256]);
    const entries = file.entries();
    expect(entries).toHaveLength(file.u64(152));
    const last = file.items(entries.at(-1) as number);
    expect(last.map(({ data }) => file.payload(data))).toEqual(expect.arrayContaining(['MESSAGE=hello', 'SYSLOG_IDENTIFIER=probe', '_TRANSPORT=syslog']));
    expect(last.every(({ data, hash }) => file.hash(data + 16) === hash)).toBe(true);
    expect(last.map(({ data }) => data)).toEqual(last.map(({ data }) => data).sort((a, b) => a - b));
    expect(file.u64(entries.at(-1) as number + 24)).toBe(file.u64(192));
  });

  it('is what --header prints', async () => {
    const header = (await run('journalctl --header')).split('\n');
    expect(header).toContain('Compatible flags:');
    expect(header).toContain('Incompatible flags: COMPRESSED-ZSTD KEYED-HASH');
    expect(header).toContain('Header size: 256');
    expect(header).toContain(`Arena size: ${8 * 1024 * 1024 - 256}`);
  });

  it('has a plain seal, one tag per period that has entries', async () => {
    await run('journalctl --setup-keys --interval=15min --force > /root/key 2>&1; systemctl restart systemd-journald; journalctl --rotate');
    const instants = async (): Promise<Set<string>> => new Set((await run("journalctl --file '/var/log/journal/*/system.journal' -o export | grep ^__REALTIME")).split('\n'));
    const known = (await instants()).size;
    server.advanceTime(3 * 3600_000);
    await run('logger -t probe later');
    const header = await run("journalctl --file '/var/log/journal/*/system.journal' --header");
    const written = (await instants()).size - known;
    expect(header).toMatch(/^Compatible flags: SEALED$/m);
    expect(Number(/^Tag objects: (\d+)$/m.exec(header)?.[1])).toBeLessThanOrEqual(written + 1);
    expect(await run('journalctl --verify --verify-key=$(grep -oE "[0-9a-f-]{20,}/[0-9a-f]+-[0-9a-f]+" /root/key) 2>&1 | grep -c ^PASS')).not.toBe('0');
  });
});

describe('journalctl --verify', () => {
  it('passes the file and names a damage as 249 does', async () => {
    const bytes = await journalBytes();
    const file = new Reader249(bytes);
    expect(verifyJournalBytes(bytes, null, stamp)).toMatchObject({ kind: 'pass' });
    const entry = file.entries()[3];
    const damaged = bytes.slice();
    damaged[entry + 64 + 8] ^= 1;
    expect(verifyJournalBytes(damaged, null, stamp)).toMatchObject({ kind: 'fail', lines: [`${entry.toString(16).padStart(6, '0')}: Hash mismatch for data object of entry`] });
    const counted = bytes.slice();
    counted[152] ^= 1;
    expect(verifyJournalBytes(counted, null, stamp)).toMatchObject({ kind: 'fail', lines: ['000098: Entry number mismatch'] });
  });

  it('gives the place of the damage in hexadecimal', async () => {
    const path = await run('ls -1 /var/log/journal/*/system.journal');
    await run(`journalctl --sync; cp ${path} /tmp/copy.journal; printf '\\001' | dd of=/tmp/copy.journal bs=1 seek=152 conv=notrunc`);
    expect(await run('journalctl --verify --file /tmp/copy.journal 2>&1')).toMatch(/^File corruption detected at \/tmp\/copy\.journal:[0-9a-f]{6} \(of 8388608 bytes, \d+%\)\.\nFAIL: \/tmp\/copy\.journal \(Bad message\)$/m);
  });
});

it('a journal saved in the compact format is still read and continued', () => {
  const identity = { path: '/var/log/journal/x/system.journal', fileId: '1'.repeat(32), seqnumId: '2'.repeat(32), machineId: '3'.repeat(32) };
  const saved = new JournalFile({ ...identity, format: COMPACT_FORMAT } as ConstructorParameters<typeof JournalFile>[0]);
  const item = (text: string): Uint8Array => new TextEncoder().encode(text);
  saved.append([item('MESSAGE=one')], 1_000_000, 10, 1, '4'.repeat(32));
  const reopened = JournalFile.opened(identity, saved.usedBytes());
  reopened.append([item('MESSAGE=two')], 2_000_000, 20, 2, '4'.repeat(32));
  expect(reopened.records).toHaveLength(2);
  expect(reopened.info()).toMatchObject({ entries: 2, headerSize: 272 });
});
