/**
 * dpkg, dpkg-query and apt-mark answer from /var/lib/dpkg, and every command
 * of the machine has a file that a package owns.
 *
 * Measured before: `dpkg -S`, `-L`, `-s`, `-V`, `-r`, `-P` answered "need an
 * action option"; `dpkg-query` and `apt-mark` did not exist; `which nft`
 * answered /usr/bin/nft and `which cd` /usr/bin/cd, two files nobody could
 * list.
 *
 * Authority: dpkg 1.21.1 (src/querycmd.c, src/verify.c, src/select.c,
 * src/remove.c, src/main.c, lib/dpkg/pkg-format.c) and apt 2.4.5
 * (cmdline/apt-mark.cc). The database the simulator writes was exported and
 * read by a real dpkg on 88 command lines; the differences left are the
 * order of a hash table, the two texts that 1.22 changed and the exit status
 * of a bad --showformat. Paths and owners come from Contents-amd64 of jammy.
 *
 * Discrimination (worktree of the parent commit): 25 of the 26 cases fall.
 * The witness, a file of no package, passes either way.
 * Later, when the lists became the whole archives: 3 of the 28 cases fall on
 * the commit before (`-L sudo`, the file count of coreutils, what the
 * installation makes); the others are its non-regression.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).replace(/\n$/, '');
const lines = async (command: string): Promise<string[]> => (await run(command)).trimEnd().split('\n');

beforeEach(() => {
  server = new LinuxServer('linux-server', 'srv', 0, 0);
});

describe('who owns this file', () => {
  it('finds the package of a program at the path the package gives it', async () => {
    expect(await lines('dpkg -S /bin/ls /usr/bin/passwd /usr/sbin/cron')).toEqual([
      'coreutils: /bin/ls', 'passwd: /usr/bin/passwd', 'cron: /usr/sbin/cron',
    ]);
  });

  it('does not know the merged path, as on jammy', async () => {
    expect(await lines('dpkg -S /usr/bin/ls; echo $?')).toEqual(['dpkg-query: no path found matching pattern /usr/bin/ls', '1']);
  });

  it('searches a fragment and asks for a pattern', async () => {
    expect(await lines('dpkg -S sudoers.d/R')).toEqual(['sudo: /etc/sudoers.d/README']);
    expect(await lines('dpkg -S; echo $?')).toEqual([
      'dpkg-query: error: --search needs at least one file name pattern argument', '',
      'Use --help for help about querying packages.', '2',
    ]);
  });
});

describe('what a package holds', () => {
  it('lists files with their directories', async () => {
    const listed = await lines('dpkg -L sudo');
    expect(listed.slice(0, 9)).toEqual(['/.', '/etc', '/etc/pam.d', '/etc/pam.d/sudo', '/etc/pam.d/sudo-i', '/etc/sudo.conf', '/etc/sudo_logsrvd.conf', '/etc/sudoers', '/etc/sudoers.d']);
    expect(listed).toEqual(expect.arrayContaining(['/usr/bin/sudoreplay', '/usr/share/man/man8/visudo.8.gz', '/usr/share/doc/sudo/copyright']));
  });

  it('knows every file of the archive, the documentation as much as the programs', async () => {
    expect((await lines('dpkg -L coreutils')).length).toBe(367);
    expect(await lines('dpkg -S /usr/share/man/man1/ls.1.gz /usr/bin/id /bin/ping')).toEqual(['coreutils: /usr/share/man/man1/ls.1.gz', 'coreutils: /usr/bin/id', 'iputils-ping: /bin/ping']);
    expect(await run('dpkg -S /usr/lib/openssh/sftp-server')).toBe('openssh-sftp-server: /usr/lib/openssh/sftp-server');
  });

  it('does not claim what the installation makes: a link of update-alternatives, an account file', async () => {
    expect(await lines('dpkg -S /usr/bin/awk /etc/passwd')).toEqual([
      'dpkg-query: no path found matching pattern /usr/bin/awk', 'dpkg-query: no path found matching pattern /etc/passwd',
    ]);
    expect(await run('wc -l < /var/lib/dpkg/info/sudo.list')).toBe(String((await lines('dpkg -L sudo')).length));
  });

  it('prints the paragraph of the status file, conffiles hashed', async () => {
    const status = await run('dpkg -s sudo');
    expect(status).toMatch(/^Package: sudo\nStatus: install ok installed\nPriority: important\nSection: admin\n/);
    expect(status).toContain(`\nConffiles:\n /etc/pam.d/sudo ${(await run('md5sum /etc/pam.d/sudo')).slice(0, 32)}\n`);
    expect(await run('cat /var/lib/dpkg/status')).toContain(status.trim());
  });

  it('names the package that is not there', async () => {
    expect(await lines('dpkg -s nope; echo $?')).toEqual([
      "dpkg-query: package 'nope' is not installed and no information is available",
      'Use dpkg --info (= dpkg-deb --info) to examine archive files.', '1',
    ]);
  });

  it('shows fields through a format', async () => {
    expect(await run("dpkg-query -W -f '${Package;-6}|${db:Status-Abbrev}|${Essential}|${nope}|' bash sudo"))
      .toBe('bash  |ii |yes||sudo  |ii |||');
  });

  it('sizes the columns of the list on what it prints', async () => {
    expect((await lines('dpkg -l bash')).slice(2)).toEqual([
      '|/ Err?=(none)/Reinst-required (Status,Err: uppercase=bad)',
      '||/ Name           Version      Architecture Description',
      '+++-==============-============-============-=================================',
      'ii  bash           5.1-6ubuntu1 amd64        GNU Bourne Again SHell',
    ]);
  });
});

describe('has a file been changed', () => {
  it('says nothing of an untouched machine', async () => {
    expect(await run('dpkg -V')).toBe('');
  });

  it('sees the replaced program, the edited and the removed configuration', async () => {
    await run('echo evil > /usr/bin/ls; echo "# x" >> /etc/ssh/ssh_config; rm /etc/crontab');
    expect(await lines('dpkg -V; echo $?')).toEqual([
      '??5??????   /bin/ls', 'missing   c /etc/crontab', '??5?????? c /etc/ssh/ssh_config', '0',
    ]);
  });

  it('still sees it when the change came before the first dpkg, and after a reload of the database', async () => {
    await run('echo evil >> /etc/pam.d/su');
    expect(await run('dpkg -V util-linux')).toBe('??5?????? c /etc/pam.d/su');
    await run('dpkg -l');
    expect(await run('dpkg -V util-linux')).toBe('??5?????? c /etc/pam.d/su');
  });

  it('cannot check what the user cannot read', async () => {
    await run('useradd -m lea');
    expect(await lines('su lea -c "dpkg -V sudo"')).toEqual(['????????? c /etc/sudoers', '????????? c /etc/sudoers.d/README']);
  });

  it('gets its program back from a reinstallation', async () => {
    await run('echo evil >> /usr/bin/id; echo "# mine" >> /etc/sudoers');
    expect(await run('dpkg -V coreutils')).toBe('??5??????   /usr/bin/id');
    const out = await run('apt install --reinstall coreutils');
    expect(out).toMatch(/\n0 upgraded, 0 newly installed, 1 reinstalled, 0 to remove and [1-9]\d* not upgraded\.\n/);
    expect(out).toContain('Unpacking coreutils (8.32-4.1ubuntu1) over (8.32-4.1ubuntu1) ...');
    expect(await run('dpkg -V coreutils sudo')).toBe('??5?????? c /etc/sudoers');
    expect(await run('grep Reinstall: /var/log/apt/history.log')).toBe('Reinstall: coreutils:amd64 (8.32-4.1ubuntu1)');
  });
});

describe('removing', () => {
  it('refuses an essential package and a dependency still needed', async () => {
    expect(await lines('dpkg -r bash; echo $?')).toEqual([
      'dpkg: error processing package bash (--remove):', ' this is an essential package; it should not be removed',
      'Errors were encountered while processing:', ' bash', '1',
    ]);
    expect(await run('dpkg -r openssl')).toContain(' ca-certificates depends on openssl (>= 1.1.1).\n');
    expect(await lines('command -v openssl')).toEqual(['/usr/bin/openssl']);
  });

  it('keeps the configuration on -r and takes it away on -P', async () => {
    await run('dpkg -r cron');
    expect(await run('dpkg-query -W -f \'${Status}\' cron')).toBe('deinstall ok config-files');
    expect(await run('ls /etc/crontab')).toBe('/etc/crontab');
    await run('dpkg -P cron');
    expect(await run('ls /etc/crontab')).toContain('No such file or directory');
    expect(await run('dpkg -L cron')).toContain("dpkg-query: package 'cron' is not installed");
  });

  it('leaves nothing behind a package without configuration, and which forgets the program', async () => {
    await run('apt-get remove -y mtr-tiny');
    expect(await run('dpkg -l mtr-tiny')).toBe('dpkg-query: no packages found matching mtr-tiny');
    expect(await run('which mtr')).toBe('');
  });

  it('is for root only', async () => {
    await run('useradd -m lea');
    expect(await run('su lea -c "dpkg -r cron"')).toBe('dpkg: error: requested operation requires superuser privilege');
  });
});

describe('holding a package back', () => {
  it('writes hold in the status file and apt upgrade leaves the package alone', async () => {
    expect(await run('apt-mark hold sudo')).toBe('sudo set on hold.');
    expect(await run('apt-mark hold sudo')).toBe('sudo was already set on hold.');
    expect(await run('apt-mark showhold')).toBe('sudo');
    expect(await run('dpkg -l sudo | tail -1')).toMatch(/^hi {2}sudo/);
    const before = await run('dpkg-query -W -f \'${Version}\' sudo');
    expect(await run('apt-get upgrade -y')).toContain('The following packages have been kept back:\n  sudo\n');
    expect(await run('dpkg-query -W -f \'${Version}\' sudo')).toBe(before);
    expect(await run('apt-mark unhold sudo')).toBe('Canceled hold on sudo.');
    expect(await run('apt-get upgrade -y')).toContain('Setting up sudo (');
  });

  it('reads selections on standard input', async () => {
    await run('echo "sudo hold" | dpkg --set-selections');
    expect(await run('dpkg --get-selections sudo')).toBe('sudo\t\t\t\t\t\thold');
  });

  it('refuses to remove a held package without being told so', async () => {
    await run('apt-mark hold nginx');
    expect(await run('apt-get remove -y nginx'))
      .toContain('E: Held packages were changed and -y was used without --allow-change-held-packages.');
    expect(await run('dpkg-query -W -f \'${db:Status-Status}\' nginx')).toBe('installed');
  });

  it('marks the dependencies apt brought by itself', async () => {
    await run('apt-get install -y ipset-persistent');
    expect(await run('apt-mark showauto')).toBe('netfilter-persistent');
  });
});

describe('a command is a file', () => {
  it('answers the directory where the package puts it', async () => {
    expect(await lines('which nft sysctl visudo apt id')).toEqual([
      '/usr/sbin/nft', '/usr/sbin/sysctl', '/usr/sbin/visudo', '/usr/bin/apt', '/usr/bin/id',
    ]);
  });

  it('has no file for a shell builtin', async () => {
    expect(await run('which cd umask')).toBe('');
  });

  it('never announces a path that ls cannot show', async () => {
    const ghosts = await run('for c in $(compgen -c | sort -u); do p=$(type -P $c); [ -n "$p" ] && [ ! -e "$p" ] && echo $c; done');
    expect(ghosts).toBe('');
  });

  it('is executable by everyone', async () => {
    expect(await lines('stat -c %a /usr/bin/wg /usr/bin/macchanger /usr/sbin/nft')).toEqual(['755', '755', '755']);
  });

  it('witness: a file outside every package has no owner', async () => {
    await run('touch /opt/mine');
    expect(await run('ls /opt/mine')).toBe('/opt/mine');
  });
});
