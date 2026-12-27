/**
 * Probe — what sshd writes in auth.log when a client gives up before authenticating, and when root is refused.
 *
 * Authority: openssh-portable V_8_9_P1 (the version Ubuntu 22.04 ships).
 * - sshconnect2.c `userauth()`: when no method is left the client calls fatal("%s@%s: Permission denied (%s).");
 *   clientloop.c `cleanup_exit()` then _exit()s. No SSH_MSG_DISCONNECT is sent; the server only sees the TCP close.
 * - packet.c `sshpkt_vfatal()`: SSH_ERR_CONN_CLOSED is logged "Connection closed by %s", the connection id being
 *   the log preamble set by auth2.c on the first userauth request: "%suser %s" with "authenticating " or "invalid ".
 * - auth-passwd.c `auth_password()`: a root password login fails when PermitRootLogin is not `yes`
 *   ("Failed password for root"); auth.c `auth_root_allowed()` writes "ROOT LOGIN REFUSED FROM %.200s port %d",
 *   and auth2.c only calls it once a non-password method has AUTHENTICATED root.
 * - auth2-pubkey.c `userauth_pubkey()` records a signed key (`auth2_record_key`) whether it authenticates or not, and
 *   auth.c `format_method_key()` appends ": <type> <fingerprint>" to the "Failed publickey" line that follows the refusal,
 *   a line that `auth_log()` keeps for LogLevel VERBOSE.
 *
 * Measured before the fix (git stash of src/network): the client sent SSH_MSG_DISCONNECT "disconnected by user"
 * after its own fatal error, so the server wrote "Received disconnect ...: disconnected by user [preauth]" and
 * "Disconnected from 10.0.0.1 port N [preauth]" (no user); a root attempt wrote "ROOT LOGIN REFUSED FROM 10.0.0.1"
 * on its very first request, whatever the method, without the port, and refused root's authorized key before its signature.
 *
 * 7 cases, 6 fall before the fix. Passes either way: the WITNESS (the client's own denial and exit status,
 * which were already right).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
});

interface Files {
  writeFile(path: string, content: string, uid: number, gid: number, umask: number): void;
  readFile(path: string): string | null;
}

function files(machine: LinuxServer | LinuxPC): Files {
  return (machine as unknown as { executor: { vfs: Files } }).executor.vfs;
}

async function pair(sshdConfig?: string): Promise<{ pc: LinuxPC; srv: LinuxServer }> {
  const pc = new LinuxPC('linux-pc', 'pc', 0, 0);
  const srv = new LinuxServer('linux-server', 'srv', 0, 0);
  new Cable('c').connect(pc.getPorts()[0], srv.getPorts()[0]);
  pc.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  srv.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  (srv as unknown as { executor: { userMgr: { setPassword(user: string, password: string): void } } }).executor.userMgr.setPassword('root', 'admin');
  if (sshdConfig !== undefined) {
    files(srv).writeFile('/etc/ssh/sshd_config', sshdConfig, 0, 0, 0o022);
    await srv.executeCommand('systemctl reload ssh');
  }
  return { pc, srv };
}

const authLog = (srv: LinuxServer): string => files(srv).readFile('/var/log/auth.log') ?? '';

describe('sshd preauth lines name the attempted user (OpenSSH 8.9p1)', () => {
  it('WITNESS: the client prints its own denial and exits 255', async () => {
    const { pc } = await pair();
    const out = await pc.executeCommand('ssh -o BatchMode=yes -o StrictHostKeyChecking=no admin@10.0.0.2; echo "status=$?"');
    expect(out).toContain('admin@10.0.0.2: Permission denied (publickey,password).');
    expect(out).toContain('status=255');
  });

  it('an unknown user that gives up is "Connection closed by invalid user admin ... [preauth]"', async () => {
    const { pc, srv } = await pair();
    await pc.executeCommand('ssh -o BatchMode=yes -o StrictHostKeyChecking=no admin@10.0.0.2');
    expect(authLog(srv)).toMatch(/sshd\[\d+\]: Invalid user admin from 10\.0\.0\.1 port \d+\n/);
    expect(authLog(srv)).toMatch(/sshd\[\d+\]: Connection closed by invalid user admin 10\.0\.0\.1 port \d+ \[preauth\]\n/);
  });

  it('a client that fails to authenticate sends no SSH_MSG_DISCONNECT', async () => {
    const { pc, srv } = await pair();
    await pc.executeCommand('ssh -o BatchMode=yes -o StrictHostKeyChecking=no admin@10.0.0.2');
    expect(authLog(srv)).not.toMatch(/Received disconnect|Disconnected from/);
  });

  it('an existing user that gives up is "Connection closed by authenticating user root ... [preauth]"', async () => {
    const { pc, srv } = await pair();
    await pc.executeCommand('ssh -o BatchMode=yes -o StrictHostKeyChecking=no root@10.0.0.2');
    expect(authLog(srv)).toMatch(/sshd\[\d+\]: Connection closed by authenticating user root 10\.0\.0\.1 port \d+ \[preauth\]\n/);
  });

  it('a root attempt that authenticates nothing writes no ROOT LOGIN REFUSED', async () => {
    const { pc, srv } = await pair();
    await pc.executeCommand('ssh -o BatchMode=yes -o StrictHostKeyChecking=no root@10.0.0.2');
    expect(authLog(srv)).toContain('Connection closed by authenticating user root');
    expect(authLog(srv)).not.toContain('ROOT LOGIN REFUSED');
  });

  it('PermitRootLogin no with the right root password is "Failed password for root", not ROOT LOGIN REFUSED', async () => {
    const { pc, srv } = await pair('PermitRootLogin no\nPasswordAuthentication yes\n');
    const out = await pc.executeCommand('ssh -o StrictHostKeyChecking=no root@10.0.0.2 whoami', 'admin\n');
    expect(out).toMatch(/Permission denied/);
    expect(authLog(srv)).toMatch(/sshd\[\d+\]: Failed password for root from 10\.0\.0\.1 port \d+ ssh2\n/);
    expect(authLog(srv)).not.toContain('ROOT LOGIN REFUSED');
  });

  it('PermitRootLogin no with root\'s authorized key is "ROOT LOGIN REFUSED FROM <ip> port <port>"', async () => {
    const { pc, srv } = await pair('PermitRootLogin no\nLogLevel VERBOSE\n');
    await pc.executeCommand('ssh-keygen -q -t ed25519 -N "" -f ~/.ssh/id_ed25519');
    const publicKey = (await pc.executeCommand('cat ~/.ssh/id_ed25519.pub')).trim();
    expect(publicKey).toMatch(/^ssh-ed25519 /);
    await srv.executeCommand('mkdir -p /root/.ssh');
    files(srv).writeFile('/root/.ssh/authorized_keys', publicKey, 0, 0, 0o077);
    const out = await pc.executeCommand(`ssh -o BatchMode=yes -o StrictHostKeyChecking=no root@10.0.0.2 whoami`);
    expect(out).toContain('root@10.0.0.2: Permission denied (publickey,password).');
    expect(authLog(srv)).toMatch(
      /sshd\[\d+\]: ROOT LOGIN REFUSED FROM 10\.0\.0\.1 port (\d+)\n.*sshd\[\d+\]: Failed publickey for root from 10\.0\.0\.1 port \1 ssh2: ED25519 SHA256:/s,
    );
  });
});
