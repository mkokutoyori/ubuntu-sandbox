/**
 * Probe - rsyslog's ommail and the Postfix it talks to.
 *
 * Authorities: rsyslog v8.2610.0 plugins/ommail/ommail.c, Postfix v3.6.4
 * src/sendmail/sendmail.c, src/pickup/pickup.c, src/cleanup/cleanup_message.c,
 * src/postqueue/showq_compat.c, src/global/mail_params.h.
 *
 * Measured before: module(load="ommail") could not be found, `sendmail` parsed
 * its arguments like mailx and never reached Postfix, `mailq` did not exist, and
 * Postfix refused (554) an 8-bit body nobody had declared. 13 of the 14 cases
 * fall on the parent tree. The one that passes on both sides is the witness:
 * a SMTP session typed by hand already reached the mailbox.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { SmtpClientSession } from '@/network/smtp/SmtpClientSession';

let clock: VirtualTimeScheduler;
let server: LinuxServer;
const run = async (command: string): Promise<string> => String(await server.executeCommand(command));

async function configure(action: string): Promise<string> {
  await run(`cat > /etc/rsyslog.d/60-mail.conf <<'F'\nmodule(load="ommail")\ntemplate(name="Body" type="string" string="%msg%\\r\\n")\ntemplate(name="Subject" type="string" string="[%hostname%] %programname%")\nif $programname == "oven" then {\n${action}\n}\nF`);
  const verdict = await run('rsyslogd -N1');
  await run('systemctl restart rsyslog');
  clock.advance(1000);
  return verdict;
}

async function alert(text: string): Promise<void> {
  await run(`logger -p user.crit -t oven "${text}"`);
  clock.advance(1000);
}

const SMTP = 'action(type="ommail" server="127.0.0.1" port="25" mailfrom="rsyslog@SRV" mailto="margot@localhost" subject.template="Subject" template="Body"';

beforeEach(async () => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  server = new LinuxServer('linux-server', 'SRV');
  server.powerOn();
  await run('useradd -m -c "Margot Petit" margot');
  await run('systemctl start postfix');
});

describe('ommail', () => {
  it('SMTP mode: the message reaches the mailbox through a real session, accents included', async () => {
    expect(await configure(`${SMTP})`)).toContain('End of config validation run. Bye.');
    await alert('température élevée');
    const mailbox = await run('cat /var/mail/margot');
    expect(mailbox).toContain('Subject: [SRV] oven');
    expect(mailbox).toContain('X-Mailer: rsyslog-ommail');
    expect(mailbox).toMatch(/^Date: \w{3}, [ \d]\d \w{3} \d{4} \d\d:\d\d:\d\d \+0000$/m);
    expect(mailbox).toContain(' température élevée');
    expect(await run('grep smtpd /var/log/mail.log')).toMatch(/disconnect from localhost\[127\.0\.0\.1\] helo=1 mail=1 rcpt=1 data=1 quit=1 commands=5/);
  });

  it('recipients are addressed in the reverse order of the configuration', async () => {
    await configure(SMTP.replace('mailto="margot@localhost"', 'mailto=["margot@localhost","root@localhost"]') + ')');
    await alert('two');
    expect(await run('cat /var/mail/root')).toContain('To: <root@localhost>, <margot@localhost>');
  });

  it('without a subject the mail says "message from rsyslog"', async () => {
    await configure(SMTP.replace(' subject.template="Subject"', '') + ')');
    await alert('plain');
    expect(await run('cat /var/mail/margot')).toContain('Subject: message from rsyslog');
  });

  it('action.execOnlyOnceEveryInterval keeps a storm to one mail', async () => {
    await configure(`${SMTP} action.execOnlyOnceEveryInterval="60")`);
    await alert('first');
    await alert('second');
    expect(await run('grep -c "^From " /var/mail/margot')).toBe('1');
    clock.advance(60_000);
    await alert('third');
    expect(await run('grep -c "^From " /var/mail/margot')).toBe('2');
  });

  it('a stopped mail server suspends the action; the queue delivers once it is back', async () => {
    await configure(`${SMTP} queue.type="LinkedList" action.resumeRetryCount="-1" action.resumeInterval="10")`);
    await run('systemctl stop postfix');
    await alert('kept');
    expect(await run('tail -n 3 /var/log/syslog')).toContain("suspended (module 'ommail')");
    await run('systemctl start postfix');
    clock.advance(30_000);
    expect(await run('cat /var/mail/margot')).toContain(' kept');
  });

  it('a wrong configuration is refused in the words of the module', async () => {
    expect(await configure('action(type="ommail")')).toContain("parameter 'mailto' required but not specified");
    expect(await configure('action(type="ommail" mailfrom="a@b" mailto="c@d" port="25")')).toContain("ommail: parameter 'server' required for mode='smtp'");
    expect(await configure('action(type="ommail" mode="pigeon" mailfrom="a@b" mailto="c@d")')).toContain("ommail: invalid mode 'pigeon'; expected 'smtp' or 'sendmail'");
    expect(await configure(`${SMTP} subject.text="x")`)).toContain('ommail: only one of subject.template, subject.text can be set');
  });

  it('sendmail mode hands the message to the binary, and refuses one it may not run', async () => {
    const action = 'action(type="ommail" mode="sendmail" mailfrom="rsyslog@SRV" mailto="margot" subject.text="by hand" template="Body")';
    await configure(action);
    await alert('handed over');
    const mailbox = await run('cat /var/mail/margot');
    expect(mailbox).toMatch(/Received: by SRV \(Postfix, from userid \d+\)/);
    expect(mailbox).toContain(' handed over');
    await run('chmod -x /usr/sbin/sendmail');
    expect(await run('rsyslogd -N1')).toContain("ommail: sendmail.binary '/usr/sbin/sendmail' is not executable: Permission denied");
  });
});

describe('the Postfix sendmail command', () => {
  it('goes through pickup, cleanup, qmgr and local, and completes the missing headers', async () => {
    await run("printf 'Subject: hi\\n\\nhello\\n' | sendmail margot");
    const mailbox = await run('cat /var/mail/margot');
    expect(mailbox).toContain('Received: by SRV (Postfix, from userid 0)');
    expect(mailbox).toMatch(/Message-Id: <\d{14}\.[0-9A-F]+@SRV>/);
    expect(mailbox).toContain('From: root <root@SRV>');
    expect(await run('cat /var/log/mail.log')).toMatch(/postfix\/pickup\[\d+\]: [0-9A-F]+: uid=0 from=<root>/);
  });

  it('-t takes the recipients from the headers, for the user who calls it', async () => {
    await run("printf 'To: root\\nBcc: margot\\nSubject: t\\n\\nx\\n' | su - margot -c 'sendmail -t'");
    const mailbox = await run('cat /var/mail/root');
    expect(mailbox).toContain('From: Margot Petit <margot@SRV>');
    expect(mailbox).not.toContain('Bcc:');
    expect(await run('cat /var/mail/margot')).toContain('Subject: t');
  });

  it('without a recipient it fails with 64', async () => {
    expect(await run('echo x | sendmail; echo $?')).toBe('sendmail: fatal: root(0): Recipient addresses must be specified on the command line or via the -t option\n64');
    expect(await run('echo x | sendmail -t; echo $?')).toBe('sendmail: fatal: root(0): No recipient addresses found in message header\n64');
  });

  it('a message dropped while Postfix is stopped waits in the maildrop, seen by mailq', async () => {
    expect(await run('mailq')).toBe('Mail queue is empty');
    await run('systemctl stop postfix');
    await run('echo later | sendmail margot');
    expect(await run('mailq 2>/dev/null')).toMatch(/^-Queue ID- {2}--Size-- ----Arrival Time---- -Sender\/Recipient-------\n[0-9A-F]+ +5 .* {2}root\n +margot\n\n-- 0 Kbytes in 1 Request\.$/);
    expect(await run('ls /var/spool/postfix/maildrop | wc -l')).toBe('1');
    await run('systemctl start postfix');
    expect(await run('cat /var/mail/margot')).toContain('later');
    expect(await run('ls /var/spool/postfix/maildrop | wc -l')).toBe('0');
  });

  it('mail and cron hand their messages to a running Postfix', async () => {
    await run('echo news | mail -s update margot');
    expect(await run('cat /var/mail/margot')).toMatch(/Received: by SRV \(Postfix, from userid 0\)[\s\S]*Subject: update\nTo: margot@SRV/);
  });

  it('mailq and newaliases are files of /usr/bin, as the postfix package installs them', async () => {
    expect(await run('which mailq newaliases')).toBe('/usr/bin/mailq\n/usr/bin/newaliases');
  });

  it('witness: a plain SMTP session reaches the mailbox', async () => {
    const client = new SmtpClientSession(server.getTcpStack(), '127.0.0.1', '127.0.0.1');
    client.connect();
    client.sendCommand({ verb: 'HELO', argument: 'SRV' });
    client.sendCommand({ verb: 'MAIL', argument: 'FROM:<root@SRV>' });
    client.sendCommand({ verb: 'RCPT', argument: 'TO:<margot@localhost>' });
    client.sendCommand({ verb: 'DATA' });
    expect(client.sendDataBody('Subject: typed\r\n\r\nok\r\n')?.code).toBe(250);
    expect(await run('cat /var/mail/margot')).toContain('Subject: typed');
  });
});
