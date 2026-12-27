/*
 * `mail` is a port of the mail program of GNU Mailutils 3.14 (mail/*.c, libproto/mailer/sendmail.c, libproto/mbox/mboxrd.c, the
 * version jammy ships). Before, `mail` without argument printed a made-up summary ("1 message") and stopped there: no `?`
 * prompt, no command, no Status header, no ~/mbox; `mail user` typed at a terminal sent an empty letter without asking anything;
 * `-a`, `-A`, `-r`, `-u`, `-f`, `-H` were ignored.
 *
 * The mailbox and the expected screens of "the reader" come from upstream's own test suite (testsuite/spool/mbox1 cut after its
 * second message, mail/testsuite/mail/read.exp, write.exp, reply.exp), so the numbers of the headline (45/1255) are upstream's.
 *
 * Measured on the parent commit: all 18 cases fall. What ties the lab to reality is upstream's transcript itself.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import { reinstallDefaultShells } from '@/shell/registerDefaults';

const MBOX1 = "From foobar@nonexistent.net  Fri Dec 28 22:18:09 2001\nReceived: (from foobar@nonexistent.net)\n\tby nonexistent.net id fBSKI8N04906\n\tfor bar@dontmailme.org; Fri, 28 Dec 2001 22:18:08 +0200\nDate: Fri, 28 Dec 2001 22:18:08 +0200\nFrom: Foo Bar <foobar@nonexistent.net>\nMessage-Id: <200112282018.fBSKI8N04906@nonexistent.net>\nTo: Bar <bar@dontmailme.org>\nSubject: Jabberwocky\n\n`Twas brillig, and the slithy toves\nDid gyre and gimble in the wabe;\nAll mimsy were the borogoves,\nAnd the mome raths outgrabe.\n\n`Beware the Jabberwock, my son!\nThe jaws that bite, the claws that catch!\nBeware the Jujub bird, and shun\nThe frumious Bandersnatch!'\n\nHe took his vorpal sword in hand:\nLong time the manxome foe he sought --\nSo rested he by the Tumtum gree,\nAnd stood awhile in thought.\n\nAnd as in uffish thought he stood,\nThe Jabberwock, with eyes of flame,\nCame whiffling through the tulgey wook,\nAnd burbled as it came!\n\nOne, two!  One, two!  And through and through\nThe vorpal blade went snicker-snack!\nHe left it dead, and with its head\nHe went galumphing back.\n\n`And has thou slain the Jabberwock?\nCome to my arms, my beamish boy!\nO frabjous day!  Calloh!  Callay!\nHe chortled in his joy.\n\n`Twas brillig, and the slithy toves\nDid gyre and gimble in the wabe;\nAll mimsy were the borogoves,\nAnd the mome raths outgrabe.\n\n\nFrom bar@dontmailme.org  Fri Dec 28 23:28:09 2001\nReceived: (from bar@dontmailme.org)\n\tby dontmailme.org id fERKR9N16790\n\tfor foobar@nonexistent.net; Fri, 28 Dec 2001 22:18:08 +0200\nDate: Fri, 28 Dec 2001 23:28:08 +0200\nFrom: Bar <bar@dontmailme.org>\nTo: Foo Bar <foobar@nonexistent.net>\nMessage-Id: <200112232808.fERKR9N16790@dontmailme.org>\nSubject: Re: Jabberwocky\n\nIt seems very pretty, but it's *rather* hard to understand!'\nSomehow it seems to fill my head with ideas -- only I don't\nexactly know what they are!  However, SOMEBODY killed SOMETHING:\nthat's clear, at any rate...\n\n";

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).trimEnd();

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'SRV');
  await run('hostnamectl set-hostname srv');
  await run('systemctl start postfix');
});

describe('the reader', () => {
  const read = async (...commands: string[]): Promise<string> => {
    await run(`cat > /root/mbox1 <<'MBOX'\n${MBOX1}MBOX`);
    return run(`printf '%s\\n' ${commands.map((command) => `'${command}'`).join(' ')} exit | mail -N -f /root/mbox1`);
  };

  it('lists the messages with the headline of upstream', async () => {
    expect(await read('headers', 'size *')).toBe([
      '>N   1 Foo Bar            Fri Dec 28 22:18  45/1255  Jabberwocky',
      ' N   2 Bar                Fri Dec 28 23:28  14/535   Re: Jabberwocky',
      '> 1  45/1255 ', '  2  14/535',
    ].join('\n'));
  });

  it('print and next show a message and mark it read', async () => {
    expect((await read('print', 'headers')).split('\n').slice(-2)).toEqual([
      '>R   1 Foo Bar            Fri Dec 28 22:18  45/1255  Jabberwocky',
      ' N   2 Bar                Fri Dec 28 23:28  14/535   Re: Jabberwocky',
    ]);
    const screen = await read('print', 'next', 'headers', 'prev');
    expect(screen).toContain("Subject: Re: Jabberwocky\n\nIt seems very pretty, but it's *rather* hard to understand!'");
    expect(screen).toContain(' R   1 Foo Bar            Fri Dec 28 22:18  45/1255  Jabberwocky\n>R   2 Bar');
  });

  it('top shows five lines', async () => {
    expect((await read('top')).split('\n')).toEqual([
      'Received: (from foobar@nonexistent.net)', '\tby nonexistent.net id fBSKI8N04906', '\tfor bar@dontmailme.org; Fri, 28 Dec 2001 22:18:08 +0200',
      'Date: Fri, 28 Dec 2001 22:18:08 +0200', 'From: Foo Bar <foobar@nonexistent.net>',
    ]);
  });

  it('chooses messages by number, sender, subject and state', async () => {
    const second = ' N   2 Bar                Fri Dec 28 23:28  14/535   Re: Jabberwocky';
    expect(await read('from Bar')).toBe(second.trimEnd());
    expect(await read('from /^Re')).toBe(second);
    expect(await read('from 7')).toBe('mail: 7: invalid message number');
    expect(await read('from :d')).toBe('mail: No messages satisfy :d');
    expect(await read('delete 2', 'from 2')).toBe('mail: 2: Inappropriate message (has been deleted)');
    expect(await read('bogus')).toBe('mail: Unknown command: bogus');
  });

  it('quit rewrites the file it was given without what was deleted, exit leaves it alone', async () => {
    await read('delete 1');
    expect(await run('grep -c ^From: /root/mbox1')).toBe('2');
    expect(await run("printf 'delete 1\\nquit\\n' | mail -N -f /root/mbox1")).toBe('Held 1 message in /root/mbox1');
    expect(await run('mail -H -f /root/mbox1')).toBe('>U   1 Bar                Fri Dec 28 23:28  15/545   Re: Jabberwocky');
  });

  it('decode and struct open the parts of a MIME message', async () => {
    await run('echo payload > /tmp/f.txt; echo see | mail -s att -A /tmp/f.txt root');
    const screen = await run("printf 'struct\\ndecode\\nexit\\n' | mail -N");
    expect(screen).toMatch(/^1\.1 {14}text\/plain; charset=UTF-8 +\d+\n1\.2 {14}text\/plain; charset=UTF-8; name="f\.txt" +\d+\n/);
    expect(screen).toContain(`+${'-'.repeat(78)}+\n| Message=1.2\n| Type=text/plain; charset=UTF-8; name="f.txt"\n| Encoding=base64\n+`);
    expect(screen).toMatch(/\npayload$/);
  });

  it('reply addresses the letter as upstream does', async () => {
    expect((await read('reply 1', 'yes')).split('\n').slice(0, 2)).toEqual([
      'To: "Foo Bar" <foobar@nonexistent.net>,"Bar" <bar@dontmailme.org>', 'Subject: Re: Jabberwocky',
    ]);
  });
});

describe('the mailbox of a user', () => {
  it('a message read leaves for ~/mbox, one not opened stays and is no longer new', async () => {
    await run('echo one | mail -s first root; echo two | mail -s second root');
    const screen = await run("printf 'print\\nquit\\n' | mail");
    expect(screen).toMatch(/^"\/var\/mail\/root": 2 messages 2 new\n>N {3}1 root .* first\n N {3}2 root .* second\n/);
    expect(screen.split('\n').slice(-2)).toEqual(['Saved 1 message in /root/mbox', 'Held 1 message in /var/mail/root']);
    expect(await run('grep ^Status: /var/mail/root /root/mbox')).toBe('/var/mail/root:Status: O\n/root/mbox:Status: R');
    expect(await run('mail -H')).toMatch(/^>U {3}1 root .* second$/);
  });

  it('without mail it says so and fails; -e answers with the status alone', async () => {
    expect(await run('mail; echo $?')).toBe('No mail for root\n1');
    expect(await run('mail -e; echo $?')).toBe('1');
  });

  it("another user's mailbox opens with -u, not without the right to read it", async () => {
    await run('useradd -m zoe; useradd -m max; echo x | mail -s hers zoe');
    expect(await run('mail -H -u zoe')).toContain('hers');
    expect(await run("su max -c 'mail -H -u zoe'")).toBe('Cannot open mailbox /var/mail/zoe: Permission denied\nNo mail for zoe');
  });
});

describe('sending', () => {
  it('writes the header fields of mail.c, in its order', async () => {
    await run("echo hello | mail -s news -a 'X-Origin: probe' root");
    expect((await run("sed -n '/^Subject/,/^$/p' /var/mail/root")).split('\n').map((line) => line.split(':')[0]))
      .toEqual(['Subject', 'X-Origin', 'To', 'User-Agent', 'Date', 'Message-Id', 'From']);
    expect(await run('grep ^User-Agent /var/mail/root')).toBe('User-Agent: mail (GNU Mailutils 3.14)');
  });

  it('attaches a file in base64 next to the text', async () => {
    await run('echo payload > /tmp/f.txt; echo see | mail -s att -A /tmp/f.txt root');
    const letter = await run('cat /var/mail/root');
    expect(letter).toMatch(/^Content-Type: multipart\/mixed; boundary="\d+-\d+=:\d+"$/m);
    expect(letter).toContain('Content-Disposition: attachment; filename="f.txt"\nContent-Transfer-Encoding: base64');
    expect(letter).toContain('cGF5bG9hZAo=');
    expect(await run('echo x | mail -A /nowhere root')).toBe('mail: /nowhere: file does not exist');
  });

  it('-r gives the envelope sender, -t reads the recipients from the letter', async () => {
    await run('useradd -m zoe; echo x | mail -r zoe@srv root');
    expect(await run('grep ^Return-Path /var/mail/root')).toBe('Return-Path: <zoe@srv>');
    await run("printf 'To: zoe\\nSubject: read from it\\n\\nbody\\n' | mail -t");
    expect(await run('grep ^Subject /var/mail/zoe')).toBe('Subject: read from it');
  });

  it('an empty letter leaves with the notice, one without recipient does not', async () => {
    expect(await run('mail -s empty root < /dev/null; echo $?')).toBe("mail: Null message body; hope that's ok\n0");
    expect(await run('mail -s nobody < /dev/null; echo $?')).toBe('mail: No recipients specified\n1');
  });

  it('a machine without MTA keeps the letter in dead.letter', async () => {
    const pc = new LinuxPC('linux-pc', 'PC');
    expect((await pc.executeCommand('echo lost | mail -s hi root; echo $?')).trimEnd()).toBe(
      'mail: Cannot open mailer: No such file or directory\nmail: cannot send message: No such file or directory\n1');
    expect(await pc.executeCommand('cat ~/dead.letter')).toContain('Subject: hi');
  });
});

describe('at a terminal', () => {
  const key = (name: string, ctrlKey = false): KeyEvent => ({ key: name, ctrlKey, altKey: false, metaKey: false, shiftKey: false });
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 12; turn++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
  };

  async function terminal(): Promise<{ type(line: string): Promise<void>; press(name: string): Promise<void>; screen(): string }> {
    reinstallDefaultShells();
    const session = new LinuxTerminalSession('t', server);
    return {
      type: async (line) => { session.setInput(line); session.setInputBuf(line); session.handleKey(key('Enter')); await settle(); },
      press: async (name) => { session.handleKey(key(name, true)); await settle(); },
      screen: () => session.lines.map((line) => line.text).join('\n'),
    };
  }

  it('asks for the copy and the subject, takes the text until ^D, then reads it at the ? prompt', async () => {
    const { type, press, screen } = await terminal();
    await type('mail root');
    await type('');
    await type('typed subject');
    await type('first line');
    await type('~s better subject');
    await press('d');
    expect(await run('grep ^Subject: /var/mail/root')).toBe('Subject: better subject');
    await type('mail');
    await type('1');
    await type('q');
    expect(screen()).toContain('"/var/mail/root": 1 message 1 new');
    expect(screen()).toContain('first line');
    expect(screen()).toContain('Saved 1 message in /root/mbox\nHeld 0 messages in /var/mail/root');
    expect(await run('echo back')).toBe('back');
  });

  it('announces what arrives while the mailbox is open', async () => {
    await run('echo one | mail -s first root');
    const { type, screen } = await terminal();
    await type('mail');
    await run('echo two | mail -s second root');
    await type('h');
    await type('h');
    expect(screen()).toContain('New mail has arrived.');
    expect(screen()).toMatch(/ N {3}2 root .* second/);
    await type('q');
    expect(await run('mail -H | wc -l')).toBe('2');
  });

  it('two ^C kill the letter and leave it in dead.letter', async () => {
    const { type, press, screen } = await terminal();
    await type('mail -s dropped root');
    await type('');
    await type('unfinished');
    await press('c');
    expect(screen()).toContain('(Interrupt -- one more to kill letter)');
    await press('c');
    expect(await run('ls /var/mail/root')).toContain('No such file');
    expect(await run('cat ~/dead.letter')).toContain('unfinished');
  });
});
