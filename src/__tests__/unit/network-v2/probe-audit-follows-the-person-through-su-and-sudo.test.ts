/*
 * The audit trail lost the person: no auid, no PAM record, and a command run on the awaited path (`curl`, `openssl`,
 * anything under `su -c` or in a script started by sudo) left no execve at all; under `su -c` a network command was
 * even "not found". The kernel writes one SYSCALL record per execve, with the loginuid set by pam_loginuid
 * (kernel/auditsc.c, audit 3.0.7), and pam 1.4.0 pam_audit.c one record per stage.
 *
 * Measured against the commit before (e986026e2, in a worktree): 3 of the 5 cases fall. Pass either way: the refused
 * reading seen by a watch (non-regression) and the file outside the watch (witness).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';

let client: LinuxPC;
let server: LinuxServer;
const TO = '-o StrictHostKeyChecking=no bob@10.0.0.2';

beforeAll(async () => {
  client = new LinuxPC('linux-pc', 'C', 0, 0);
  server = new LinuxServer('linux-server', 'S', 0, 0);
  client.powerOn();
  server.powerOn();
  new Cable('a').connect(client.getPort('eth0')!, server.getPort('eth0')!);
  await client.executeCommand('sudo ifconfig eth0 10.0.0.1');
  await server.executeCommand('sudo ifconfig eth0 10.0.0.2');
  await server.executeCommand('for u in bob eve; do useradd -m -s /bin/bash -G sudo $u; echo $u:Moka-12-chats | chpasswd; done; echo secret > /srv/coffre; chmod 640 /srv/coffre; chgrp sudo /srv/coffre');
  await server.executeCommand('apt-get install -y auditd nginx; systemctl start nginx');
  await server.executeCommand('auditctl -w /srv/coffre -p r -k coffre; auditctl -a always,exit -F arch=b64 -S execve -k programme');
});

const remote = (command: string, typed = ''): Promise<string> => client.executeCommand(`ssh -tt ${TO} "${command}"`, `Moka-12-chats\n${typed}`);
const audited = (query: string): Promise<string> => server.executeCommand(`ausearch ${query} -i 2>&1`);

describe('the login identity', () => {
  it('survives sudo: auid is the person, uid the power', async () => {
    await remote('sudo cat /srv/coffre', 'Moka-12-chats\n');
    expect(await audited('-k coffre')).toMatch(/comm=cat .*|auid=bob uid=root/);
    expect(await audited('-k coffre')).toMatch(/auid=bob uid=root/);
  });
  it('survives su, and every program below is recorded with its arguments', async () => {
    const said = await remote("su - eve -c 'curl -s -o /dev/null -w %{http_code} http://127.0.0.1; id -un'", 'Moka-12-chats\n');
    expect(said).toMatch(/200\s*eve/);
    const trail = await audited('-k programme -ul bob');
    expect(trail).toMatch(/proctitle=su - eve -c curl /);
    expect(trail).toMatch(/proctitle=curl -s -o \/dev\/null -w %\{http_code\} http:\/\/127\.0\.0\.1 *$/m);
    expect(trail).toMatch(/auid=bob uid=eve .* comm=curl exe=\/usr\/bin\/curl/);
    expect(trail).not.toContain('Moka-12-chats');
  });
  it('is written by a LOGIN record and by the stages of PAM', async () => {
    expect(await audited('-m LOGIN')).toMatch(/old-auid=unset auid=bob .*res=yes/);
    expect(await audited('-m USER_AUTH')).toMatch(/op=PAM:authentication grantors=pam_\S+ acct=bob exe=\/usr\/sbin\/sshd hostname=10\.0\.0\.1 .*res=success/);
    expect(await audited('-m USER_START')).toMatch(/op=PAM:session_open .*acct=bob/);
  });
});

describe('a watch', () => {
  it('sees the reading that was refused', async () => {
    await server.executeCommand('sudo -u www-data cat /srv/coffre');
    expect(await audited('-k coffre --success no')).toMatch(/exit=EACCES.* uid=www-data .*comm=cat/);
  });
  it('witness: a file outside the watch leaves nothing', async () => {
    await server.executeCommand('cat /etc/hostname');
    expect(await audited('-k coffre')).not.toContain('/etc/hostname');
  });
});
