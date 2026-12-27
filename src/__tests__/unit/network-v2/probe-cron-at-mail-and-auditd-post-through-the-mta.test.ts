/*
 * cron, at, mail and auditd post through /usr/sbin/sendmail, as their sources do: cron 3.0pl1-137ubuntu3 do_command.c
 * (`/usr/sbin/sendmail -FCronDaemon -i -B8BITMIME -oem <MAILTO>`), at 3.2.5 atd.c (`sendmail -i <user>`), audit 3.0.7
 * auditd-sendmail.c (`/usr/lib/sendmail -t -f<acct>`), mailutils 3.14 (`sendmail -oi -t`). Before, they wrote the mailbox themselves
 * whenever Postfix was stopped, so mail arrived on a machine whose mail system was down, or that had none at all; and Postfix
 * listened on 587 and 465, which the master.cf of postfix 3.6.4-1ubuntu1.4 ships commented out, over IPv4 only.
 *
 * Measured on the parent commit: 8 of 9 cases fall. "apt install postfix brings one that delivers" passes either way: it is the witness
 * that a PC can receive mail once it has an MTA. The auditd side is measured by probe-auditd-actions-et-nom.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).trimEnd();
const listening = async (): Promise<string[]> => (await run("ss -ltnH | awk '{print $4}' | grep -E ':(25|465|587)$' | sort")).split('\n');

beforeEach(() => { server = new LinuxServer('linux-server', 'SRV'); });

describe('while Postfix is stopped', () => {
  it('what cron, at and mail send waits in the maildrop and arrives when Postfix starts', async () => {
    await run("echo '* * * * * echo tick' | crontab -; echo 'echo from at' | at now; echo by hand | mail -s mine root");
    server.advanceTime(61_000);
    await run('crontab -r');
    expect(await run('ls /var/mail')).toBe('');
    expect(await run('ls /var/spool/postfix/maildrop | wc -l')).toBe('3');
    expect(await run('mailq 2>/dev/null | tail -1')).toBe('-- 0 Kbytes in 3 Requests.');
    await run('systemctl start postfix');
    expect(await run('ls /var/spool/postfix/maildrop | wc -l')).toBe('0');
    const subjects = (await run('grep ^Subject: /var/mail/root')).split('\n').sort();
    expect(subjects).toEqual([
      expect.stringMatching(/^Subject: Cron <root@.*> echo tick$/), 'Subject: Output from your job        1', 'Subject: mine',
    ]);
  });
});

describe('the letter of cron', () => {
  beforeEach(() => run('systemctl start postfix'));

  it('goes to the MAILTO of the table, from its MAILFROM, with its CONTENT_TYPE', async () => {
    await run("useradd -m zoe; printf 'MAILTO=zoe\\nMAILFROM=robot@example.net\\nCONTENT_TYPE=text/html\\n* * * * * echo tick\\n' | crontab -");
    server.advanceTime(61_000);
    const letter = await run('cat /var/mail/zoe');
    expect(letter).toContain('From: robot@example.net\nTo: zoe');
    expect(letter).toContain('Content-Type: text/html');
  });

  it('is refused to an unsafe address, and the refusal is logged', async () => {
    await run(String.raw`printf 'MAILTO="|sh"\n* * * * * echo tick\n' | crontab -`);
    server.advanceTime(61_000);
    expect(await run('grep -c "UNSAFE MAIL" /var/log/syslog')).toBe('1');
    expect(await run('ls /var/mail')).toBe('');
  });
});

describe('a machine without MTA', () => {
  it('cron discards the output and says why, atd logs the failed exec', async () => {
    const pc = new LinuxPC('linux-pc', 'PC');
    const at = async (command: string): Promise<string> => (await pc.executeCommand(command)).trimEnd();
    expect(await at('ls /usr/sbin/sendmail /usr/lib/sendmail /usr/bin/mailq 2>/dev/null')).toBe('');
    await at("echo '* * * * * echo tick' | crontab -; echo 'echo from at' | at now");
    pc.advanceTime(61_000);
    expect(await at('ls /var/mail')).toBe('');
    expect(await at("grep -o '(CRON) info.*' /var/log/syslog")).toBe('(CRON) info (No MTA installed, discarding output)');
    expect(await at("grep -o 'Exec failed.*' /var/log/syslog")).toBe('Exec failed for mail command: No such file or directory');
  });

  it('apt install postfix brings one that delivers', async () => {
    const pc = new LinuxPC('linux-pc', 'PC');
    await pc.executeCommand('sudo apt install -y postfix');
    await pc.executeCommand('echo hello | mail -s arrived user');
    expect(await pc.executeCommand('grep ^Subject /var/mail/user')).toContain('arrived');
  });
});

describe('master.cf decides what Postfix listens on', () => {
  it('port 25 alone as shipped, in both families', async () => {
    await run('systemctl start postfix');
    expect(await listening()).toEqual(['0.0.0.0:25', '[::]:25']);
    expect(await run("grep -E '^#?(submission|smtps) ' /etc/postfix/master.cf | cut -c1-12")).toBe('#submission \n#smtps     i');
  });

  it('587 and 465 once their lines are uncommented', async () => {
    await run("sed -i -E 's/^#((submission|smtps) )/\\1/; s/^#(  -o (syslog_name|smtpd_tls))/\\1/' /etc/postfix/master.cf; systemctl start postfix");
    expect(await listening()).toEqual(['0.0.0.0:25', '0.0.0.0:465', '0.0.0.0:587', '[::]:25', '[::]:465', '[::]:587']);
    await run("printf 'MAIL FROM:<a@b>\\r\\n' > /tmp/dialog");
    expect(await run('nc -q1 127.0.0.1 587 < /tmp/dialog')).toContain('530 5.7.0 Must issue a STARTTLS command first');
    expect(await run('grep -c "postfix/submission/smtpd" /var/log/mail.log')).not.toBe('0');
  });

  it('inet_interfaces = loopback-only keeps it off the network', async () => {
    await run('postconf -e inet_interfaces=loopback-only; systemctl start postfix');
    expect(await listening()).toEqual(['127.0.0.1:25', '[::1]:25']);
  });
});

it('the queue directories have the owners and modes of the package', async () => {
  expect(await run("stat -c '%A %U %G %n' /var/spool/postfix/maildrop /var/spool/postfix/public /var/spool/postfix/deferred")).toBe([
    'drwx-wx--T postfix postdrop /var/spool/postfix/maildrop', 'drwx--s--- postfix postdrop /var/spool/postfix/public',
    'drwx------ postfix root /var/spool/postfix/deferred',
  ].join('\n'));
});
