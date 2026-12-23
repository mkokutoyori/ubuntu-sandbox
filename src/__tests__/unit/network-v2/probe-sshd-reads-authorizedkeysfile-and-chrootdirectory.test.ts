/*
 * sshd_config directives of the Linux server that were accepted, shown by `sshd -T`, and ignored: AuthorizedKeysFile (the server
 * always read ~/.ssh/authorized_keys), the %h %u %U tokens, the Address criterion and the lists of groups in front of
 * ChrootDirectory, the arguments after ForceCommand internal-sftp, and Match blocks
 * (the last one won, and none could allow a method that the global section refuses).
 * Authority: OpenSSH 8.9p1, auth.c (expand_authorized_keys, auth_openkeyfile), misc.c (safe_path), servconf.c (match_cfg_line,
 * copy_set_server_options: the first value obtained is used), session.c (safely_chroot, IS_INTERNAL_SFTP).
 * Before the change 8 of the 9 cases fail. Passing either way: the key of the home directory (witness).
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';

async function lab(directives: readonly string[]) {
  const pc = new LinuxPC('linux-pc', 'PC1', 0, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 0, 0);
  pc.powerOn();
  srv.powerOn();
  const mask = new SubnetMask('255.255.255.0');
  new Cable('c').connect(pc.getPorts()[0], srv.getPorts()[0]);
  pc.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  srv.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
  await pc.executeCommand('ssh-keygen -q -t ed25519 -N "" -f /home/user/.ssh/id_ed25519');
  const key = (await pc.executeCommand('cat /home/user/.ssh/id_ed25519.pub')).trim();
  await srv.executeCommand('useradd -m -s /bin/bash alice; install -d -m 755 /etc/ssh/cles /srv/cage /srv/cage/depot; chown alice /srv/cage/depot');
  await srv.executeCommand(`sh -c 'printf "%s\\n" ${directives.map((line) => `"${line}"`).join(' ')} > /etc/ssh/sshd_config.d/10-essai.conf; echo "${key}" > /etc/ssh/cles/alice; chmod 644 /etc/ssh/cles/alice'`);
  await srv.executeCommand('systemctl restart ssh');
  return { pc, srv, key };
}

const LOGIN = 'ssh -o StrictHostKeyChecking=accept-new alice@10.0.0.2 whoami';

describe('AuthorizedKeysFile', () => {
  it('names where the keys are read, %u being the account', async () => {
    const { pc } = await lab(['AuthorizedKeysFile /etc/ssh/cles/%u']);
    expect(await pc.executeCommand(LOGIN)).toMatch(/^alice$/m);
  });

  it('replaces ~/.ssh/authorized_keys, which is no longer read', async () => {
    const { pc, srv, key } = await lab(['AuthorizedKeysFile /etc/ssh/cles/%u']);
    await srv.executeCommand(`sh -c 'rm /etc/ssh/cles/alice; install -d -m 700 -o alice -g alice /home/alice/.ssh; echo "${key}" > /home/alice/.ssh/authorized_keys; chown alice:alice /home/alice/.ssh/authorized_keys; chmod 600 /home/alice/.ssh/authorized_keys'`);
    expect(await pc.executeCommand(LOGIN)).toMatch(/Permission denied/);
  });

  it('without it, the key of the home directory opens the session', async () => {
    const { pc, srv, key } = await lab(['X11Forwarding no']);
    await srv.executeCommand(`sh -c 'install -d -m 700 -o alice -g alice /home/alice/.ssh; echo "${key}" > /home/alice/.ssh/authorized_keys; chown alice:alice /home/alice/.ssh/authorized_keys; chmod 600 /home/alice/.ssh/authorized_keys'`);
    expect(await pc.executeCommand(LOGIN)).toMatch(/^alice$/m);
  });

  it('is read with the rights of the account, and StrictModes watches the whole path', async () => {
    const { pc, srv } = await lab(['AuthorizedKeysFile /etc/ssh/cles/%u']);
    await srv.executeCommand('chmod 600 /etc/ssh/cles/alice');
    expect(await pc.executeCommand(LOGIN)).toMatch(/Permission denied/);
    await srv.executeCommand('chmod 644 /etc/ssh/cles/alice; chmod 777 /etc/ssh/cles');
    expect(await pc.executeCommand(LOGIN)).toMatch(/Permission denied/);
    expect(await srv.executeCommand('grep "Authentication refused" /var/log/auth.log')).toMatch(/bad ownership or modes for directory \/etc\/ssh\/cles$/m);
  });
});

describe('Match and ChrootDirectory', () => {
  const SFTP = `printf 'pwd\\nput /etc/hostname depot/nom\\nls depot\\n' | sftp -o StrictHostKeyChecking=accept-new alice@10.0.0.2`;

  it('the first block that matches wins, as servconf.c says', async () => {
    const { pc } = await lab([
      'AuthorizedKeysFile /etc/ssh/cles/%u',
      'Match User alice', 'ForceCommand echo premier',
      'Match Address 10.0.0.0/24', 'ForceCommand echo second',
    ]);
    expect(await pc.executeCommand(LOGIN)).toMatch(/^premier$/m);
  });

  it('a block may open again what the global section closes', async () => {
    const { pc, srv } = await lab(['PasswordAuthentication no', 'Match Address 10.0.0.0/24', 'PasswordAuthentication yes']);
    await srv.executeCommand(`sh -c 'echo "alice:secret" | chpasswd'`);
    expect(await pc.executeCommand(`sshpass -p secret ${LOGIN}`)).toMatch(/^alice$/m);
  });

  it('a chroot reserved to an address does not hold the others', async () => {
    const { pc, srv } = await lab(['AuthorizedKeysFile /etc/ssh/cles/%u', 'Match Address 10.0.0.77', 'ChrootDirectory /srv/cage']);
    await srv.executeCommand('chown alice /home/alice; install -d -o alice /home/alice/depot');
    expect(await pc.executeCommand(SFTP)).toMatch(/Remote working directory: \/home\/alice/);
  });

  it('a chroot follows a list of groups and the name of the account', async () => {
    const { pc, srv } = await lab(['AuthorizedKeysFile /etc/ssh/cles/%u', 'Subsystem sftp internal-sftp', 'Match Group autres,alice', 'ChrootDirectory /srv/%u', 'ForceCommand internal-sftp']);
    await srv.executeCommand('mv /srv/cage /srv/alice');
    expect(await pc.executeCommand(SFTP)).toMatch(/Remote working directory: \/$/m);
    expect(await srv.executeCommand('ls /srv/alice/depot')).toBe('nom');
  });

  it('a shell that the chroot does not hold cannot start', async () => {
    const { pc } = await lab(['AuthorizedKeysFile /etc/ssh/cles/%u', 'Match User alice', 'ChrootDirectory /srv/cage']);
    expect(await pc.executeCommand(`${LOGIN}; echo rc=$?`)).toMatch(/^\/bin\/bash: No such file or directory\nrc=1$/m);
  });
});
