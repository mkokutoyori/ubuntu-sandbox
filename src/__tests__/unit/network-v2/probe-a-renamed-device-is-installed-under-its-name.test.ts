/*
 * A machine drawn as `Server1` and renamed from the canvas or by setHostname before anyone touches its files is a machine installed under
 * the new name. /etc/hostname and /etc/hosts followed; `myhostname` and `mydestination` of main.cf (postfix.postinst writes them from
 * hostname --fqdn) and the comment of the host keys (`root@<name>`, ssh-keygen) stayed at the first name, so mail for root@<new name> was
 * relayed to the machine itself and deferred. hostnamectl changes the name of a machine already installed: its files keep the old one.
 *
 * On the parent commit 6 of the 8 cases fall; the two WITNESS cases (a main.cf someone edited, hostnamectl) pass either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).trimEnd();

beforeEach(() => { server = new LinuxServer('linux-server', 'Server1'); });

describe('renamed before anyone touched it', () => {
  beforeEach(() => { server.setHostname('mail01'); });

  it('main.cf names the machine', async () => {
    expect(await run('postconf -h myhostname mydestination')).toBe('mail01\n$myhostname, mail01, localhost.localdomain, , localhost');
    expect(await run('grep -rl Server1 /etc')).toBe('');
  });

  it('mail for root at the new name is delivered here', async () => {
    await run('systemctl start postfix; echo hello | mail -s renamed root@mail01');
    expect(await run('grep ^Subject /var/mail/root')).toBe('Subject: renamed');
    expect(await run('mailq')).toBe('Mail queue is empty');
  });

  it('the host keys carry the name', async () => {
    expect(await run('cut -d " " -f 3 /etc/ssh/ssh_host_*_key.pub')).toBe('root@mail01\nroot@mail01\nroot@mail01');
  });

  it('a second rename follows too', async () => {
    server.setHostname('mx.example.org');
    expect(await run('postconf -h mydestination')).toBe('$myhostname, mx.example.org, localhost.example.org, , localhost');
    expect(await run('cat /etc/hosts')).toContain('127.0.1.1\tmx.example.org\n');
  });
});

it('the running server greets under the new name', async () => {
  await run('systemctl start postfix');
  server.setHostname('mail01');
  expect(await run('printf "QUIT\\r\\n" | nc 127.0.0.1 25')).toContain('220 mail01 ESMTP');
});

it('WITNESS a main.cf someone edited keeps what they wrote', async () => {
  await run('postconf -e myhostname=smtp.example.org');
  server.setHostname('mail01');
  expect(await run('postconf -h myhostname')).toBe('smtp.example.org');
});

it('a line someone added to /etc/hosts survives the rename', async () => {
  await run('echo "10.0.0.9 db" >> /etc/hosts');
  server.setHostname('mail01');
  const hosts = await run('cat /etc/hosts');
  expect(hosts).toContain('127.0.1.1\tmail01\n');
  expect(hosts).toContain('10.0.0.9 db');
});

it('WITNESS hostnamectl leaves main.cf and the keys at the name of the installation', async () => {
  await run('hostnamectl set-hostname other');
  expect(await run('hostname')).toBe('other');
  expect(await run('postconf -h myhostname')).toBe('Server1');
  expect(await run('cut -d " " -f 3 /etc/ssh/ssh_host_ed25519_key.pub')).toBe('root@Server1');
  server.setHostname('third');
  expect(await run('postconf -h myhostname')).toBe('Server1');
});
