/*
 * The replies of Postfix's smtpd. Authority: src/smtpd/smtpd.c, smtpd_check.c, smtpd_sasl_proto.c and src/global/mail_params.h of
 * postfix 3.6.4. Before, a session typed at port 25 read the words of a generic engine ("250 2.1.0 Sender ok", "354 2.0.0 Start mail
 * input", "SRV Hello pc"), EHLO announced neither PIPELINING nor SIZE and wrote its middle lines without "250-" (RFC 5321 §4.2.1),
 * a dialogue piped into nc was refused as pipelining, bare line feeds were not a line end, what followed the final dot was lost, and
 * disable_vrfy_command, smtpd_helo_required, message_size_limit and smtpd_tls_security_level decided nothing.
 *
 * On the parent commit the 20 cases fall (a dialogue piped into nc never ends there: it was measured with a 6 s limit on each command).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).trimEnd();

async function dialogue(lines: readonly string[], end = '\\r\\n'): Promise<string[]> {
  const answers = await run(`printf '${lines.map((line) => line.replace(/'/g, "'\\''")).join(end)}${end}' | nc 127.0.0.1 25`);
  return answers.replace(/\r/g, '').split('\n').slice(1);
}

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'SRV');
  await run('postconf -e myhostname=mail.example.org; systemctl start postfix');
});

it('EHLO announces what the shipped configuration enables', async () => {
  expect(await dialogue(['EHLO pc', 'QUIT'])).toEqual([
    '250-mail.example.org', '250-PIPELINING', '250-SIZE 10240000', '250-VRFY', '250-ETRN', '250-STARTTLS', '250-ENHANCEDSTATUSCODES',
    '250-8BITMIME', '250-DSN', '250-SMTPUTF8', '250 CHUNKING', '221 2.0.0 Bye',
  ]);
});

it('a whole transaction, piped at once', async () => {
  const answers = await dialogue(['HELO pc', 'MAIL FROM:<a@b.c>', 'RCPT TO:<root>', 'DATA', 'Subject: piped', '', 'hello', '.', 'QUIT']);
  expect(answers.map((answer) => answer.replace(/as [0-9A-F]+$/, 'as ID'))).toEqual([
    '250 mail.example.org', '250 2.1.0 Ok', '250 2.1.5 Ok', '354 End data with <CR><LF>.<CR><LF>', '250 2.0.0 Ok: queued as ID', '221 2.0.0 Bye',
  ]);
  expect(await run('grep ^Subject /var/mail/root')).toBe('Subject: piped');
});

it('bare line feeds, lower case and addresses without brackets are accepted', async () => {
  await dialogue(['mail from: a@b.c', 'rcpt to: root', 'data', 'Subject: lf', '', 'hi', '.', 'quit'], '\\n');
  expect(await run('grep ^Subject /var/mail/root')).toBe('Subject: lf');
});

it('BDAT carries a message in counted chunks', async () => {
  const answers = await dialogue(['EHLO x', 'MAIL FROM:<a@b.c>', 'RCPT TO:<root>', 'BDAT 15', 'Subject: bdat', 'BDAT 9 LAST', '', 'hello', 'QUIT']);
  expect(answers.slice(-3)[0]).toBe('250 2.0.0 Ok: 15 bytes');
  expect(await run('grep ^Subject /var/mail/root')).toBe('Subject: bdat');
});

it.each([
  [['DATA'], '503 5.5.1 Error: need RCPT command'],
  [['RCPT TO:<root>'], '503 5.5.1 Error: need MAIL command'],
  [['MAIL'], '501 5.5.4 Syntax: MAIL FROM:<address>'],
  [['MAIL FROM:<a@b.c>', 'MAIL FROM:<a@b.c>'], '503 5.5.1 Error: nested MAIL command'],
  [['MAIL FROM:<a@b.c>', 'DATA'], '554 5.5.1 Error: no valid recipients'],
  [['MAIL FROM:<a@b.c> FOO=1'], '555 5.5.4 Unsupported option: FOO=1'],
  [['MAIL FROM:<a@b.c> SIZE=99999999'], '552 5.3.4 Message size exceeds fixed limit'],
  [['HELO'], '501 Syntax: HELO hostname'],
  [['EXPN root'], '502 5.5.2 Error: command not recognized'],
  [['HELP'], '502 5.5.2 Error: command not recognized'],
  [['AUTH PLAIN'], '503 5.5.1 Error: authentication not enabled'],
  [['VRFY root'], '252 2.0.0 root'],
  [['VRFY ghost'], '550 5.1.1 <ghost>: Recipient address rejected: User unknown in local recipient table'],
  [['EHLO x', 'ETRN example.com'], '459 <example.com>: service unavailable'],
])('%s', async (commands, answer) => {
  expect((await dialogue([...commands, 'QUIT'])).slice(-2)[0]).toBe(answer);
});

it('twenty errors end the session, and the log says why', async () => {
  const answers = await dialogue(Array.from({ length: 25 }, () => 'foo'));
  expect(answers).toHaveLength(21);
  expect(answers[20]).toBe('421 4.7.0 mail.example.org Error: too many errors');
  expect(await run('tail -2 /var/log/mail.log')).toMatch(/too many errors after UNKNOWN from localhost\[127\.0\.0\.1\]\n.*disconnect from localhost\[127\.0\.0\.1\] unknown=0\/20 commands=0\/20$/);
});

it('main.cf decides on VRFY, HELO, the size and STARTTLS', async () => {
  await run('postconf -e disable_vrfy_command=yes smtpd_helo_required=yes message_size_limit=100 smtpd_tls_security_level=none; systemctl reload postfix');
  const answers = await dialogue(['MAIL FROM:<a@b.c>', 'EHLO x', 'VRFY root', 'STARTTLS', 'MAIL FROM:<a@b.c>', 'RCPT TO:<root>', 'DATA', 'x'.repeat(200), '.', 'QUIT']);
  expect(answers[0]).toBe('503 5.5.1 Error: send HELO/EHLO first');
  expect(answers).toContain('250-SIZE 100');
  expect(answers).not.toContain('250-VRFY');
  expect(answers).not.toContain('250-STARTTLS');
  expect(answers).toContain('502 5.5.1 VRFY command is disabled');
  expect(answers).toContain('502 5.5.1 Error: command not implemented');
  expect(answers.slice(-2)).toEqual(['552 5.3.4 Error: message file too big', '221 2.0.0 Bye']);
});
