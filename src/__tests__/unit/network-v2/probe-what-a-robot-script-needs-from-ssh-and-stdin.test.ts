/*
 * Four gaps met while writing a certificate renewal robot, measured on a PC and a server on one switch:
 * - `ssh` called through a shell function typed at the prompt answered "command not found": the line was sent to the
 *   synchronous path, because only the words of the line were looked at, not the bodies of the functions it calls;
 * - `rm -f` and the `openssl` sub-commands that never read emptied the standard input of the script around them;
 * - the refusal of the ssh client itself (status 255) was written to the standard output, so `$(ssh ...)` kept it;
 * - `nginx -t`, `-v` and `-V` answered on the standard output (nginx.c, release-1.18.0: ngx_write_stderr everywhere,
 *   and only the dump of `-T` goes to ngx_stdout).
 *
 * Measured with the sources of the commit before: 6 of the 9 cases fall. The three that pass either way: two witnesses
 * (a command that reads its input still takes it, ssh called directly) and the function that calls itself, a guard
 * for the search through the bodies.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';

let client: LinuxPC;
let server: LinuxServer;
const TO = '-i /tmp/k -o StrictHostKeyChecking=no bob@10.0.0.2';

const ask = async (line: string): Promise<string> => (await client.executeCommand(line)).trimEnd();

beforeAll(async () => {
  client = new LinuxPC('linux-pc', 'C', 0, 0);
  server = new LinuxServer('linux-server', 'S', 0, 0);
  const lan = new CiscoSwitch('switch-cisco', 'SW', 8, 0, 0);
  for (const device of [client, server, lan]) device.powerOn();
  new Cable('a').connect(client.getPort('eth0')!, lan.getPort('FastEthernet0/1')!);
  new Cable('b').connect(server.getPort('eth0')!, lan.getPort('FastEthernet0/2')!);
  await client.executeCommand('sudo ifconfig eth0 10.0.0.1');
  await server.executeCommand('sudo ifconfig eth0 10.0.0.2');
  await server.executeCommand('useradd -m -s /bin/bash bob');
  await client.executeCommand('ssh-keygen -q -t ed25519 -N "" -f /tmp/k');
  const key = (await client.executeCommand('cat /tmp/k.pub')).trim();
  await server.executeCommand(`mkdir -p /home/bob/.ssh; echo '${key}' > /home/bob/.ssh/authorized_keys; chown -R bob: /home/bob/.ssh; chmod 700 /home/bob/.ssh; chmod 600 /home/bob/.ssh/authorized_keys`);
  await ask(`far() { ssh ${TO} "$@"; }; farther() { far "$@"; }`);
  await ask('openssl req -x509 -newkey rsa:2048 -noenc -keyout /tmp/p.key -out /tmp/p.crt -subj /CN=p 2> /dev/null');
});

describe('ssh behind a function typed at the prompt', () => {
  it('witness: ssh typed directly reaches the server', async () => {
    expect(await ask(`ssh ${TO} hostname`)).toBe('S');
  });
  it('is found, through one function or two', async () => {
    expect(await ask('far id -un')).toBe('bob');
    expect(await ask('farther id -un')).toBe('bob');
    expect(await ask('name=$(farther id -un); echo "[$name]"')).toBe('[bob]');
  });
  it('receives the standard input given to the function', async () => {
    expect(await ask('echo colis | far cat')).toBe('colis');
  });
  it('and a function that calls itself does not lock the prompt', async () => {
    await ask('again() { [ "$1" = 0 ] || again 0; echo done; }');
    expect(await ask('again 0')).toBe('done');
  });
});

describe('the standard input of a script', () => {
  const left = (command: string): Promise<string> => ask(`echo reste | bash -c '${command}; cat'`);
  it('is left alone by rm -f', async () => {
    expect(await left('rm -f /tmp/absent')).toBe('reste');
  });
  it('is left alone by the openssl commands that name their files', async () => {
    expect(await left('openssl rand -hex 4 > /dev/null')).toBe('reste');
    expect(await left('openssl req -x509 -newkey rsa:2048 -noenc -keyout /tmp/p.key -out /tmp/p.crt -subj /CN=p 2> /dev/null')).toBe('reste');
    expect(await left('openssl x509 -in /tmp/p.crt -noout')).toBe('reste');
  });
  it('witness: a command that reads it still takes it', async () => {
    expect(await ask('cat /tmp/p.crt | openssl x509 -noout -subject')).toBe('subject=CN = p');
    expect(await ask('echo y | bash -c \'touch /tmp/t; rm -i /tmp/t; ls /tmp/t\' 2>&1')).toContain("cannot access '/tmp/t'");
  });
});

describe('what a program says about itself goes to the standard error', () => {
  it('the refusal of the ssh client', async () => {
    expect(await ask(`answer=$(ssh -p 2222 ${TO} hostname); echo "[$answer]"`))
      .toBe('ssh: connect to host 10.0.0.2 port 2222: Connection refused\n[]');
  });
  it('the test and the version of nginx, but not the dump of -T', async () => {
    await server.executeCommand('sudo apt-get install -y nginx');
    const said = async (line: string): Promise<string> => (await server.executeCommand(line)).trimEnd();
    expect(await said('nginx -t 2> /dev/null; nginx -v 2> /dev/null; nginx -V 2> /dev/null')).toBe('');
    expect(await said('nginx -t 2>&1 | tail -n 1')).toBe('nginx: configuration file /etc/nginx/nginx.conf test is successful');
    expect(await said('nginx -T 2> /dev/null | head -n 1')).toBe('# configuration file /etc/nginx/nginx.conf:');
  });
});
