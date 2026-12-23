/**
 * The cron package as its jammy postinst configures it, dpkg-statoverride, and `addgroup --system`. Sources read outside the
 * repository: cron_3.0pl1-137ubuntu3 DEBIAN/postinst (`addgroup --system crontab`, `dpkg-statoverride --update --add root
 * crontab 2755 /usr/bin/crontab`, the spool chowned root:crontab and chmod 1730, each tab owner:crontab 600), dpkg
 * 1.21.1ubuntu2 src/statcmd.c (usage, --add/--remove/--list, "an override for '%s' already exists; aborting", "no override
 * present" and exit 2, "stripping trailing /", --update), lib/dpkg/db-fsys-override.c (file format, mode and id parsing),
 * lib/dpkg/ehandle.c and options.c (`dpkg-statoverride: error: ...`, exit 2, badusage followed by the help line),
 * lib/dpkg/atomic-file.c ("unable to create new file '%s'"); adduser 3.118ubuntu5 /usr/sbin/adduser (the addsysgroup
 * branch: first free GID of FIRST_SYSTEM_GID..LAST_SYSTEM_GID, "already exists as a system group. Exiting." with exit 0).
 * findutils 4.8.0 find/exec.c (the command is execvp'd: no shell, so no `alias ls='ls --color=auto'` from .bashrc).
 * Measured before: no crontab group, /usr/bin/crontab 0755 root:root, the spool root:root, tabs root:root, no
 * dpkg-statoverride (command not found), `addgroup --system` took a GID from the user range (1000 and up), and the ls
 * that find -exec runs coloured its names in a terminal session.
 * Discriminated with git stash on src/network: 7 of the 8 cases fall. Pass either way: the WITNESS that a user still
 * installs and lists their own crontab.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

function server(): LinuxServer {
  const machine = new LinuxServer('linux-server', 'SRV');
  machine.powerOn();
  return machine;
}

async function run(machine: LinuxServer, line: string): Promise<string> {
  return machine.executeCommand(line);
}

describe('cron is configured as its postinst leaves it', () => {
  it('crontab is SGID crontab and the spool belongs to the crontab group', async () => {
    const s = server();
    expect(await run(s, 'getent group crontab')).toBe('crontab:x:104:');
    expect(await run(s, "stat -c '%A %U:%G %n' /usr/bin/crontab /var/spool/cron/crontabs")).toBe(
      '-rwxr-sr-x root:crontab /usr/bin/crontab\ndrwx-wx--T root:crontab /var/spool/cron/crontabs',
    );
  });

  it('a tab is owned by its user, group crontab, mode 600', async () => {
    const s = server();
    await run(s, 'useradd -m camille');
    await run(s, 'su camille -c "echo \\"0 1 * * * id\\" | crontab -"');
    expect(await run(s, "stat -c '%a %U:%G' /var/spool/cron/crontabs/camille")).toBe('600 camille:crontab');
  });

  it('WITNESS: the user lists the crontab they installed', async () => {
    const s = server();
    await run(s, 'useradd -m camille');
    await run(s, 'su camille -c "echo \\"0 1 * * * id\\" | crontab -"');
    expect(await run(s, 'su camille -c "crontab -l"')).toBe('0 1 * * * id');
  });
});

describe('dpkg-statoverride is dpkg 1.21.1', () => {
  it('lists the override the cron postinst recorded', async () => {
    const s = server();
    expect(await run(s, 'dpkg-statoverride --list; echo $?')).toBe('root crontab 2755 /usr/bin/crontab\n0');
    expect(await run(s, 'dpkg-statoverride --list "/opt/*"; echo $?')).toBe('1');
  });

  it('adds with --update, refuses a second override, removes once', async () => {
    const s = server();
    expect(await run(s, 'dpkg-statoverride --update --add root adm 0750 /srv/; echo $?')).toBe(
      'dpkg-statoverride: warning: stripping trailing /\n0',
    );
    expect(await run(s, "stat -c '%a %U:%G' /srv")).toBe('750 root:adm');
    expect(await run(s, 'dpkg-statoverride --add root root 755 /srv; echo $?')).toBe(
      "dpkg-statoverride: error: an override for '/srv' already exists; aborting\n2",
    );
    expect(await run(s, 'dpkg-statoverride --remove /srv; echo $?; dpkg-statoverride --remove /srv; echo $?')).toBe(
      '0\ndpkg-statoverride: warning: no override present\n2',
    );
  });

  it('a missing action and a non-root writer are errors of dpkg', async () => {
    const s = server();
    expect(await run(s, 'dpkg-statoverride; echo $?')).toBe(
      'dpkg-statoverride: error: need an action option\n\nUse --help for help about overriding file stat information.\n2',
    );
    await run(s, 'useradd -m camille');
    expect(await run(s, 'su camille -c "dpkg-statoverride --add root root 755 /x"')).toBe(
      "dpkg-statoverride: error: unable to create new file '/var/lib/dpkg/statoverride-new': Permission denied",
    );
  });
});

describe('a program run by find -exec has no shell alias', () => {
  it('ls run by find in a coloured terminal prints no colour, ls typed at the prompt does', async () => {
    const s = server();
    const session = s.openShellSession({ user: 'root' });
    const typed = await s.executeCommandInSession('ls -l /usr/bin/chage', session);
    const found = await s.executeCommandInSession('find /usr/bin -name chage -exec ls -l {} \\;', session);
    expect(typed).toContain('\x1b[');
    expect(found).not.toContain('\x1b[');
    expect(found).toMatch(/ \/usr\/bin\/chage$/);
  });
});

describe('addgroup --system takes the system range', () => {
  it('the first free GID from FIRST_SYSTEM_GID, and an existing system group is not an error', async () => {
    const s = server();
    expect(await run(s, 'addgroup --system svcgrp')).toBe("Adding group `svcgrp' (GID 127) ...\nDone.");
    expect(await run(s, 'addgroup --system svcgrp; echo $?')).toBe(
      "addgroup: The group `svcgrp' already exists as a system group. Exiting.\n0",
    );
  });
});
