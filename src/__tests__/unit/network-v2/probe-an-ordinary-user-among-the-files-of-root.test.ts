/**
 * What an ordinary user may read, write, remove and see: the rights of
 * the files are checked for every command, not command by command.
 *
 * Measured before: `cat < /etc/shadow`, tail, grep, awk, diff, dd, source,
 * mapfile, xargs -a, install and cp -r showed a file of mode 600 to
 * anybody; `find -delete`, `install` and `shred -u` removed a file of a
 * directory the user may not write; chown was open to the group sudo;
 * test -e, ls, stat, find, globs and realpath told what lies behind a
 * closed directory; nice raised a priority; writing to /dev/full said
 * nothing.
 *
 * Authority: fixtures/an-ordinary-user-among-the-files-of-root.json, the
 * answers of a real machine (coreutils 9.4, findutils, sed, bash)
 * to the same commands typed by a user without any right, in the same
 * directory. "line 1: " and the random suffix of sed are left out, and
 * the quotes of a UTF-8 locale are compared as plain ones. The texts of
 * coreutils 8.32, which the simulator announces, are the same. The two lines of
 * awk follow gawk 5.1.0 (io.c), the awk of this image. mount and
 * umount: libmount of util-linux v2.37.2, context_mount.c. useradd:
 * lib/commonio.c of shadow 4.8.1.
 *
 * Discrimination (worktree of the parent commit): 19 of 30 fall, the one on
 * the fixture with 49 differences on 122 commands. Pass either way: the
 * WITNESS, the commands that were already refused (dd, tar, zcat, crontab,
 * ssh-keygen, cat, curl, sed) and the group sudo
 */
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

interface Fixture { readonly setup: string; readonly cases: ReadonlyArray<{ readonly command: string; readonly answer: string }> }

const FIXTURE = JSON.parse(readFileSync('src/__tests__/unit/network-v2/fixtures/an-ordinary-user-among-the-files-of-root.json', 'utf8')) as Fixture;

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);
const asLea = (command: string): Promise<string> => run(`cd /tmp; su lea -c '${command.replace(/'/g, `'\\''`)}' < /dev/null`);

const plain = (text: string): string => text.trim()
  .replace(/line 1: /g, '').replace(/sed[A-Za-z0-9]{6}(?=:)/, 'sedXXXXXX').replace(/[‘’]/g, "'");

async function boot(): Promise<void> {
  server = new LinuxServer('linux-server', 'vm', 0, 0);
  server.powerOn();
  await run('useradd -m -s /bin/bash lea');
}

describe('a real machine answers the same', () => {
  beforeAll(async () => {
    await boot();
    await run(FIXTURE.setup);
  });
  it('to every command of the fixture', async () => {
    const differences: string[] = [];
    for (const { command, answer } of FIXTURE.cases) {
      const said = await asLea(`${command}\necho "[$?]"`);
      if (plain(said) !== plain(answer)) differences.push(`$ ${command}\n- ${plain(answer)}\n+ ${plain(said).slice(0, 300)}`);
    }
    expect(differences).toEqual([]);
    expect((await run('ls /srv/r')).split(/\s+/).filter((name) => /^[a-z]$/.test(name)).length).toBe(26);
  }, 60_000);
});

describe('the content of a closed file', () => {
  beforeEach(async () => {
    await boot();
    await run('echo SECRET > /etc/s; chmod 600 /etc/s; mkdir -p /srv/o; cp -p /etc/s /srv/o/s; echo SECRET > /root/s; chmod 777 /root/s');
  });
  it('WITNESS: root and the owner read it', async () => {
    expect(await run('cat < /etc/s; tail /etc/s')).toBe('SECRET\nSECRET');
    await run('chown lea /etc/s');
    expect(await asLea('cat < /etc/s; tail /etc/s')).toBe('SECRET\nSECRET');
  });
  it('dd without of= writes on its standard output', async () => {
    expect(await run('dd if=/etc/s bs=1 skip=2 count=3 status=none')).toBe('CRE');
  });
  it.each([
    'xxd /etc/s', 'date -f /etc/s', 'read x < /etc/s; echo $x', 'exec 3< /etc/s; cat <&3', 'echo $(< /etc/s)', 'while read l; do echo $l; done < /etc/s',
    'zcat /etc/s', 'install /etc/s /tmp/z; cat /tmp/z', 'cp -r /srv/o /tmp/z; cat /tmp/z/s', 'tar cf - /srv/o', 'grep -r . /srv/o', 'bash < /etc/s',
    'awk "BEGIN{while((getline l < \\"/etc/s\\")>0) print l}"', 'sed "r /etc/s" /etc/hostname', 'ln -s /etc/s /tmp/l; cat /tmp/l', 'dd if=/etc/s', 'file -f /etc/s',
    'cat < /root/s', 'crontab /etc/s', 'ssh-keygen -y -f /etc/s', 'curl -d @/etc/s http://127.0.0.1/', 'column /etc/s', 'cat <(cat /etc/s)',
  ])('%s keeps it', async (command) => {
    expect(await asLea(command)).not.toContain('SECRET');
  });
});

describe('what the real machine of the fixture has not', () => {
  beforeEach(boot);
  it('mount, umount, useradd and groupadd', async () => {
    expect(await asLea('mount /dev/sda1 /mnt; echo $?')).toBe('mount: /mnt: must be superuser to use mount.\n32');
    expect(await asLea('umount /mnt; echo $?')).toBe('umount: /mnt: not mounted.\n1');
    expect(await asLea('umount /proc; echo $?')).toBe('umount: /proc: must be superuser to unmount.\n32');
    expect(await asLea('groupadd x')).toBe('groupadd: Permission denied.\ngroupadd: cannot lock /etc/group; try again later.');
  });
  it('the group sudo gives nothing without sudo', async () => {
    await run('usermod -aG sudo lea');
    expect(await asLea('chown lea /etc/passwd')).toMatch(/^chown: changing ownership of .\/etc\/passwd.: Operation not permitted$/);
  });
  it('a file its owner may write is copied over, whatever the directory', async () => {
    await run('mkdir /srv/p; echo a > /srv/p/f; chown lea /srv/p/f; echo b > /srv/p/g');
    expect(await asLea('cp /etc/hostname /srv/p/f; cat /srv/p/f')).toBe('vm');
  });
});

describe('/dev/full', () => {
  beforeEach(boot);
  it('refuses every byte, each program in its words', async () => {
    expect(await run('echo a > /dev/full; echo $?')).toBe('-bash: echo: write error: No space left on device\n1');
    expect(await run('sh -c "echo a > /dev/full"')).toBe('sh: 1: echo: echo: I/O error');
    expect(await run('ls / > /dev/full; echo $?')).toBe('ls: write error: No space left on device\n2');
    expect(await run('sed p /etc/hostname > /dev/full; echo $?')).toBe("sed: couldn't flush stdout: No space left on device\n4");
    expect(await run('sort -o /dev/full /etc/hostname; echo $?')).toBe('sort: fflush failed: /dev/full: No space left on device\nsort: write error\n2');
    expect(await run('echo a | tee /dev/full; echo $?')).toBe('a\ntee: /dev/full: No space left on device\n1');
    expect(await run(': > /dev/full; echo $?')).toBe('0');
    expect(await run('head -c 2 /dev/full | od -An -tx1')).toBe(' 00 00');
  });
});
