/**
 * `at`, `batch`, `atq`, `atrm` and `atd` follow the sources of Debian's at 3.2.5
 * (at.c, atd.c, parsetime.l, parsetime.y, posixtm.c, perm.c, panic.c).
 *
 * Measured on the parent tree: the queue lived in memory (nothing under
 * /var/spool/cron/atjobs), `at -c` had no header, environment, umask or
 * directory, -m -M -q -t -b -v -o -u were ignored or refused, the time was read
 * by a private grammar, the job ran without its environment, the mail had
 * invented headers, and a typed `sleep` moved the clock past a job or a crontab
 * line without running either.
 *
 * DISCRIMINATION: on the parent tree 36 cases of 39 fall. The three that pass either
 * way are `5pm`, `12am` and `10:20`, which the former grammar read too. The two
 * cases behind sudo and env came later and fall on the first version of the port.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';

const SH_WARNING = 'warning: commands will be executed using /bin/sh';

let host: LinuxServer;
let root: LinuxShellSession;
let zed: LinuxShellSession;

const run = async (line: string, session = root): Promise<string> =>
  (await host.executeCommandInSession(line, session)).replace(/\n$/, '');

beforeEach(async () => {
  host = new LinuxServer('linux-server', 'S', 0, 0);
  root = host.openShellSession({ user: 'root' });
  await run('useradd -m zed; chage -d 2019-01-01 root; chage -d 2019-01-01 zed; date -u -s 2020-01-01; date -u -s "2026-12-22 12:34:20"');
  zed = host.openShellSession({ user: 'zed' });
});

describe('the time given to at', () => {
  it.each([
    ['now + 1 minute', 'Tue Dec 22 12:35:00 2026'],
    ['now+2hours', 'Tue Dec 22 14:34:00 2026'],
    ['5pm', 'Tue Dec 22 17:00:00 2026'],
    ['12am', 'Wed Dec 23 00:00:00 2026'],
    ['10:20', 'Wed Dec 23 10:20:00 2026'],
    ['10h20 tomorrow', 'Wed Dec 23 10:20:00 2026'],
    ['midnight + 2 days', 'Thu Dec 24 00:00:00 2026'],
    ['teatime next week', 'Tue Dec 29 16:00:00 2026'],
    ['mon', 'Mon Dec 28 12:34:00 2026'],
    ['dec 25 2027', 'Sat Dec 25 12:34:00 2027'],
    ['122526', 'Fri Dec 25 12:34:00 2026'],
    ['25.12.26', 'Fri Dec 25 12:34:00 2026'],
    ['noon 31 jan + 1 month', 'Wed Mar  3 12:00:00 2027'],
    ['-t 2712251200.30', 'Sat Dec 25 12:00:30 2027'],
  ])('at %s', async (typed, shown) => {
    expect(await run(`echo true | at ${typed}`)).toBe(`${SH_WARNING}\njob 1 at ${shown}`);
  });

  it.each([
    ['', 'Garbled time'],
    ['foo', 'syntax error. Last token seen: f\nGarbled time'],
    ['45', 'Error in day of month. Last token seen: 45\nGarbled time'],
    ['13pm', 'Hour too large for PM. Last token seen: pm\nGarbled time'],
    ['1261', 'Problem in minutes specification. Last token seen: 1261\nGarbled time'],
    ['14/12/26', 'Error in month number. Last token seen: /\nGarbled time'],
    ['10:00 2025-01-01', 'at: refusing to create job destined in the past'],
    ['-t x', 'invalid date format: x'],
    ['-t 12251200 noon', 'Cannot give time twice.'],
  ])('refuses at %s', async (typed, complaint) => {
    expect(await run(`echo true | at ${typed}; echo $?`)).toBe(`${complaint}\n1`);
  });
});

describe('the job file', () => {
  it('is a script of the spool that carries the umask, the environment and the directory', async () => {
    await run('cd /var/log; umask 027; export FOO="a b"');
    await run('echo "touch /tmp/q" | at -m -q c now + 1 hour');
    const [file] = (await run('ls /var/spool/cron/atjobs | cat')).split(/\s+/);
    expect(file).toBe('c0000101c93dce');
    expect(await run(`stat -c "%a %U %G" /var/spool/cron/atjobs/${file} /var/spool/cron/atjobs`)).toBe('700 root daemon\n1770 daemon daemon');
    const script = await run('at -c 1');
    expect(script.slice(0, 53)).toBe('#!/bin/sh\n# atrun uid=0 gid=0\n# mail root 1\numask 27\n');
    expect(script).toContain('\nFOO=a\\ b; export FOO\n');
    expect(script).not.toMatch(/^(SHELL|TERM|_)=/m);
    expect(script.trimEnd().split("\n").slice(-5).join("\n")).toBe("cd /var/log || {\n\t echo 'Execution directory inaccessible' >&2\n\t exit 1\n}\ntouch /tmp/q");
  });

  it('is read from the file named by -f, or refused with its reason', async () => {
    await run('echo "echo from a file" > /tmp/f');
    expect(await run('at -f /tmp/f now + 1 hour; at -c 1 | tail -2 | head -1')).toBe(`${SH_WARNING}\njob 1 at Tue Dec 22 13:34:00 2026\necho from a file`);
    expect(await run('at -f /nope now')).toBe(`${SH_WARNING}\nCannot open input file /nope: No such file or directory`);
  });

  it('belongs to its owner', async () => {
    await run('echo id | at tomorrow');
    expect(await run('atq; at -c 1; atrm 1; at -l x; atrm x; atrm 9', zed)).toBe(
      '1: Not owner\n1: Not owner\nat: invalid job number\nat: unknown jobid: x\nCannot find jobid 9');
    expect(await run('atq')).toBe('1\tWed Dec 23 12:34:00 2026 a root');
    expect(await run('atrm 1; atq; ls /var/spool/cron/atjobs')).toBe('');
  });

  it('is listed by queue and in the format given', async () => {
    await run('echo id | at -q d tomorrow; echo id | at -q e noon');
    expect(await run('atq -q e -o "%F %H:%M"')).toBe('2\t2026-12-23 12:00 e root');
  });
});

describe('atd', () => {
  it('runs the job with what the shell had, under its owner, and mails the output', async () => {
    await run('systemctl start postfix');
    await run('cd /home/zed; umask 007; export FOO="a b"', zed);
    await run('echo \'pwd; umask; echo "$FOO"; id -un; echo err >&2; atq\' | at now', zed);
    const letter = (await run('cat /var/mail/zed')).trimEnd();
    expect(letter).toMatch(/^Received: by S \(Postfix, from userid \d+\)\n\tid .*\nSubject: Output from your job {8}1\nTo: zed\n/m);
    expect(letter.slice(letter.indexOf('\n\n') + 2)).toBe('/home/zed\n0007\na b\nzed\nerr\n1\tTue Dec 22 12:34:00 2026 = zed');
    expect(await run('atq')).toBe('');
  });

  it('opens a PAM session of the service atd', async () => {
    await run('echo true | at now');
    expect((await run('grep atd /var/log/auth.log | cat')).replace(/^.*?atd\[\d+\]: /gm, '')).toBe(
      'pam_unix(atd:session): session opened for user root(uid=0) by (uid=0)\npam_unix(atd:session): session closed for user root');
  });

  it('mails a silent job with -m, never with -M', async () => {
    await run('systemctl start postfix; echo true | at -m now; echo echo x | at -M now');
    expect((await run('grep Subject /var/mail/root | cat'))).toBe('Subject: Output from your job        1');
  });

  it('lowers the priority with the letter of the queue', async () => {
    await run('systemctl start postfix; echo "ps -o ni= -p \\$\\$" | at -q c now');
    expect((await run('tail -3 /var/mail/root')).trim()).toBe('4');
  });

  it('runs one batch job a minute', async () => {
    await run('echo "date >> /tmp/b" | batch; echo "date >> /tmp/b" | batch');
    expect(await run('cat /tmp/b | wc -l')).toBe('1');
    host.advanceTime(120_000);
    expect(await run('cat /tmp/b | wc -l; atq')).toBe('2');
  });

  it('refuses arguments of batch', async () => {
    expect(await run('batch now; echo $?')).toBe('batch accepts no parameters\n1');
  });

  it('is not running: the job waits for it', async () => {
    await run('systemctl stop atd');
    expect(await run('echo "echo x > /tmp/k" | at now')).toBe(
      `${SH_WARNING}\njob 1 at Tue Dec 22 12:34:00 2026\nCan't open /run/atd.pid to signal atd. No atd running?`);
    expect(await run('ls /tmp/k')).toContain('No such file');
    await run('systemctl start atd');
    expect(await run('cat /tmp/k')).toBe('x');
  });

  it('runs the job, and cron its line, at their minute while a command sleeps', async () => {
    await run('echo "* * * * * date +\\%T >> /tmp/c" | crontab -; echo "date +%T > /tmp/a" | at now + 2 min');
    await run('sleep 200');
    expect(await run('cat /tmp/c; echo; cat /tmp/a')).toBe('12:35:00\n12:36:00\n12:37:00\n\n12:36:00');
  });
});

describe('the options and the access files', () => {
  it('follows at.allow, then at.deny, then root only', async () => {
    const refused = 'You do not have permission to use at.';
    await run('echo zed >> /etc/at.deny');
    expect(await run('echo id | at now', zed)).toBe(refused);
    await run('echo zed > /etc/at.allow');
    expect(await run('echo true | at now', zed)).toContain('job 1 at');
    await run('rm /etc/at.allow /etc/at.deny');
    expect(await run('echo id | at now', zed)).toBe(refused);
  });

  it('prints the usage of 3.2.5 for an unknown option', async () => {
    const lines = (await run('at -x; echo $?')).split('\n');
    expect(lines[0]).toBe("at: invalid option -- 'x'");
    expect(lines[1]).toBe('Usage: at [-V] [-q x] [-f file] [-u username] [-mMlbv] timespec ...');
    expect(lines[lines.length - 1]).toBe('1');
    expect(await run('at -V')).toBe('at version 3.2.5\nPlease report bugs to the Debian bug tracking system (http://bugs.debian.org/)\nor contact the maintainers (at@packages.debian.org).');
  });
});

describe('at typed in a terminal', () => {
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 20; turn++) await new Promise((done) => setTimeout(done, 1));
  };
  const key = (name: string, ctrlKey = false) => ({ key: name, ctrlKey, altKey: false, metaKey: false, shiftKey: false });

  async function terminal() {
    const session = new LinuxTerminalSession('t', host);
    await settle();
    const press = async (name: string, ctrl = false): Promise<void> => { session.handleKey(key(name, ctrl)); await settle(); };
    const type = async (line: string): Promise<void> => {
      session.setInput(line);
      session.setInputBuf(line);
      await press('Enter');
    };
    return { session, press, type, shown: () => session.lines.map(({ text }) => text) };
  }

  it('prompts for the commands until Ctrl-D', async () => {
    const { type, press, shown } = await terminal();
    await type('at now');
    await type('echo one > /tmp/one');
    await type('echo two > /tmp/two');
    await press('d', true);
    expect(shown().slice(-5)[0]).toMatch(/^at \w{3} Dec 22 /);
    expect(shown().slice(-2)).toEqual(['at> <EOT>', expect.stringMatching(/^job 1 at Tue Dec 22 /)]);
    expect(await run('cat /tmp/one /tmp/two')).toBe('one\ntwo');
  });

  it('reads the keyboard behind sudo, once the password is given', async () => {
    await run('useradd -m -s /bin/bash carol; echo carol:pw | chpasswd; usermod -aG sudo carol');
    const { session, type, press, shown } = await terminal();
    await type('su - carol');
    await type('sudo at now');
    if (session.getPrompt() !== 'at> ') {
      session.setPasswordBuf('pw');
      await press('Enter');
    }
    expect(session.getPrompt()).toBe('at> ');
    await type('id -un > /tmp/who');
    await press('d', true);
    expect(shown().at(-1)).toMatch(/^job 1 at Tue Dec 22 /);
    expect(await run('cat /tmp/who')).toBe('root');
  });

  it('reads the keyboard behind a wrapper', async () => {
    const { session, type, press } = await terminal();
    await type('env GREETING=hello at now');
    expect(session.getPrompt()).toBe('at> ');
    await type('echo $GREETING > /tmp/greeting');
    await press('d', true);
    expect(await run('cat /tmp/greeting')).toBe('hello');
  });

  it('gives up on Ctrl-C, without a job', async () => {
    const { session, type, press, shown } = await terminal();
    await type('at now + 1 hour');
    await type('echo one');
    await press('c', true);
    expect(shown().at(-1)).toBe('at> ^C');
    expect(session.getPrompt()).not.toBe('at> ');
    expect(await run('atq')).toBe('');
  });
});
