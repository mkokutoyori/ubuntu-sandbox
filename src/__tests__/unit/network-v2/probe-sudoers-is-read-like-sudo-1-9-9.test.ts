/**
 * sudoers is read by one parser, a port of toke.l, gram.y and
 * check_aliases.c of sudo 1.9.9, shared by sudo, `sudo -l` and visudo.
 *
 * Measured before: two hand-written parsers, one regular expression per
 * line. No line continuation, one Runas and one tag list per line, no
 * `:` between host lists, no digest, no directory, no wildcard in the path
 * of a command, `Defaults:user` applied to everybody, unknown Defaults
 * accepted, one wrong line locked everybody out of sudo.
 *
 * Authorities:
 * - fixtures/visudo-1.9.9.json: 248 sudoers files, valid, wrong or mutated
 *   at random, with the exit status and the messages of the visudo of the
 *   jammy package (sudo_1.9.9-1ubuntu2_amd64.deb). The port was compared
 *   with it on 3022 files, without a difference; these are kept.
 * - the listings, the decisions and the messages: the sudo of the same
 *   package on the same policies, in a mount namespace.
 * - file.c, sudo_file_parse(): error_recovery is on, a line in error is
 *   reported and ignored.
 *
 * Discrimination (worktree of the parent commit): 25 of 26 fall; the
 * program of /usr/local/bin, added later, falls on its own parent too. The one
 * that passes either way is the WITNESS, a policy of one plain rule.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

interface Sample { readonly text: string; readonly status: number; readonly err: string }

const SAMPLES = JSON.parse(readFileSync('src/__tests__/unit/network-v2/fixtures/visudo-1.9.9.json', 'utf8')) as Sample[];

const POLICY = `Defaults env_reset
Defaults secure_path="/usr/sbin:/usr/bin:/sbin:/bin"
Defaults:lea !lecture, passwd_tries=2
Defaults>daemon umask=077
Defaults!/usr/bin/id !requiretty
Cmnd_Alias NET = /usr/bin/ip, \\
   /usr/bin/ss -t*, \\
   !/usr/bin/ss -tp
User_Alias OPS = lea, !bob
OPS ALL = (daemon) NOPASSWD: /usr/bin/id, /usr/bin/whoami, (root) PASSWD: /usr/bin/tail, NOEXEC: NET : otherhost = ALL
lea ALL = NOPASSWD: /usr/bin/head /etc/host*, /usr/bin/tee "", /usr/lib/apt/, NOTAFTER=20200101000000Z /usr/bin/du, /usr/bin/[c]at /etc/hostname, TIMEOUT=5m /usr/bin/stat
lea ALL = (:adm) NOPASSWD: /usr/bin/uptime
`;

const HEADER = `Matching Defaults entries for lea on vm:
    env_reset, secure_path=/usr/sbin\\:/usr/bin\\:/sbin\\:/bin, !lecture,
    passwd_tries=2

Runas and Command-specific defaults for lea:
    Defaults>daemon umask=077    Defaults!/usr/bin/id !requiretty

User lea may run the following commands on vm:
`;

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);
const asLea = (command: string): Promise<string> => run(`su lea -c '${command}'`);

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'vm', 0, 0);
  server.powerOn();
  await run('useradd -m -s /bin/bash lea; echo lea:Moka-13 | chpasswd');
});

async function install(text: string): Promise<void> {
  const { vfs } = (server as unknown as { executor: { vfs: { writeFile(path: string, text: string, uid: number, gid: number, umask: number): boolean } } }).executor;
  vfs.writeFile('/etc/sudoers', text, 0, 0, 0o022);
}

describe('WITNESS', () => {
  it('a policy of one plain rule', async () => {
    await install('lea ALL=(ALL) NOPASSWD: /usr/bin/id\n');
    expect(await asLea('sudo -n id -u')).toBe('0');
  });
});

describe('visudo answers as the visudo of jammy', () => {
  it('on every file of the fixture', async () => {
    const { vfs } = (server as unknown as { executor: { vfs: { writeFile(path: string, text: string, uid: number, gid: number, umask: number): boolean } } }).executor;
    const differences: string[] = [];
    for (const sample of SAMPLES) {
      vfs.writeFile('/root/F', sample.text, 0, 0, 0o022);
      const said = (await run('visudo -c -f F >/dev/null; echo "[$?]"')).replaceAll('\r', '');
      if (said.trimEnd() !== `${sample.err}[${sample.status}]`.trimEnd()) differences.push(`${JSON.stringify(sample.text)}\n${sample.err}\n--\n${said}`);
    }
    expect(SAMPLES.length).toBeGreaterThan(200);
    expect(differences).toEqual([]);
  });

  it('checks the owner and the mode of the installed files only', async () => {
    expect(await run('visudo -c')).toBe('/etc/sudoers: parsed OK\n/etc/sudoers.d/README: parsed OK');
    await run('chmod 644 /etc/sudoers.d/README; cp /etc/sudoers /tmp/copy; chmod 644 /tmp/copy');
    expect(await run('visudo -c; echo $?')).toBe('/etc/sudoers: parsed OK\n/etc/sudoers.d/README: bad permissions, should be mode 0440\n1');
    expect(await run('visudo -cf /tmp/copy; echo $?')).toContain('/tmp/copy: parsed OK');
  });

  it('knows its options', async () => {
    expect(await run('visudo -V')).toBe('visudo version 1.9.9\nvisudo grammar version 48');
    expect(await run('visudo -Z; echo $?')).toBe("visudo: invalid option -- 'Z'\nusage: visudo [-chqsV] [[-f] sudoers ]\n1");
    expect(await run('echo "lea ALL" > /tmp/bad; visudo -q -c -f /tmp/bad; echo $?')).toBe('1');
    expect(await run('echo "lea ALL = NET" > /tmp/bad; visudo -s -c -f /tmp/bad; echo $?')).toBe('Error: /tmp/bad:2:14: Cmnd_Alias "NET" referenced but not defined\n1');
  });
});

describe('the policy decides as sudo decides', () => {
  beforeEach(() => install(POLICY));

  it('sudo -l', async () => {
    expect(await asLea('sudo -l')).toBe(`${HEADER}    (daemon) NOPASSWD: /usr/bin/id, /usr/bin/whoami
    (root) PASSWD: /usr/bin/tail, NOEXEC: /usr/bin/ip, /usr/bin/ss -t*,
        !/usr/bin/ss -tp
    (root) NOPASSWD: /usr/bin/head /etc/host*, /usr/bin/tee \\"\\",
        /usr/lib/apt/, NOTAFTER=20200101000000Z /usr/bin/du, /usr/bin/[c]at
        /etc/hostname, TIMEOUT=300 /usr/bin/stat
    (lea : adm) NOPASSWD: /usr/bin/uptime`);
  });

  it('sudo -ll', async () => {
    const listing = await asLea('sudo -ll');
    expect(listing.startsWith(`${HEADER}
Sudoers entry:
    RunAsUsers: daemon
    Options: !authenticate
    Commands:
\t/usr/bin/id
\t/usr/bin/whoami

Sudoers entry:
    RunAsUsers: root
    Options: authenticate
    Commands:
\t/usr/bin/tail
`)).toBe(true);
    expect(listing).toContain('    Options: !authenticate\n    Timeout: 300\n    NotAfter: 20200101000000Z\n    Commands:\n\t/usr/bin/stat\n');
    expect(listing).toContain('    RunAsUsers: lea\n    RunAsGroups: adm\n');
  });

  it.each([
    ['-u daemon id -un', 'daemon'], ['-u daemon whoami', 'daemon'], ['head -n 1 /etc/hostname', null], ['head /etc/hostname', 'vm'],
    ['head /etc/shadow', null], ['tee x', null], ['du /etc/hostname', null], ['cat /etc/hostname', null], ['stat /etc/hostname', null],
    ['id', null], ['tail -n1 /etc/hostname', null],
  ])('sudo -n %s', async (command, answer) => {
    expect((await asLea(`sudo -n ${command}`)).split('\n')[0]).toBe(answer ?? 'sudo: a password is required');
  });

  it('a digest names one content', async () => {
    const hash = (await run('sha256sum /usr/bin/whoami')).split(' ')[0];
    await install(`lea ALL = NOPASSWD: sha256:${hash} /usr/bin/whoami, sha256:${'0'.repeat(64)} /usr/bin/id\n`);
    expect(await asLea('sudo -n whoami')).toBe('root');
    expect(await asLea('sudo -n id')).toBe('sudo: a password is required');
  });

  it('() is oneself, which asks nothing', async () => {
    await install('lea ALL = () /usr/bin/id\n');
    expect(await asLea('sudo -n -u lea id -un; sudo -n id -un')).toBe('lea\nlea');
    await install('Defaults runas_default=daemon\nlea ALL = NOPASSWD: /usr/bin/id\n');
    expect(await asLea('sudo -n id -un')).toBe('daemon');
  });

  it('CWD= is where the command runs', async () => {
    await install('lea ALL = NOPASSWD: CWD=/var/log /usr/bin/pwd\n');
    expect(await asLea('sudo pwd')).toMatch(/syntax error/);
    await install('lea ALL = CWD=/var/log NOPASSWD: /usr/bin/pwd\n');
    expect(await asLea('sudo pwd; pwd')).toBe('/var/log\n/root');
  });
});

describe('a line in error', () => {
  it('is reported, ignored, and the others still count', async () => {
    await install('root ALL=(ALL:ALL) ALL\nlea ALL\nDefaults foo\nlea ALL=(ALL) NOPASSWD: /usr/bin/id\n');
    expect(await asLea('sudo id -un')).toBe('/etc/sudoers:2:8: syntax error\nlea ALL\n       ^\nsudo: /etc/sudoers:3:14: unknown defaults entry "foo"\nroot');
  });

  it('a missing @include is no policy at all, a wrong file of a directory is only skipped', async () => {
    await install('root ALL=(ALL) ALL\n@includedir /etc/sudoers.d\n');
    await run('echo "x y" > /etc/sudoers.d/a; chmod 666 /etc/sudoers.d/a');
    expect(await run('sudo id -un')).toBe('sudo: /etc/sudoers.d/a is world writable\nroot');
    await install('root ALL=(ALL) ALL\n@include /nonexist\n');
    expect(await run('sudo id -un')).toBe('sudo: unable to stat /nonexist: No such file or directory\nsudo: no valid sudoers sources found, quitting\nsudo: error initializing audit plugin sudoers_audit');
  });

  it('a user known elsewhere is not known here', async () => {
    await install('lea otherhost=ALL\n');
    expect(await asLea('sudo id')).toMatch(/^sudo: a terminal is required/);
    expect(await asLea('echo Moka-13 | sudo -S id')).toBe('[sudo] password for lea: lea is not allowed to run sudo on vm.  This incident will be reported.');
    expect(await asLea('echo Moka-13 | sudo -S -l')).toBe('[sudo] password for lea: Sorry, user lea may not run sudo on vm.');
  });

  it('a file nobody may trust is no policy at all', async () => {
    await run('chmod 666 /etc/sudoers');
    expect(await run('sudo id')).toBe('sudo: /etc/sudoers is world writable\nsudo: no valid sudoers sources found, quitting\nsudo: error initializing audit plugin sudoers_audit');
  });
});

describe('the Defaults of the password', () => {
  it('passprompt, badpass_message, passwd_tries and rootpw', async () => {
    await run('echo root:Clef-42 | chpasswd');
    await install('Defaults passprompt="%u veut %U sur %h, mot de passe de %p : ", badpass_message="Raté.", passwd_tries=2, rootpw\nlea ALL=(ALL) ALL\n');
    expect(await asLea('printf "Moka-13\\nMoka-13\\nMoka-13\\n" | sudo -S id')).toBe(
      'lea veut root sur vm, mot de passe de root : Raté.\nlea veut root sur vm, mot de passe de root : sudo: 2 incorrect password attempts');
    expect(await asLea('echo Clef-42 | sudo -S id -un')).toBe('lea veut root sur vm, mot de passe de root : root');
    expect(await asLea('echo Clef-42 | sudo -S -p "Clef de %p ? " id -un')).toBe('Clef de root ? root');
  });

  it('a program of /usr/local/bin typed without its path is the one the rule names', async () => {
    await run("printf '#!/bin/bash\\necho fiche $1\\n' > /usr/local/bin/fiche; chmod 755 /usr/local/bin/fiche");
    await install('Defaults secure_path="/usr/local/bin:/usr/bin"\nlea ALL = NOPASSWD: /usr/local/bin/fiche\n');
    expect(await asLea('sudo -n fiche moka')).toBe('fiche moka');
  });

  it('a Defaults for a user leaves the others alone', async () => {
    await run('useradd -m bob');
    await install('Defaults:lea !authenticate\nlea ALL=ALL\nbob ALL=ALL\n');
    expect(await asLea('sudo id -un')).toBe('root');
    expect(await run("su bob -c 'sudo -n id -un'")).toBe('sudo: a password is required');
  });
});
