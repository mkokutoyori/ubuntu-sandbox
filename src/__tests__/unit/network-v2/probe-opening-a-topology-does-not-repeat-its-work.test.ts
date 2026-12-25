/**
 * Opening a saved topology builds every machine again, and measured on the 35 machines of
 * labs/ecommerce-lumiere/topology.json the time went into the same answers computed again and again: each path walked
 * from the root of the disk, each shipped password hashed on each machine, each unit file parsed on each reload, each
 * journal field hashed twice, each UTC instant formatted by Intl.
 *
 * On the parent commit the seven cases of "the work is done once" fall. The eight of "and the answers do not change"
 * pass either way: they are the non-regression of what the memories must not break (a renamed, removed, re-created,
 * relinked or mounted directory, two machines sharing a hash without sharing a file, the bytes of a text, the walls of a
 * zone).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const counted = vi.hoisted(() => ({ sha512Crypt: 0, jenkins: 0 }));

vi.mock('@/crypto/passwords/sha512Crypt', async (original) => {
  const real = await original<typeof import('@/crypto/passwords/sha512Crypt')>();
  return { ...real, sha512Crypt: (...args: Parameters<typeof real.sha512Crypt>) => { counted.sha512Crypt += 1; return real.sha512Crypt(...args); } };
});
vi.mock('@/network/devices/linux/journal/format/JenkinsHash', async (original) => {
  const real = await original<typeof import('@/network/devices/linux/journal/format/JenkinsHash')>();
  return { ...real, jenkinsHash64: (...args: Parameters<typeof real.jenkinsHash64>) => { counted.jenkins += 1; return real.jenkinsHash64(...args); } };
});

import { utf8ToBytes } from '@/crypto/encoding';
import { sysAuditRecord } from '@/database/oracle/security/audit/OsAuditFile';
import { tokenizeDateFormat } from '@/database/oracle/functions/dateFormatModel';
import { TimeZone } from '@/network/core/time/TimeZone';
import { offsetSecondsAt, partsAt } from '@/network/core/time/TimeZoneRegistry';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { buildRecord } from '@/network/devices/linux/journal/JournalFileSet';
import { parseUnitFile } from '@/network/devices/linux/LinuxServiceManager';
import { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

const UNIT = '[Unit]\nDescription=Probe\n[Service]\nExecStart=/bin/true\n[Install]\nWantedBy=multi-user.target\n';
const AT = Date.UTC(2026, 2, 14, 9, 26, 53);

const auditFields = {
  action: 'SELECT \'é\' FROM DUAL', databaseUser: '/', privilege: 'SYSDBA', clientUser: 'oracle', clientTerminal: 'pts/0', status: 0,
  dbid: 1, sessionId: 1, userhost: 'db', clientAddress: '', actionNumber: 3,
};

function writtenIn(vfs: VirtualFileSystem, path: string, content: string): void {
  vfs.writeFile(path, content, 0, 0, 0o022);
}

describe('opening a topology: the work is done once', () => {
  it('the password every machine ships with is hashed for the first machine only', () => {
    new LinuxServer('linux-server', 'FIRST');
    const afterFirst = counted.sha512Crypt;
    new LinuxServer('linux-server', 'SECOND');
    expect(counted.sha512Crypt).toBe(afterFirst);
  });

  it('a journal record whose hash is known is not hashed again', () => {
    counted.jenkins = 0;
    const record = buildRecord([utf8ToBytes('MESSAGE=a'), utf8ToBytes('PRIORITY=6')], 1, 1, 1, 'seq', 'boot', 0xabcn);
    expect({ hashes: counted.jenkins, xor: record.xorHash }).toEqual({ hashes: 0, xor: 'abc' });
  });

  it('a unit file read twice is parsed once', () => {
    expect(parseUnitFile(UNIT)).toBe(parseUnitFile(`${UNIT}`));
  });

  it('a date format is cut into elements once', () => {
    expect(tokenizeDateFormat('Dy Mon DD HH24:MI:SS YYYY')).toBe(tokenizeDateFormat('Dy Mon DD HH24:MI:SS YYYY'));
  });

  it('the wall of a UTC instant does not go through Intl', () => {
    const formatted = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts');
    partsAt(TimeZone.UTC, AT + 1000);
    const calls = formatted.mock.calls.length;
    formatted.mockRestore();
    expect(calls).toBe(0);
  });

  it('the lengths of an Oracle audit record are counted without encoding the text', () => {
    const encoded = vi.spyOn(TextEncoder.prototype, 'encode');
    sysAuditRecord(auditFields).fileText('now');
    const calls = encoded.mock.calls.length;
    encoded.mockRestore();
    expect(calls).toBe(0);
  });

  it('a directory already reached is not walked again from the root', () => {
    const vfs = new VirtualFileSystem();
    vfs.mkdirp('/srv/a/b/c/d/e/f', 0o755, 0, 0);
    writtenIn(vfs, '/srv/a/b/c/d/e/f/first', '1');
    writtenIn(vfs, '/srv/a/b/c/d/e/f/second', '2');
    const lookups = vi.spyOn((vfs as unknown as { inodes: Map<number, unknown> }).inodes, 'get');
    vfs.resolveInode('/srv/a/b/c/d/e/f/first');
    lookups.mockClear();
    vfs.resolveInode('/srv/a/b/c/d/e/f/second');
    expect(lookups.mock.calls.length).toBeLessThanOrEqual(2);
  });
});

describe('opening a topology: and the answers do not change', () => {
  let vfs: VirtualFileSystem;

  beforeEach(() => {
    vfs = new VirtualFileSystem();
    vfs.mkdirp('/srv/old/deep', 0o755, 0, 0);
    writtenIn(vfs, '/srv/old/deep/file', 'old');
    expect(vfs.readFile('/srv/old/deep/file')).toBe('old');
  });

  it('a renamed directory is found under its new name and no longer under the old one', () => {
    expect(vfs.rename('/srv/old', '/srv/new')).toBe(true);
    expect([vfs.readFile('/srv/old/deep/file'), vfs.readFile('/srv/new/deep/file')]).toEqual([null, 'old']);
  });

  it('a directory removed then created again is the new one', () => {
    vfs.deleteFile('/srv/old/deep/file');
    vfs.rmdir('/srv/old/deep');
    expect(vfs.exists('/srv/old/deep/file')).toBe(false);
    vfs.mkdirp('/srv/old/deep', 0o755, 0, 0);
    expect(vfs.exists('/srv/old/deep/file')).toBe(false);
    writtenIn(vfs, '/srv/old/deep/file', 'again');
    expect(vfs.readFile('/srv/old/deep/file')).toBe('again');
  });

  it('a link that changes target leads to the new directory', () => {
    vfs.mkdirp('/srv/other', 0o755, 0, 0);
    writtenIn(vfs, '/srv/other/file', 'other');
    vfs.createSymlink('/srv/current', '/srv/old/deep', 0, 0);
    expect(vfs.readFile('/srv/current/file')).toBe('old');
    vfs.deleteFile('/srv/current');
    vfs.createSymlink('/srv/current', '/srv/other', 0, 0);
    expect(vfs.readFile('/srv/current/file')).toBe('other');
  });

  it('a link inside a path follows the directory it names when that one is replaced', () => {
    vfs.createSymlink('/srv/link', '/srv/old', 0, 0);
    expect(vfs.readFile('/srv/link/deep/file')).toBe('old');
    vfs.mkdirp('/srv/next/deep', 0o755, 0, 0);
    writtenIn(vfs, '/srv/next/deep/file', 'next');
    vfs.rename('/srv/old', '/srv/away');
    vfs.rename('/srv/next', '/srv/old');
    expect(vfs.readFile('/srv/link/deep/file')).toBe('next');
  });

  it('what a mount hides comes back when it is unmounted', async () => {
    const server = new LinuxServer('linux-server', 'MOUNTS');
    await server.executeCommand('mkdir -p /srv/data && echo disk > /srv/data/file && cat /srv/data/file');
    await server.executeCommand('mount -t tmpfs tmpfs /srv/data');
    const hidden = await server.executeCommand('cat /srv/data/file');
    await server.executeCommand('echo memory > /srv/data/file');
    const mounted = await server.executeCommand('cat /srv/data/file');
    await server.executeCommand('umount /srv/data');
    expect([/No such file/.test(hidden), mounted.trim(), (await server.executeCommand('cat /srv/data/file')).trim()]).toEqual([true, 'memory', 'disk']);
  });

  it('two machines that ship the same files change them separately', async () => {
    const left = new LinuxServer('linux-server', 'LEFT');
    const right = new LinuxServer('linux-server', 'RIGHT');
    const before = await right.executeCommand('cat /etc/shadow /usr/lib/systemd/system/ssh.service');
    await left.executeCommand('mkdir -p /etc/systemd/system/ssh.service.d && printf "[Service]\\nNice=5\\n" > /etc/systemd/system/ssh.service.d/n.conf && systemctl daemon-reload');
    await left.executeCommand('echo "root:changed" | chpasswd');
    const nice = await left.executeCommand('systemctl show ssh -p Nice');
    expect([nice.trim(), (await right.executeCommand('systemctl show ssh -p Nice')).trim()]).toEqual(['Nice=5', 'Nice=0']);
    expect(await right.executeCommand('cat /etc/shadow /usr/lib/systemd/system/ssh.service')).toBe(before);
  });

  it('a text has the bytes TextEncoder gives, short or long', () => {
    for (const text of ['', 'plain', 'é', 'a\u0800', '\ud83d\ude00', 'lone \ud83d', `${'x'.repeat(200)}é`]) {
      expect(Array.from(utf8ToBytes(text))).toEqual(Array.from(new TextEncoder().encode(text)));
    }
    expect(sysAuditRecord(auditFields).fileText('now')).toContain(`ACTION :[${new TextEncoder().encode(auditFields.action).length}] `);
  });

  it('the walls and offsets of UTC and of a zone with a summer time are the ones Intl gives', () => {
    const wall = (name: string, at: number): string => new Intl.DateTimeFormat('en-US', {
      timeZone: name, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    }).format(at).replace(/\D+/g, ' ');
    for (const at of [Date.UTC(1950, 1, 28, 23, 59, 59), 0, AT, AT + 999, Date.UTC(2026, 6, 1)]) {
      for (const name of ['UTC', 'Europe/Paris']) {
        const parts = partsAt(TimeZone.of(name), at);
        const two = (value: number): string => String(value).padStart(2, '0');
        expect(`${parts.month} ${parts.day} ${parts.year} ${two(parts.hour)} ${two(parts.minute)} ${two(parts.second)}`).toBe(wall(name, at));
      }
      expect(offsetSecondsAt(TimeZone.UTC, at)).toBe(0);
    }
  });
});
