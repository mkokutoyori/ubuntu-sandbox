/*
 * `... | ssh host cmd` glued the piped text to the remote command as one more word, and a forced command never saw it;
 * without a command the piped lines were echoed at a prompt that does not exist without a terminal. The words after the
 * host were quoted again, where ssh.c joins them with blanks. The Windows client ignored both `-t` and its pipe.
 * One `ssh` opened two TCP connections, and a session without a terminal was written to wtmp as a login.
 *
 * Texts: OpenSSH 8.9p1 ssh.c ("Pseudo-terminal will not be allocated because stdin is not a terminal."), session.c for
 * SSH_ORIGINAL_COMMAND, loginrec.c for utmp/wtmp (written only when a pty is allocated).
 *
 * Measured against the commit before (e986026e2, in a worktree): 9 of the 10 cases fall.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';

let client: LinuxPC;
let windows: WindowsPC;
let server: LinuxServer;
const TO = '-o StrictHostKeyChecking=no bob@10.0.0.2';
const PASSWORD = 'Moka-12-chats\n';

beforeAll(async () => {
  client = new LinuxPC('linux-pc', 'C', 0, 0);
  windows = new WindowsPC('windows-pc', 'W', 0, 0);
  server = new LinuxServer('linux-server', 'S', 0, 0);
  const lan = new CiscoSwitch('switch-cisco', 'SW', 8, 0, 0);
  for (const device of [client, windows, server, lan]) device.powerOn();
  new Cable('a').connect(client.getPort('eth0')!, lan.getPort('FastEthernet0/1')!);
  new Cable('b').connect(server.getPort('eth0')!, lan.getPort('FastEthernet0/2')!);
  new Cable('c').connect(windows.getPort('eth0')!, lan.getPort('FastEthernet0/3')!);
  await client.executeCommand('sudo ifconfig eth0 10.0.0.1');
  await server.executeCommand('sudo ifconfig eth0 10.0.0.2');
  await windows.executeCommand('netsh interface ip set address "Ethernet0" static 10.0.0.3 255.0.0.0');
  await server.executeCommand('useradd -m -s /bin/bash -G sudo bob; echo bob:Moka-12-chats | chpasswd');
});

const ask = async (line: string, typed = PASSWORD): Promise<string> => (await client.executeCommand(line, typed)).trimEnd();

describe('the pipe crosses the connection', () => {
  it('reaches the remote command', async () => {
    expect(await ask(`printf 'un\\ndeux\\n' | ssh ${TO} wc -l`)).toBe('2');
    expect(await ask(`ssh ${TO} "cat; echo fin" < /etc/hostname`)).toBe('C\nfin');
  });
  it('is the script of the login shell when no command is given, without a prompt', async () => {
    const said = await ask(`echo 'echo salut; id -un' | ssh ${TO}`);
    expect(said).toContain('Pseudo-terminal will not be allocated because stdin is not a terminal.');
    expect(said).toMatch(/salut\nbob$/);
    expect(said).not.toContain('$ echo');
  });
  it('reaches a forced command, which reads what was asked in its environment', async () => {
    await server.executeCommand('mkdir -p /home/bob/.ssh; printf \'#!/bin/sh\\necho "demande=$SSH_ORIGINAL_COMMAND"\\ncat\\n\' > /usr/local/bin/force; chmod 755 /usr/local/bin/force');
    await client.executeCommand('ssh-keygen -q -t ed25519 -N "" -f /tmp/k');
    const key = (await client.executeCommand('cat /tmp/k.pub')).trim();
    await server.executeCommand(`echo 'command="/usr/local/bin/force" ${key}' > /home/bob/.ssh/authorized_keys; chown -R bob: /home/bob/.ssh; chmod 700 /home/bob/.ssh; chmod 600 /home/bob/.ssh/authorized_keys`);
    expect(await ask(`echo colis | ssh -i /tmp/k ${TO} rm -rf /`)).toBe('demande=rm -rf /\ncolis');
    expect(await ask(`echo colis | ssh -i /tmp/k ${TO}`)).toMatch(/demande=\ncolis$/);
    await server.executeCommand('rm /home/bob/.ssh/authorized_keys');
  });
  it('-n leaves the pipe to the loop that reads it', async () => {
    expect(await ask(`printf 'a\\nb\\n' | while read x; do echo $x; ssh -n ${TO} true; done`)).toBe('a\nb');
  });
  it('joins the words with blanks, so that the quotes of the local shell are gone', async () => {
    expect(await ask(`ssh ${TO} echo 'a   b' ';' echo c`)).toBe('a b\nc');
  });
  it('witness: a command without a pipe answers as before', async () => {
    expect(await ask(`ssh ${TO} id -un`)).toBe('bob');
  });
});

describe('from Windows', () => {
  it('Get-Content | ssh writes the file on the other side, with the line ends of Windows', async () => {
    const said = await windows.executeCommand(`powershell -Command "'un','deux' | ssh ${TO} 'cat -A'"`, PASSWORD);
    expect(said).toContain('un^M$\ndeux^M$');
  });
  it('ssh -t lets su ask for its password', async () => {
    const said = await windows.executeCommand(`ssh -t ${TO} "su - bob -c id"`, `${PASSWORD}${PASSWORD}`);
    expect(said).toContain('Password: ');
    expect(said).toContain('uid=');
  });
});

describe('one connection, and only a terminal is a login', () => {
  it('opens one TCP connection per ssh', async () => {
    await client.executeCommand('sudo tcpdump -ni eth0 -w /tmp/one.pcap tcp port 22 &');
    await ask(`ssh ${TO} true`);
    await client.executeCommand('sudo pkill tcpdump');
    const syns = await client.executeCommand("sudo tcpdump -nr /tmp/one.pcap 'tcp[tcpflags] & (tcp-syn|tcp-ack) == tcp-syn' 2> /dev/null | wc -l");
    expect(syns.trim()).toBe('1');
  });
  it('last knows the session with a terminal, not the one without', async () => {
    const before = Number((await server.executeCommand('last bob | grep -c 10.0.0.1')).trim());
    await ask(`ssh ${TO} true`);
    expect(Number((await server.executeCommand('last bob | grep -c 10.0.0.1')).trim())).toBe(before);
    await ask(`ssh -tt ${TO} true`);
    expect(Number((await server.executeCommand('last bob | grep -c 10.0.0.1')).trim())).toBe(before + 1);
  });
});
