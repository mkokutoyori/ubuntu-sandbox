/**
 * sshd -t, the AllowUsers refusal and StrictModes as OpenSSH 8.9p1 (the Ubuntu 22.04 package) writes them.
 * AUTHORITY: openssh-portable V_8_9_P1. servconf.c:723 prints "%s: line %d: Bad configuration option: %s" (a colon after the file
 * name, unlike the "%s line %d:" of the other directives), and parse_server_config_depth (servconf.c:2694) runs once per file, an
 * included one included, so its fatal "%s: terminating, %d bad configuration options" names the file that holds the bad lines;
 * sshd.c:1673 parses each -o while reading the arguments and exits with status 1 on the first bad one, before any file is read.
 * auth.c:606 getpwnamallow returns NULL when allowed_user refuses the account, auth2.c:289 then sets authctxt->valid = 0 and
 * auth2.c:303 the log preamble "invalid user %s", and auth.c:346 auth_log writes "for invalid user %s": a user AllowUsers turns away
 * is logged as an invalid one. misc.c safe_path refuses a file or a directory whose mode has 022, not 077: an authorized_keys in 0644
 * is accepted.
 * Discriminated with git stash on src/network: 5 of the 6 cases fall. Passes either way: the WITNESS, a group-writable
 * authorized_keys refused by StrictModes, which the 077 mask refused as well.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { linuxPair } from '../../support/linuxPair';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const withKeyMode = async (mode: string): Promise<{ out: string; log: string }> => {
  const { a, b } = linuxPair();
  await a.executeCommand("ssh-keygen -q -t ed25519 -N '' -f ~/.ssh/id_ed25519");
  const publicKey = (await a.executeCommand('cat ~/.ssh/id_ed25519.pub')).trim();
  await b.executeCommand(`mkdir -p ~/.ssh && echo '${publicKey}' >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod ${mode} ~/.ssh/authorized_keys`);
  const out = await a.executeCommand('ssh -o StrictHostKeyChecking=no -o PasswordAuthentication=no user@10.0.0.2 hostname');
  return { out, log: await b.executeCommand('sudo grep sshd /var/log/auth.log') };
};

describe('sshd -t names the file that holds a bad option', () => {
  it('a bad option in an included file: colon after the file name, terminating on that file', async () => {
    const { b } = linuxPair();
    await b.executeCommand("echo 'PermitRootLogn no' | sudo tee /etc/ssh/sshd_config.d/10-local.conf");
    const out = await b.executeCommand('sudo sshd -t; echo "status $?"');
    expect(out).toContain('/etc/ssh/sshd_config.d/10-local.conf: line 1: Bad configuration option: PermitRootLogn');
    expect(out).toContain('/etc/ssh/sshd_config.d/10-local.conf: terminating, 1 bad configuration options');
    expect(out).toMatch(/^status 255$/m);
  });

  it('a bad option in the main file: colon after the file name', async () => {
    const { b } = linuxPair();
    await b.executeCommand("echo 'PasswordAuthentification no' | sudo tee -a /etc/ssh/sshd_config");
    const out = await b.executeCommand('sudo sshd -t');
    expect(out).toMatch(/^\/etc\/ssh\/sshd_config: line \d+: Bad configuration option: PasswordAuthentification$/m);
    expect(out).toContain('/etc/ssh/sshd_config: terminating, 1 bad configuration options');
  });

  it('a bad -o option stops sshd at once, exit status 1, no terminating line', async () => {
    const { b } = linuxPair();
    const out = await b.executeCommand('sudo sshd -t -o Foo=bar; echo "status $?"');
    expect(out.split('\n')).toEqual(['command-line: line 0: Bad configuration option: Foo', 'status 1']);
  });
});

describe('a user AllowUsers turns away is logged as an invalid user', () => {
  it('Failed password for invalid user, then Connection closed by invalid user', async () => {
    const { a, b } = linuxPair();
    await b.executeCommand("sudo useradd -m lea && echo 'lea:Lea2024' | sudo chpasswd");
    await b.executeCommand("echo 'AllowUsers user' | sudo tee /etc/ssh/sshd_config.d/10-local.conf && sudo systemctl reload ssh");
    const out = await a.executeCommand('sshpass -p Lea2024 ssh -o StrictHostKeyChecking=no -o NumberOfPasswordPrompts=1 lea@10.0.0.2 hostname');
    expect(out).toMatch(/Permission denied/);
    const log = await b.executeCommand('sudo grep sshd /var/log/auth.log');
    expect(log).toMatch(/User lea from 10\.0\.0\.1 not allowed because not listed in AllowUsers/);
    expect(log).toMatch(/Failed password for invalid user lea from 10\.0\.0\.1 port \d+ ssh2/);
    expect(log).toMatch(/Connection closed by invalid user lea 10\.0\.0\.1 port \d+ \[preauth\]/);
    expect(log).not.toMatch(/authenticating user lea/);
  });
});

describe('StrictModes refuses group or other WRITE access only', () => {
  it('an authorized_keys in 0644 is accepted', async () => {
    const { out } = await withKeyMode('644');
    expect(out).toMatch(/^B$/m);
  });

  it('WITNESS: a group-writable authorized_keys is refused', async () => {
    const { out, log } = await withKeyMode('664');
    expect(out).toMatch(/Permission denied/);
    expect(log).toMatch(/Authentication refused: bad ownership or modes for file \/home\/user\/\.ssh\/authorized_keys/);
  });
});
