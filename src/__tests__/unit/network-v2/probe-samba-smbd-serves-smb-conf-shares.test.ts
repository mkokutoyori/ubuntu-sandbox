/**
 * Probe — `smbd` (unit `smbd.service`) serves the shares of /etc/samba/smb.conf over TCP 445 on the same SMB wire
 * the Windows server answers (SmbClient/smbclient dial it unchanged). Evaluated keys: path, comment, read only /
 * writable / writeable / write ok, guest ok / public, browseable, available, valid users (names and @groups),
 * map to guest = bad user. Authentication is the machine's PAM-style account check, not a private password table.
 * Samba source tag samba-4.19.5 (docs/manpages/smb.conf.5.xml) names the keys; the simulator's own wire is JSON, so
 * only the semantics are ported. Not modelled: smbpasswd/tdbsam (a Samba user is a Linux account), nmbd, ACLs, create mask.
 * Discriminated with `git stash push -q -- src/network`: 7 of the 8 cases fall before the change (the unit did not
 * exist, nothing listened on 445). The case that passes either way is the witness that the lab itself is sound:
 * the files exist on the server before any SMB call.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

const CONF = `[global]
   workgroup = LAB
   map to guest = bad user

[docs]
   path = /srv/docs
   comment = Documents
   read only = yes
   guest ok = yes

[work]
   path = /srv/work
   writable = yes
   valid users = alice @staff

[hidden]
   path = /srv/docs
   browseable = no
`;

async function lab() {
  const server = new LinuxServer('linux-server', 'SMBSRV');
  const client = new LinuxPC('linux-pc', 'CLIENT');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  new Cable('c1').connect(server.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(client.getPorts()[0], sw.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  server.getPorts()[0].configureIP(new IPAddress('192.168.92.10'), mask);
  client.getPorts()[0].configureIP(new IPAddress('192.168.92.30'), mask);
  const sh = (cmd: string) => server.executeCommand(cmd);
  await sh('mkdir -p /srv/docs /srv/work');
  await sh('echo bonjour > /srv/docs/hello.txt');
  await sh('chmod 755 /srv/docs; chmod 644 /srv/docs/hello.txt');
  await sh('useradd -m alice; echo "alice:alicepw" | chpasswd');
  await sh('useradd -m bob; echo "bob:bobpw" | chpasswd');
  await sh('chown alice /srv/work');
  server.writeFileFromEditor('/etc/samba/smb.conf', CONF);
  await sh('systemctl start smbd');
  const smb = (args: string) => client.executeCommand(`smbclient ${args}`);
  return { server, client, sh, smb };
}

describe('smbd', () => {
  it('witness: the files exist on the server before any SMB call', async () => {
    const { sh } = await lab();
    expect((await sh('cat /srv/docs/hello.txt')).trim()).toBe('bonjour');
  });

  it('listens on 445 once started and not before', async () => {
    const server = new LinuxServer('linux-server', 'X');
    expect(await server.executeCommand('ss -ltn')).not.toMatch(/:445\b/);
    await server.executeCommand('systemctl start smbd');
    expect(await server.executeCommand('ss -ltn')).toMatch(/:445\b/);
    await server.executeCommand('systemctl stop smbd');
    expect(await server.executeCommand('ss -ltn')).not.toMatch(/:445\b/);
  });

  it('-L lists the browseable shares with their comment and hides browseable = no', async () => {
    const { smb } = await lab();
    const out = await smb(`-L //192.168.92.10 -U 'alice%alicepw'`);
    expect(out).toMatch(/\tdocs\s+Disk\s+Documents/);
    expect(out).toMatch(/\twork\s+Disk/);
    expect(out).not.toMatch(/\thidden\s/);
  });

  it('serves a file of a read only guest share to an unknown user (map to guest = bad user)', async () => {
    const { smb, client } = await lab();
    const out = await smb(`//192.168.92.10/docs -U 'stranger%x' -c "get hello.txt"`);
    expect(out).toContain('getting file \\hello.txt of size');
    expect((await client.executeCommand('cat hello.txt')).trim()).toBe('bonjour');
  });

  it('refuses a wrong password of a known account', async () => {
    const { smb } = await lab();
    expect(await smb(`//192.168.92.10/docs -U 'alice%wrong' -c ls`)).toContain('session setup failed: NT_STATUS_LOGON_FAILURE');
  });

  it('refuses writes on a read only share', async () => {
    const { smb, client } = await lab();
    await client.executeCommand('echo x > up.txt');
    const out = await smb(`//192.168.92.10/docs -U 'alice%alicepw' -c "put up.txt"`);
    expect(out).toMatch(/NT_STATUS_ACCESS_DENIED|ACCESS_DENIED/);
  });

  it('honours valid users: alice enters and writes, bob is refused at tree connect', async () => {
    const { smb, client, sh } = await lab();
    await client.executeCommand('echo from-alice > up.txt');
    const alice = await smb(`//192.168.92.10/work -U 'alice%alicepw' -c "put up.txt"`);
    expect(alice).toContain('putting file');
    expect((await sh('cat /srv/work/up.txt')).trim()).toBe('from-alice');
    expect(await smb(`//192.168.92.10/work -U 'bob%bobpw' -c ls`)).toContain('tree connect failed: NT_STATUS_ACCESS_DENIED');
  });

  it('refuses an unknown share name', async () => {
    const { smb } = await lab();
    expect(await smb(`//192.168.92.10/nope -U 'alice%alicepw' -c ls`)).toContain('tree connect failed: NT_STATUS_BAD_NETWORK_NAME');
  });
});
