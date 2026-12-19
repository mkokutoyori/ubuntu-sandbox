/**
 * The Windows ssh client names local files the way Win32-OpenSSH 8.6 does, and every typed
 * line answers whichever prompt asks first.
 *
 * Source: github.com/PowerShell/openssh-portable, tag v8.6.0.0 (the client the simulator
 * announces, OpenSSH_for_Windows_8.6p1). contrib/win32/win32compat/pwd.c fills pw_dir with the
 * profile's ProfileImagePath (`C:\Users\User`); misc.c tilde_expand_filename() writes
 * pw_dir + "/" + the rest, so `~/.ssh/id_ed25519` (readconf.c, add_identity_file(options, "~/",
 * _PATH_SSH_CLIENT_ID_ED25519)) becomes `C:\Users\User/.ssh/id_ed25519`; sshconnect2.c prints
 * "Enter passphrase for key '%.100s': " with that name, ssh.c prints "Warning: Identity file %s
 * not accessible" with the tilde-expanded `-i` value, and sshconnect.c prints "Add correct host
 * key in %.100s" and "Offending %s key in %s:%lu" with the expanded user_hostfiles[0]. Neither
 * 8.6 for Windows nor upstream V_8_9_P1 prints the "  remove with:" / "  ssh-keygen -f … -R"
 * pair: that is Debian's patch, kept for the Ubuntu client only.
 *
 * Measured before the change: the client printed the simulator's own paths
 * (`/Users/User/.ssh/id_ed25519`, `/Users/User/cle`, `~/absent`) and the Debian lines, and the
 * first typed line was taken as the password before any prompt, so an encrypted key's passphrase
 * prompt read nothing and the session was refused.
 *
 * Eight of the ten cases fail before the change. Two pass either way and are the witnesses: a
 * typed password alone still opens the session (the lab's password path is sound), and the
 * Ubuntu client keeps Debian's removal hint with its own `/home/user` path.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
});

const NO_PROMPT = '-o StrictHostKeyChecking=no';
const PASSPHRASE = 'Moka-dort-au-soleil';
const PASSWORD = 'Mot-de-passe-1';

async function lab(): Promise<{ win: WindowsPC; linux: LinuxPC; srv: LinuxServer }> {
  const win = new WindowsPC('windows-pc', 'WIN1', 0, 0);
  const linux = new LinuxPC('linux-pc', 'PC1');
  const srv = new LinuxServer('linux-server', 'SRV1');
  const sw = new GenericSwitch('switch-generic', 'SW1', 8, 0, 0);
  [win, srv, linux].forEach((device, index) => {
    device.powerOn();
    new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPorts()[index]);
  });
  const mask = new SubnetMask('255.255.255.0');
  win.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  srv.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
  linux.getPorts()[0].configureIP(new IPAddress('10.0.0.3'), mask);
  await srv.executeCommand('sudo systemctl start ssh');
  await srv.executeCommand('sudo useradd -m alice');
  await srv.executeCommand(`echo "alice:${PASSWORD}" | sudo chpasswd`);
  return { win, linux, srv };
}

async function authorize(srv: LinuxServer, publicKey: string): Promise<void> {
  await srv.executeCommand('sudo mkdir -p /home/alice/.ssh');
  await srv.executeCommand(`echo "${publicKey}" | sudo tee -a /home/alice/.ssh/authorized_keys`);
  await srv.executeCommand('sudo chown -R alice:alice /home/alice/.ssh');
  await srv.executeCommand('sudo chmod 600 /home/alice/.ssh/authorized_keys');
}

async function encryptedKey(win: WindowsPC, path: string): Promise<string> {
  await win.executeCommand('mkdir C:\\Users\\User\\.ssh');
  await win.executeCommand(`ssh-keygen -t ed25519 -N "${PASSPHRASE}" -f ${path}`);
  return (await win.executeCommand(`type ${path}.pub`)).trim();
}

async function changeHostKeys(srv: LinuxServer): Promise<void> {
  await srv.executeCommand('sudo rm /etc/ssh/ssh_host_*');
  await srv.executeCommand('sudo ssh-keygen -A');
  await srv.executeCommand('sudo systemctl restart ssh');
}

describe('the Windows ssh client names files like Win32-OpenSSH 8.6', () => {
  it('names the default key from the profile directory and takes the typed passphrase for it', async () => {
    const { win, srv } = await lab();
    await authorize(srv, await encryptedKey(win, 'C:\\Users\\User\\.ssh\\id_ed25519'));
    const out = await win.executeCommand(`ssh ${NO_PROMPT} alice@10.0.0.2 hostname`, PASSPHRASE);
    expect(out).toContain("Enter passphrase for key 'C:\\Users\\User/.ssh/id_ed25519': ");
    expect(out.trim().split('\n').pop()).toBe('SRV1');
  });

  it('gives a wrong passphrase, an empty line, then the password, each to the prompt that asks', async () => {
    const { win, srv } = await lab();
    await authorize(srv, await encryptedKey(win, 'C:\\Users\\User\\.ssh\\id_ed25519'));
    const out = await win.executeCommand(`ssh ${NO_PROMPT} alice@10.0.0.2 hostname`, `faux\n\n${PASSWORD}`);
    expect(out.split('\n').filter((line) => line.startsWith('Enter passphrase for key'))).toHaveLength(2);
    expect(out.trim().split('\n').pop()).toBe('SRV1');
  });

  it('keeps an absolute -i value as typed', async () => {
    const { win, srv } = await lab();
    await authorize(srv, await encryptedKey(win, 'C:\\Users\\User\\cle'));
    const out = await win.executeCommand(`ssh ${NO_PROMPT} -i C:\\Users\\User\\cle alice@10.0.0.2 hostname`, PASSPHRASE);
    expect(out).toContain("Enter passphrase for key 'C:\\Users\\User\\cle': ");
    expect(out.trim().split('\n').pop()).toBe('SRV1');
  });

  it('expands ~ in -i with the profile directory', async () => {
    const { win, srv } = await lab();
    await authorize(srv, await encryptedKey(win, 'C:\\Users\\User\\cle'));
    const out = await win.executeCommand(`ssh ${NO_PROMPT} -i ~/cle alice@10.0.0.2 hostname`, PASSPHRASE);
    expect(out).toContain("Enter passphrase for key 'C:\\Users\\User/cle': ");
  });

  it('names a missing -i file after tilde expansion', async () => {
    const { win } = await lab();
    const out = await win.executeCommand(`ssh ${NO_PROMPT} -i ~/absent alice@10.0.0.2 hostname`, PASSWORD);
    expect(out).toContain('Warning: Identity file C:\\Users\\User/absent not accessible: No such file or directory.');
  });

  it('names known_hosts from the profile directory when the host key changed', async () => {
    const { win, srv } = await lab();
    await win.executeCommand(`ssh ${NO_PROMPT} alice@10.0.0.2 hostname`, PASSWORD);
    await changeHostKeys(srv);
    const out = await win.executeCommand('ssh alice@10.0.0.2 hostname', PASSWORD);
    expect(out).toContain('Add correct host key in C:\\Users\\User/.ssh/known_hosts to get rid of this message.');
    expect(out).toContain('Offending ED25519 key in C:\\Users\\User/.ssh/known_hosts:1');
  });

  it('does not print the Debian removal hint', async () => {
    const { win, srv } = await lab();
    await win.executeCommand(`ssh ${NO_PROMPT} alice@10.0.0.2 hostname`, PASSWORD);
    await changeHostKeys(srv);
    const out = await win.executeCommand('ssh alice@10.0.0.2 hostname', PASSWORD);
    expect(out).toContain('Host key verification failed.');
    expect(out).not.toContain('remove with:');
    expect(out).not.toContain('ssh-keygen -f');
  });

  it('hands the first typed line to the remote shell when no prompt asked for it', async () => {
    const { win, srv } = await lab();
    await win.executeCommand('mkdir C:\\Users\\User\\.ssh');
    await win.executeCommand('ssh-keygen -t ed25519 -N "" -f C:\\Users\\User\\.ssh\\id_ed25519');
    await authorize(srv, (await win.executeCommand('type C:\\Users\\User\\.ssh\\id_ed25519.pub')).trim());
    const out = await win.executeCommand(`ssh ${NO_PROMPT} alice@10.0.0.2`, 'echo premiere-ligne\nexit');
    expect(out).toContain('premiere-ligne');
  });

  it('passes either way: a typed password alone opens the session', async () => {
    const { win } = await lab();
    const out = await win.executeCommand(`ssh ${NO_PROMPT} alice@10.0.0.2 hostname`, PASSWORD);
    expect(out.trim()).toBe('SRV1');
  });

  it('passes either way: the Ubuntu client keeps the Debian removal hint and its own path', async () => {
    const { linux, srv } = await lab();
    await linux.executeCommand(`ssh ${NO_PROMPT} alice@10.0.0.2 hostname`, PASSWORD);
    await changeHostKeys(srv);
    const out = await linux.executeCommand('ssh alice@10.0.0.2 hostname', PASSWORD);
    expect(out).toContain('  remove with:');
    expect(out).toContain('  ssh-keygen -f "/home/user/.ssh/known_hosts" -R "10.0.0.2"');
  });
});
