/*
 * What sshd 8.9 writes when root is refused or accepted for a forced command, which failures it writes at all, and what a SIGHUP typed by hand does.
 *
 * Measured first: keyboard-interactive for root under PermitRootLogin no left no PAM line at all; a key with command= under forced-commands-only entered without
 * `Root login accepted for forced command.`; the verdict on root was written once; `Failed publickey` was written at LogLevel INFO; an account refused by AllowUsers had its true password
 * accepted by pam_unix; `kill -HUP` killed sshd after its `Received SIGHUP; restarting.`.
 *
 * Authority: openssh-portable tag V_8_9_P1. auth-pam.c sshpam_respond() and sshpam_auth_passwd() hand PAM a fake password when the account is not valid or root may not log in by password, so the
 * right password never reaches `ROOT LOGIN REFUSED` that way; sshpam_query() writes `PAM: %s for %s%.100s from %.100s`. auth.c auth_root_allowed() runs in the monitor and in its child, whose lines
 * end in ` [preauth]` (monitor.c monitor_read_log); auth_log() raises a failure to INFO for a password, an invalid user or once half of MaxAuthTries is spent. auth2-pubkey.c stops before the monitor
 * for an invalid user. sshd.c sighup_restart() closes the listening sockets and executes sshd again, which exits 255 on a bad file.
 *
 * Discrimination (the probe run on the parent commit): 8 of the 9 cases fall. Passing either way: the WITNESS.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';

let client: LinuxPC;
let server: LinuxServer;
const onServer = (line: string): Promise<string> => server.executeCommand(line);
const configure = async (...lines: string[]): Promise<void> => {
  await onServer(`sudo sh -c "printf '${lines.join('\\n')}\\n' > /etc/ssh/sshd_config.d/probe.conf"`);
  await onServer('sudo systemctl restart ssh');
};
const sshdLines = async (): Promise<string[]> => (await onServer('sudo cat /var/log/auth.log')).split('\n')
  .filter((line) => / sshd\[\d+\]: /.test(line)).map((line) => line.replace(/^.* sshd\[\d+\]: /, '').replace(/port \d+/, 'port N'));
const login = (user: string, options = '', command = 'whoami'): Promise<string> =>
  client.executeCommand(`sshpass -p toor ssh -o StrictHostKeyChecking=no ${options} ${user}@10.0.0.1 ${command}`);
const installKey = async (options = ''): Promise<void> => {
  await client.executeCommand('ssh-keygen -q -t ed25519 -N "" -f ~/.ssh/id_ed25519');
  const key = (await client.executeCommand('cat ~/.ssh/id_ed25519.pub')).trim();
  await onServer('sudo mkdir -p -m 700 /root/.ssh');
  await onServer(`echo '${options}${key}' | sudo tee /root/.ssh/authorized_keys`);
  await onServer('sudo chmod 600 /root/.ssh/authorized_keys');
};
const CONVERSE = '-o PreferredAuthentications=keyboard-interactive -o NumberOfPasswordPrompts=1';
const FAILURE = 'pam_unix(sshd:auth): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost=10.0.0.2';

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  client = new LinuxPC('linux-pc', 'CLI', 0, 0);
  new Cable('c').connect(server.getPort('eth0')!, client.getPort('eth0')!);
  server.configureInterface('eth0', new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  client.configureInterface('eth0', new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  await onServer("echo 'root:toor' | sudo chpasswd");
  await onServer('sudo useradd -m alice');
  await onServer("echo 'alice:toor' | sudo chpasswd");
});

describe('keyboard-interactive', () => {
  it('WITNESS: root converses and enters under PermitRootLogin yes', async () => {
    await configure('PermitRootLogin yes', 'KbdInteractiveAuthentication yes');
    expect((await login('root', CONVERSE)).split('\n')).toContain('root');
  });

  it('a refused root converses with PAM, which is handed a fake password', async () => {
    await configure('PermitRootLogin no', 'KbdInteractiveAuthentication yes');
    expect(await login('root', CONVERSE)).toContain('Permission denied');
    const lines = await sshdLines();
    expect(lines).toContain(`${FAILURE}  user=root`);
    expect(lines).toContain('error: PAM: Authentication failure for root from 10.0.0.2');
    expect(lines.join('\n')).not.toContain('ROOT LOGIN REFUSED');
  });

  it('an unknown account converses too, as an illegal user', async () => {
    await configure('KbdInteractiveAuthentication yes');
    await login('zed', CONVERSE);
    const lines = await sshdLines();
    expect(lines).toContain('pam_unix(sshd:auth): check pass; user unknown');
    expect(lines).toContain('error: PAM: Authentication failure for illegal user zed from 10.0.0.2');
    expect(lines).toContain('Failed keyboard-interactive/pam for invalid user zed from 10.0.0.2 port N ssh2');
  });
});

describe('a password that PAM must not see', () => {
  it('the right password of an account AllowUsers refuses fails in pam_unix', async () => {
    await configure('AllowUsers root');
    await login('alice');
    expect(await sshdLines()).toContain(`${FAILURE}  user=alice`);
  });
});

describe('the verdict on root', () => {
  it('a key with command= is accepted for its forced command', async () => {
    await configure('PermitRootLogin forced-commands-only');
    await installKey('command="id -un" ');
    expect((await client.executeCommand('ssh -o StrictHostKeyChecking=no root@10.0.0.1')).split('\n')).toContain('root');
    const lines = await sshdLines();
    const at = lines.indexOf('Root login accepted for forced command.');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(lines[at + 1]).toMatch(/^Accepted publickey for root from 10\.0\.0\.2 port N ssh2: ED25519 SHA256:/);
    expect(lines[at + 2]).toBe('Root login accepted for forced command. [preauth]');
  });

  it('a key without command= is refused by the monitor and by its child', async () => {
    await configure('PermitRootLogin forced-commands-only');
    await installKey();
    await client.executeCommand('ssh -o BatchMode=yes -o StrictHostKeyChecking=no root@10.0.0.1 id');
    const lines = await sshdLines();
    const at = lines.indexOf('ROOT LOGIN REFUSED FROM 10.0.0.2 port N');
    expect(lines.slice(at, at + 2)).toEqual(['ROOT LOGIN REFUSED FROM 10.0.0.2 port N', 'ROOT LOGIN REFUSED FROM 10.0.0.2 port N [preauth]']);
  });

  it('Failed publickey is a VERBOSE line', async () => {
    await configure('PermitRootLogin no', 'LogLevel VERBOSE');
    await installKey();
    await client.executeCommand('ssh -o BatchMode=yes -o StrictHostKeyChecking=no root@10.0.0.1 id');
    const seen = (await sshdLines()).filter((line) => line.startsWith('Failed publickey')).length;
    await configure('PermitRootLogin no');
    await client.executeCommand('ssh -o BatchMode=yes -o StrictHostKeyChecking=no root@10.0.0.1 id');
    expect(seen).toBe(1);
    expect((await sshdLines()).filter((line) => line.startsWith('Failed publickey'))).toHaveLength(1);
  });
});

describe('kill -HUP typed by hand', () => {
  const hangUp = (): Promise<string> => onServer('sudo kill -HUP $(systemctl show -p MainPID --value ssh)');
  const mainPid = (): Promise<string> => onServer('systemctl show -p MainPID --value ssh');

  it('sshd keeps its pid, reads its file again and listens where the file says', async () => {
    const before = await mainPid();
    await onServer("sudo sh -c \"echo 'Port 2222' > /etc/ssh/sshd_config.d/port.conf\"");
    await hangUp();
    expect(await mainPid()).toBe(before);
    expect(await onServer('systemctl is-active ssh')).toMatch(/^active/);
    const listening = await onServer('ss -Hltn');
    expect(listening).toMatch(/0\.0\.0\.0:2222\s/);
    expect(listening).not.toMatch(/0\.0\.0\.0:22\s/);
    const lines = await sshdLines();
    expect(lines.slice(lines.lastIndexOf('Received SIGHUP; restarting.') + 1).slice(0, 2)).toEqual([
      'Server listening on 0.0.0.0 port N.', 'Server listening on :: port N.',
    ]);
  });

  it('a file it cannot read ends it with 255, and the unit fails', async () => {
    await onServer("sudo sh -c \"echo 'Zorglub yes' > /etc/ssh/sshd_config.d/bad.conf\"");
    await hangUp();
    expect(await onServer('systemctl show -p ActiveState -p Result -p ExecMainStatus ssh')).toBe('Result=exit-code\nExecMainStatus=255\nActiveState=failed');
    expect(await onServer('ss -Hltn')).not.toMatch(/:22\s/);
    expect(await onServer('sudo journalctl -u ssh --no-pager')).toContain('Bad configuration option: Zorglub');
  });
});
