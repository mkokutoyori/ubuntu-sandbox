/*
 * Probe: the postfix service of a Linux server. Measured before the change: port 25 accepted every recipient of every domain from every
 * client with `250`, and dropped the message: no mailbox, no queue id, no line in mail.log after the connection; `postconf` was not found
 * and /etc/postfix/main.cf did not exist; each line of one smtpd session carried a different pid.
 * Authority: postfix 3.6.4 (tag v3.6.4) `smtpd/smtpd_check.c` (reject texts, log_whatsup, order of the relay and recipient checks),
 * `smtpd/smtpd.c` (client=, queued as, Received), `cleanup/cleanup_message.c`, `global/opened.c`, `global/log_adhoc.c`,
 * `global/mail_copy.c` and `local/mailbox.c` (the mailbox layout), `postconf/postconf*.c`; the main.cf is the one the Ubuntu package
 * 3.6.4-1ubuntu1 writes (`debian/main.cf.in`, `postfix.postinst`, `postfix.config`, `templates`).
 *
 * Limits: `postconf` knows the parameters this server evaluates, not the ~900 of the real table; every stage happens at the same
 * simulated instant, so the delays are 0.
 *
 * Discriminated on e75895920 with this file copied: 7 of 9 fall. The 2 that pass either way: the witness
 * (the SMTP exchange itself) and the relay from mynetworks, since everything was accepted.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { SmtpClientSession } from '@/network/smtp/SmtpClientSession';
import { installVirtualClock } from '../../support/ntpTime';

beforeEach(() => {
  installVirtualClock();
  resetCounters();
  resetDeviceCounters();
});

async function lab(...settings: string[]) {
  const pc = new LinuxPC('linux-pc', 'PC1');
  const srv = new LinuxServer('linux-server', 'MAIL1');
  pc.configureInterface('eth0', new IPAddress('10.0.1.2'), new SubnetMask('255.255.255.0'));
  srv.configureInterface('eth0', new IPAddress('10.0.1.10'), new SubnetMask('255.255.255.0'));
  new Cable('c1').connect(pc.getPort('eth0')!, srv.getPort('eth0')!);
  const machine = srv as unknown as { executor: { runAsUser<T>(user: string, work: () => Promise<T>): Promise<T> } };
  const root = async (command: string): Promise<string> =>
    String(await machine.executor.runAsUser('root', () => srv.executeCommand(command))).trim();
  await root('useradd -m bob');
  for (const setting of settings) await root(`postconf -e "${setting}"`);
  await root('systemctl restart postfix');
  return { pc, root };
}

function send(pc: LinuxPC, recipient: string, body = 'Subject: hi\r\n\r\nFrom here\r\nBody\r\n') {
  const client = new SmtpClientSession(pc.getTcpStack(), '10.0.1.10', '10.0.1.2');
  const banner = client.connect();
  client.sendCommand({ verb: 'EHLO', argument: 'client.example.org' });
  client.sendCommand({ verb: 'MAIL', argument: 'FROM:<alice@example.org>' });
  const rcpt = client.sendCommand({ verb: 'RCPT', argument: `TO:<${recipient}>` });
  const data = client.sendCommand({ verb: 'DATA' });
  const final = data?.code === 354 ? client.sendDataBody(body) : null;
  client.sendCommand({ verb: 'QUIT' });
  return { banner, rcpt, final };
}

const EXAMPLE = 'mydestination = example.test, localhost';

describe('postfix on a Linux server', () => {
  it('witness: a message for a local user is accepted', async () => {
    const { pc } = await lab(EXAMPLE);
    expect(send(pc, 'bob@example.test').final?.code).toBe(250);
  });

  it('writes it in the mailbox of the user, in the layout of mail_copy.c', async () => {
    const { pc, root } = await lab(EXAMPLE, 'myhostname = mail.example.test');
    const { banner, final } = send(pc, 'bob@example.test');
    expect(banner?.lines[0]).toBe('mail.example.test ESMTP Postfix (Ubuntu)');
    const id = /queued as ([0-9A-F]+)$/.exec(final?.lines[0] ?? '')?.[1];
    expect(id).toMatch(/^[0-9A-F]{6,}$/);
    const lines = (await root('cat /var/mail/bob')).split('\n');
    expect(lines[0]).toMatch(/^From alice@example\.org {2}\w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4}$/);
    expect(lines.slice(1, 4)).toEqual(['Return-Path: <alice@example.org>', 'X-Original-To: bob@example.test', 'Delivered-To: bob@example.test']);
    expect(lines[4]).toBe('Received: from client.example.org (unknown [10.0.1.2])');
    expect(lines[5]).toBe(`\tby mail.example.test (Postfix) with ESMTP id ${id}`);
    expect(lines[6]).toMatch(/^\tfor <bob@example\.test>; /);
    expect(lines.slice(7)).toEqual(['Subject: hi', '', '>From here', 'Body']);
    expect(await root('stat -c "%U %G %a" /var/mail/bob')).toBe('bob mail 660');
  });

  it('logs the passage of the message under one queue id, and one pid per smtpd session', async () => {
    const { pc, root } = await lab(EXAMPLE);
    send(pc, 'bob@example.test');
    const log = await root('cat /var/log/mail.log');
    const id = /: ([0-9A-F]+): client=unknown\[10\.0\.1\.2\]$/m.exec(log)?.[1];
    expect(log).toContain(`${id}: message-id=<>`);
    expect(log).toMatch(new RegExp(`postfix/qmgr\\[\\d+\\]: ${id}: from=<alice@example\\.org>, size=\\d+, nrcpt=1 \\(queue active\\)$`, 'm'));
    expect(log).toContain(`${id}: to=<bob@example.test>, relay=local, delay=0, delays=0/0/0/0, dsn=2.0.0, status=sent (delivered to mailbox)`);
    expect(log).toContain(`${id}: removed`);
    expect(new Set([...log.matchAll(/postfix\/smtpd\[(\d+)\]/g)].map(match => match[1])).size).toBe(1);
  });

  it('refuses an unknown user of its domain, and says so in the log', async () => {
    const { pc, root } = await lab(EXAMPLE);
    const { rcpt } = send(pc, 'nobody.here@example.test');
    expect(rcpt).toMatchObject({ code: 550, enhancedCode: '5.1.1', lines: ['<nobody.here@example.test>: Recipient address rejected: User unknown in local recipient table'] });
    expect(await root('cat /var/log/mail.log')).toContain('NOQUEUE: reject: RCPT from unknown[10.0.1.2]: 550 5.1.1 <nobody.here@example.test>: Recipient address rejected: User unknown in local recipient table; from=<alice@example.org> to=<nobody.here@example.test> proto=ESMTP helo=<client.example.org>');
  });

  it('does not relay for a client outside mynetworks', async () => {
    const { pc } = await lab(EXAMPLE);
    expect(send(pc, 'carol@elsewhere.test').rcpt).toMatchObject({ code: 454, enhancedCode: '4.7.1', lines: ['<carol@elsewhere.test>: Relay access denied'] });
  });

  it('accepts to relay once the client is in mynetworks', async () => {
    const { pc } = await lab(EXAMPLE, 'mynetworks = 127.0.0.0/8 10.0.1.0/24');
    expect(send(pc, 'carol@elsewhere.test').rcpt?.code).toBe(250);
  });

  it('follows /etc/aliases to the mailbox of the person', async () => {
    const { pc, root } = await lab(EXAMPLE, 'myorigin = example.test');
    await root(`sh -c 'echo "security: bob" >> /etc/aliases'`);
    send(pc, 'security@example.test');
    expect(await root('cat /var/mail/bob')).toContain('X-Original-To: security@example.test');
    expect(await root('cat /var/log/mail.log')).toMatch(/to=<bob@\S+>, orig_to=<security@example\.test>, relay=local/);
  });

  it('the package writes the main.cf of Ubuntu, and postconf reads and edits it', async () => {
    const { root } = await lab();
    expect(await root('postconf -h mynetworks')).toBe('127.0.0.0/8 [::ffff:127.0.0.0]/104 [::1]/128');
    expect(await root('postconf mydestination')).toMatch(/^mydestination = \$myhostname, \S+, localhost\.localdomain, , localhost$/);
    await root('postconf -e "relayhost = [smtp.example.test]"');
    expect(await root('grep -c "^relayhost" /etc/postfix/main.cf')).toBe('1');
    expect(await root('postconf -n relayhost')).toBe('relayhost = [smtp.example.test]');
    expect(await root('postconf -x smtpd_banner')).toMatch(/ ESMTP Postfix \(Ubuntu\)$/);
  });

  it('postconf refuses what it cannot apply', async () => {
    const { root } = await lab();
    expect(await root('postconf -e relayhost')).toBe(`postconf: fatal: missing '=' after attribute name: "relayhost"`);
    expect(await root('postconf zorglub')).toBe('postconf: warning: zorglub: unknown parameter');
  });
});
