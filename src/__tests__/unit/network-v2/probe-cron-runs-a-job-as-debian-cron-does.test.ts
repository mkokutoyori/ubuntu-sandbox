/**
 * A cron job runs under the shell, the environment and the PAM session that Debian's cron gives it.
 *
 * Authority: entry.c, do_command.c and env.c of cron 3.0pl1-137 (sources.debian.org): the entry keeps its text, `%` splits it into the
 * command and its standard input, SHELL/HOME/PATH are defaults and LOGNAME is imposed, USER is set on BSD only, the PAM environment comes
 * first, `execle(shell, shell, "-c", cmd)`, and the headers of the mail; the order in which `env` lists the variables is that of the hash
 * table of dash 0.5.12, recorded from the real shell.
 *
 * Measured before: the job was run by an interactive bash; `env` showed USER and `_`, and neither LANG nor PWD; `date +%Y` ran although cron
 * cuts the line at `%`; several blanks in a command became one; no PAM session was opened, so an expired account still ran its jobs; the
 * mail said `To: user@host` and had no MIME header nor `(failed)`.
 *
 * Discriminated against the parent commit: 7 of 9 cases fall. The two that pass either way are the witness that the job runs at all and the terminal left alone.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let machine: LinuxServer;
const root = (line: string): Promise<string> => machine.executeCommand(line);

async function minuteOf(crontab: string): Promise<void> {
  await root(`cat > /tmp/table <<'STOP'\n${crontab}\nSTOP\ncrontab -u bob /tmp/table`);
  machine.advanceTime(61_000);
}

describe('a cron job', () => {
  beforeEach(async () => {
    machine = new LinuxServer('linux-server', 'S1');
    await root('id bob || useradd -m bob');
  });

  it('runs', async () => {
    await minuteOf('* * * * * echo ran > /tmp/ran');
    expect((await root('cat /tmp/ran')).trim()).toBe('ran');
  });

  it('receives the PAM locale and the variables of the entry, listed as dash lists them', async () => {
    await minuteOf('X=1\n* * * * * env > /tmp/env');
    expect((await root('cat /tmp/env')).trim().split('\n')).toEqual([
      'HOME=/home/bob', 'X=1', 'LOGNAME=bob', 'PATH=/usr/bin:/bin', 'LANG=en_US.UTF-8', 'SHELL=/bin/sh', 'PWD=/home/bob',
    ]);
  });

  it('is run by the shell the table names', async () => {
    await minuteOf('* * * * * [[ a ]] > /tmp/dash 2>&1; echo $0 >> /tmp/dash');
    expect((await root('cat /tmp/dash')).trim().split('\n')).toEqual(['/bin/sh: 1: [[: not found', '/bin/sh']);
    await minuteOf('SHELL=/bin/bash\n* * * * * [[ a ]] && echo $0 > /tmp/bash');
    expect((await root('cat /tmp/bash')).trim()).toBe('/bin/bash');
  });

  it('is cut at the first % that no backslash protects, the rest being its input', async () => {
    await minuteOf('* * * * * cat > /tmp/in\\%a%one%two\\%three');
    expect((await root('cat /tmp/in%a')).trim().split('\n')).toEqual(['one', 'two%three']);
    expect(await root('tail -1 /var/log/syslog')).toMatch(/CRON\[\d+\]: \(bob\) CMD \(cat > \/tmp\/in%a\)/);
  });

  it('keeps the blanks of its command', async () => {
    await minuteOf('*  *  * * *   echo "a   b" > /tmp/blanks');
    expect((await root('cat /tmp/blanks')).trim()).toBe('a   b');
  });

  it('opens a PAM session and closes it', async () => {
    await minuteOf('* * * * * true');
    const lines = (await root("grep 'cron:session' /var/log/auth.log | tail -2")).trim().split('\n');
    expect(lines[0]).toMatch(/ CRON\[\d+\]: pam_unix\(cron:session\): session opened for user bob\(uid=\d+\) by \(uid=0\)$/);
    expect(lines[1]).toMatch(/ CRON\[\d+\]: pam_unix\(cron:session\): session closed for user bob$/);
  });

  it('is mailed with the headers of do_command.c', async () => {
    await root('systemctl start postfix');
    await minuteOf('* * * * * echo out; false');
    const mail = (await root('cat /var/mail/bob')).split('\n');
    expect(mail[1]).toMatch(/^Return-Path: </);
    expect(mail[4]).toMatch(/^Received: by \S+ \(Postfix, from userid \d+\)$/);
    expect(mail.slice(6, 16)).toEqual([
      'From: root (Cron Daemon)', 'To: bob', 'Subject: Cron <bob@S1> echo out; false (failed)', 'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: 8bit', 'X-Cron-Env: <SHELL=/bin/sh>',
      'X-Cron-Env: <HOME=/home/bob>', 'X-Cron-Env: <PATH=/usr/bin:/bin>', 'X-Cron-Env: <LOGNAME=bob>',
    ]);
    expect(mail.slice(18, 20)).toEqual(['', 'out']);
  });

  it('leaves $? and the environment of the terminal alone', async () => {
    const shell = machine.openShellSession({ user: 'root' });
    await machine.executeCommandInSession('export KEPT=1; false', shell);
    await minuteOf('* * * * * export KEPT=2; true');
    expect((await machine.executeCommandInSession('echo $? $KEPT', shell)).trim()).toBe('1 1');
  });

  it('does not run once the account has expired', async () => {
    await root('rm -f /tmp/expired; chage -E 1 bob');
    await minuteOf('* * * * * echo ran > /tmp/expired');
    expect(await root('ls /tmp/expired')).toContain('No such file or directory');
    expect(await root('grep CRON /var/log/syslog | tail -1')).toMatch(/CRON\[\d+\]: Authentication failure$/);
    await root('chage -E -1 bob');
  });
});
