/*
 * Probe — `AuthorizedKeysCommand` is run, as `AuthorizedKeysCommandUser`, and the keys it prints open the door.
 *
 * Measured first: `AuthorizedKeysCommand /usr/local/bin/cles %u` was accepted by `sshd -t`, printed by `sshd -T` and never
 * run, so a key kept in a central directory was refused; the command without its user was accepted too.
 *
 * Authority: OpenSSH 8.9p1, auth2-pubkey.c (user_key_command_allowed2, after the files), misc.c (subprocess, safe_path),
 * servconf.c (parse_command) and sshd.c (the command without its user is fatal).
 *
 * Discrimination (the probe run on the merge 695d72306): 5 of the 6 cases fall. The one that passes either way is the WITNESS:
 * the same key in ~/.ssh/authorized_keys.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';

const DROP_IN = '/etc/ssh/sshd_config.d/50-cles.conf';
let pc: LinuxPC;
let server: LinuxServer;
let key: string;

const on = (line: string): Promise<string> => server.executeCommand(line);
const login = (): Promise<string> =>
  pc.executeCommand('ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new alice@10.0.0.2 whoami 2>&1');
const configure = (text: string): Promise<string> => on(`printf '${text}' > ${DROP_IN}; sshd -t && systemctl restart ssh`);

beforeEach(async () => {
  pc = new LinuxPC('linux-pc', 'PC1', 0, 0);
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  pc.powerOn();
  server.powerOn();
  const mask = new SubnetMask('255.255.255.0');
  new Cable('c').connect(pc.getPorts()[0], server.getPorts()[0]);
  pc.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
  await pc.executeCommand("ssh-keygen -q -t ed25519 -N '' -f ~/.ssh/id_ed25519");
  key = (await pc.executeCommand('cat ~/.ssh/id_ed25519.pub')).trim();
  await on('useradd -m -s /bin/bash alice; mkdir -p /etc/ssh/central');
  await on(`echo '${key}' > /etc/ssh/central/alice`);
  await on("printf '#!/bin/sh\\nid -un > /tmp/qui\\necho \"$@\" > /tmp/quoi\\ncat /etc/ssh/central/$1\\n' > /usr/local/bin/cles; chmod 755 /usr/local/bin/cles");
});

describe('AuthorizedKeysCommand', () => {
  it('WITNESS: the key in authorized_keys opens the door', async () => {
    await on(`mkdir -p /home/alice/.ssh; echo '${key}' > /home/alice/.ssh/authorized_keys; chown -R alice /home/alice/.ssh; chmod 700 /home/alice/.ssh`);
    expect(await login()).toMatch(/^alice$/m);
  });

  it('the keys it prints open the door, and it runs as its own user', async () => {
    expect(await configure('AuthorizedKeysCommand /usr/local/bin/cles\\nAuthorizedKeysCommandUser nobody\\n')).toBe('');
    expect(await login()).toMatch(/^alice$/m);
    expect(await on('cat /tmp/qui /tmp/quoi')).toBe('nobody\nalice');
  });

  it('expands its tokens', async () => {
    await configure('AuthorizedKeysCommand /usr/local/bin/cles %%u %%U %%h %%t %%f %%k\\nAuthorizedKeysCommandUser nobody\\n');
    expect(await login()).toMatch(/^alice$/m);
    const fingerprint = (await pc.executeCommand('ssh-keygen -lf ~/.ssh/id_ed25519.pub')).split(' ')[1];
    const uid = await on('id -u alice');
    expect(await on('cat /tmp/quoi')).toBe(`alice ${uid} /home/alice ssh-ed25519 ${fingerprint} ${key.split(' ')[1]}`);
  });

  it('is not run when others can rewrite it', async () => {
    await configure('AuthorizedKeysCommand /usr/local/bin/cles\\nAuthorizedKeysCommandUser nobody\\n');
    await on('chmod 777 /usr/local/bin/cles');
    expect(await login()).toMatch(/Permission denied/);
    expect(await on('grep Unsafe /var/log/auth.log')).toContain('Unsafe AuthorizedKeysCommand "/usr/local/bin/cles": bad ownership or modes for file /usr/local/bin/cles');
  });

  it('a failing command opens nothing, and says so', async () => {
    await on("printf '#!/bin/sh\\ncat /etc/ssh/central/$1\\nexit 3\\n' > /usr/local/bin/cles");
    await configure('AuthorizedKeysCommand /usr/local/bin/cles\\nAuthorizedKeysCommandUser nobody\\n');
    expect(await login()).toMatch(/Permission denied/);
    expect(await on('grep failed, /var/log/auth.log')).toContain('AuthorizedKeysCommand /usr/local/bin/cles alice failed, status 3');
  });

  it('sshd refuses a relative path, and a command without its user', async () => {
    await on(`echo 'AuthorizedKeysCommand cles' > ${DROP_IN}`);
    expect(await on('sshd -t')).toBe(`${DROP_IN} line 1: AuthorizedKeysCommand must be an absolute path`);
    await on(`echo 'AuthorizedKeysCommand /usr/local/bin/cles' > ${DROP_IN}`);
    expect(await on('sshd -t')).toBe('AuthorizedKeysCommand set without AuthorizedKeysCommandUser');
  });
});
