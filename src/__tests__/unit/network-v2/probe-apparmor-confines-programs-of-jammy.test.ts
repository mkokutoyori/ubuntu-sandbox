/**
 * AppArmor of jammy at work: the profiles the packages ship are loaded at boot, a program is confined when it is
 * executed, whoever runs it, and the tools read and change the policy of the kernel.
 * Authorities: AppArmor v3.0.4 (binutils/aa_status.c, aa_enabled.c, aa_exec.c, parser/parser_interface.c,
 * parser_main.c, utils/apparmor/tools.py) and linux v5.15 security/apparmor (domain.c, file.c, audit.c, lib.c).
 * Not captured on a machine: the texts and the exit statuses are the ones of those sources.
 *
 * Discrimination (worktree of the parent commit, where no aa-* command and no profile exist): every case falls but the
 * WITNESS, the same script without a profile.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

const PROFILE = `include <tunables/global>
/usr/local/bin/lit {
  include <abstractions/base>
  include <abstractions/bash>
  /usr/local/bin/lit r,
  /{,usr/}bin/cat ix,
  /srv/open r,
}
`;
const FILE = '/etc/apparmor.d/usr.local.bin.lit';

let server: LinuxServer;
const run = async (line: string): Promise<string> => (await server.executeCommand(line)).trimEnd();

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'vm', 0, 0);
  await run("printf '#!/bin/bash\\ncat $1\\n' > /usr/local/bin/lit; chmod 755 /usr/local/bin/lit; echo closed > /srv/closed; echo open > /srv/open");
  await run(`cat > ${FILE} <<'END'\n${PROFILE}END`);
});

describe('the policy jammy loads at boot', () => {
  it('is enforced, and counted', async () => {
    expect(await run('aa-enabled; aa-status --enforced; aa-status --complaining')).toBe('Yes\n11\n0');
    expect(await run('head -n 1 /sys/kernel/security/apparmor/profiles; cat /sys/module/apparmor/parameters/enabled')).toMatch(/ \(enforce\)\nY$/);
  });

  it('confines tcpdump, even for root, and only where its profile says', async () => {
    expect(await run('tcpdump -i lo -c 1 -w /srv/capture')).toContain('tcpdump: /srv/capture: Permission denied');
    expect(await run('ls -1 /srv')).toBe('closed\nopen');
  });

  it('is not for an ordinary user to read', async () => {
    expect(await run("su -s /bin/bash nobody -c 'aa-status'; echo $?")).toBe(
      'apparmor module is loaded.\nYou do not have enough privilege to read the profile set.\n4');
  });
});

describe('a profile of our own', () => {
  it('WITNESS: without it the script reads both files', async () => {
    expect(await run('lit /srv/open; lit /srv/closed')).toBe('open\nclosed');
  });

  it('refuses root what it does not name, and the kernel writes it down', async () => {
    await run(`apparmor_parser -r ${FILE}`);
    expect(await run('lit /srv/open; lit /srv/closed')).toBe('open\ncat: /srv/closed: Permission denied');
    expect(await run("grep 'apparmor=\"DENIED\"' /var/log/audit/audit.log | tail -n 1")).toMatch(
      /apparmor="DENIED" operation="open" profile="\/usr\/local\/bin\/lit" name="\/srv\/closed" pid=\d+ comm="cat" requested_mask="r" denied_mask="r" fsuid=0 ouid=0/);
  });

  it('is attached to a path: the same script elsewhere is free', async () => {
    await run(`apparmor_parser -r ${FILE}; cp /usr/local/bin/lit /root/lit`);
    expect(await run('/root/lit /srv/closed')).toBe('closed');
  });

  it('holds behind sudo and leaves the shell of the caller alone', async () => {
    await run(`apparmor_parser -r ${FILE}`);
    expect(await run('sudo lit /srv/closed; cat /srv/closed')).toBe('cat: /srv/closed: Permission denied\nclosed');
  });

  it('in complain mode lets go and writes ALLOWED', async () => {
    await run(`sed -i 's/bin.lit {/bin\\/lit flags=(complain) {/' ${FILE}; apparmor_parser -r ${FILE}`);
    expect(await run('aa-status --complaining; lit /srv/closed')).toBe('1\nclosed');
    expect(await run("grep -c 'apparmor=\"ALLOWED\".*name=\"/srv/closed\"' /var/log/audit/audit.log")).toBe('1');
  });
});

describe('apparmor_parser', () => {
  it('adds once, removes once', async () => {
    expect(await run(`apparmor_parser -a ${FILE}; echo $?`)).toBe('0');
    expect(await run(`apparmor_parser -a ${FILE}; echo $?`)).toBe('apparmor_parser: Unable to add "/usr/local/bin/lit".  Profile already exists\n239');
    expect(await run(`apparmor_parser -R ${FILE}; echo $?; lit /srv/closed`)).toBe('0\nclosed');
    expect(await run(`apparmor_parser -R ${FILE}; echo $?`)).toBe('apparmor_parser: Unable to remove "/usr/local/bin/lit".  Profile doesn\'t exist\n254');
  });

  it('loads nothing of a file it cannot read', async () => {
    await run(`sed -i 's/open r,/open r/' ${FILE}`);
    expect(await run(`apparmor_parser -r ${FILE}; aa-status --profiled`)).toBe(
      `AppArmor parser error for ${FILE} in profile ${FILE} at line 8: syntax error, unexpected TOK_CLOSE\n11`);
  });
});

describe('the tools of apparmor-utils', () => {
  it('are a package of their own', async () => {
    expect(await run('aa-complain lit')).toContain('command not found');
  });

  it('move a profile between complain, enforce and nothing', async () => {
    await run(`apt-get install -y apparmor-utils; apparmor_parser -r ${FILE}`);
    expect(await run('aa-complain /usr/local/bin/lit; lit /srv/closed')).toBe('Setting /usr/local/bin/lit to complain mode.\nclosed');
    expect(await run('aa-enforce lit; lit /srv/closed')).toBe('Setting /usr/local/bin/lit to enforce mode.\ncat: /srv/closed: Permission denied');
    expect(await run('aa-disable lit; readlink /etc/apparmor.d/disable/usr.local.bin.lit; lit /srv/closed')).toBe(
      `Disabling /usr/local/bin/lit.\n${FILE}\nclosed`);
  });
});

describe('aa-exec and the unit', () => {
  it('runs any command under a named profile', async () => {
    await run(`apparmor_parser -r ${FILE}`);
    expect(await run('aa-exec -p /usr/local/bin/lit -- cat /srv/closed')).toBe('cat: /srv/closed: Permission denied');
    expect(await run('aa-exec -p nobody-wrote-it -- id; echo $?')).toMatch(/^\[\d+\] aa-exec: ERROR: profile 'nobody-wrote-it' does not exist\n1$/);
  });

  it('systemctl reload loads what was written since, although the unit left no process behind', async () => {
    expect(await run('systemctl reload apparmor; echo $?; aa-status --profiled')).toBe('0\n12');
  });
});

describe('auditd and the cage of a unit', () => {
  it('writes the record of a service whose disk is read-only, and goes on afterwards', async () => {
    await run("printf '[Service]\\nType=oneshot\\nExecStart=/bin/true\\nProtectSystem=strict\\n' > /etc/systemd/system/cage.service; systemctl daemon-reload; systemctl start cage");
    expect(await run("grep -c 'SERVICE_START.*unit=cage ' /var/log/audit/audit.log")).toBe('1');
    await run('tcpdump -i lo -c 1 -w /srv/capture');
    expect(await run("grep -c 'apparmor=\"DENIED\".*tcpdump' /var/log/audit/audit.log")).toBe('1');
  });
});
