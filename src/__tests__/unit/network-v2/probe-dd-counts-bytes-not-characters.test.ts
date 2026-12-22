/**
 * dd copies BYTES: `count=`, `skip=`, `seek=` and the "N bytes copied" line count octets (coreutils dd.c reads
 * into a byte buffer), and /dev/random is the character device 1:8 beside /dev/urandom 1:9 (Linux
 * Documentation/admin-guide/devices.txt).
 *
 * Measured on the base (`git stash push -- src/network src/crypto`, 21/12/2026, after the VFS moved to bytes):
 * dd still counted the UTF-16 characters of the file text. `dd if=café of=… bs=1 count=4` wrote the five bytes
 * of `café`; `printf café | dd` reported 4 bytes for 5; `skip=3` reported `1+0 records` for the two bytes of
 * `é`; /dev/urandom produced `String.fromCharCode(0..255)`, so overwriting 8 bytes in place left `stat` at 16 and
 * `wc -c` at 20; /dev/random did not exist; and `dd if=/dev/zero bs=1k count=4` declared 4096 bytes that no reader
 * saw (`wc -c` 0) while `truncate` materialises zeros up to MATERIALIZED_FILE_LIMIT.
 *
 * 9 cases, 7 fall on the base. Pass either way: the WITNESS (an ASCII copy) and the 2 MiB /dev/zero file, whose
 * size is declared beyond MATERIALIZED_FILE_LIMIT as before (structural).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let host: LinuxServer;
const sh = (command: string) => host.executeCommand(command);

beforeEach(async () => {
  host = new LinuxServer('linux-server', 'S1');
  await sh("printf 'caf\\303\\251' > /tmp/cafe");
});

describe('dd counts bytes', () => {
  it('WITNESS: an ASCII copy of four bytes', async () => {
    await sh("printf 'abcdef' > /tmp/a");
    expect(await sh('dd if=/tmp/a of=/tmp/b bs=1 count=4 2>&1')).toContain('4 bytes copied');
    expect(await sh('xxd /tmp/b')).toContain('6162 6364');
    expect(await sh('stat -c %s /tmp/b')).toBe('4');
  });

  it('count=4 copies the first four bytes of café, cutting the é', async () => {
    await sh('dd if=/tmp/cafe of=/tmp/out bs=1 count=4');
    expect(await sh('xxd /tmp/out')).toMatch(/^00000000: 6361 66c3 {2}/);
    expect(await sh('wc -c < /tmp/out')).toBe('4');
  });

  it('a piped café is five bytes', async () => {
    expect(await sh("printf 'caf\\303\\251' | dd of=/tmp/out 2>&1")).toContain('5 bytes copied');
    expect(await sh('stat -c %s /tmp/out')).toBe('5');
  });

  it('skip=3 copies the two bytes of the é', async () => {
    expect(await sh('dd if=/tmp/cafe of=/tmp/out bs=1 skip=3 2>&1')).toContain('2+0 records in');
    expect(await sh('xxd /tmp/out')).toContain('c3a9');
  });

  it('eight random bytes written in place keep the file at sixteen bytes for stat and wc alike', async () => {
    await sh("printf 'AAAAAAAAAAAAAAAA' > /tmp/f");
    await sh('dd if=/dev/urandom of=/tmp/f bs=1 count=8 seek=4 conv=notrunc');
    expect(await sh('stat -c %s /tmp/f')).toBe('16');
    expect(await sh('wc -c < /tmp/f')).toBe('16');
    expect(await sh('head -c 4 /tmp/f')).toBe('AAAA');
    expect(await sh('tail -c 4 /tmp/f')).toBe('AAAA');
  });

  it('/dev/random is the character device 1, 8 and dd reads it', async () => {
    expect(await sh('ls -l /dev/random')).toMatch(/^crw-rw-rw- 1 root root 1, 8 /);
    expect(await sh('dd if=/dev/random of=/tmp/r bs=16 count=1 2>&1')).toContain('16 bytes copied');
    expect(await sh('wc -c < /tmp/r')).toBe('16');
  });

  it('four kibibytes of /dev/zero are four kibibytes for every reader', async () => {
    await sh('dd if=/dev/zero of=/tmp/z bs=1k count=4');
    expect(await sh('stat -c %s /tmp/z')).toBe('4096');
    expect(await sh('wc -c < /tmp/z')).toBe('4096');
  });

  it('a new file filled from /dev/urandom holds the random bytes, not zeros', async () => {
    await sh('dd if=/dev/urandom of=/tmp/rand bs=64 count=1');
    expect(await sh('wc -c < /tmp/rand')).toBe('64');
    expect(await sh('xxd /tmp/rand')).not.toContain('0000 0000 0000 0000 0000 0000 0000 0000');
  });

  it('two mebibytes of /dev/zero keep a declared size beyond the materialisation limit', async () => {
    await sh('dd if=/dev/zero of=/tmp/big bs=1M count=2');
    expect(await sh('stat -c %s /tmp/big')).toBe('2097152');
  });
});
