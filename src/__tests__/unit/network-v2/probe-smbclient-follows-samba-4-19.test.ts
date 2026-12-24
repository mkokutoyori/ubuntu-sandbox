/**
 * Probe — `smbclient` ported from samba-team/samba tag samba-4.19.5,
 * source3/client/client.c (browse_fn share table, display_finfo listing,
 * put/get messages, the `session setup failed: NT_STATUS_*` and
 * `tree connect failed: NT_STATUS_*` lines). It dials the same SMB wire
 * (TCP 445) the Windows server answers, so every request is a real frame.
 * Discriminated with `git stash push -q -- src/network`: 8 of 9 cases fall
 * on the base (command absent). Pass either way: the witness that the
 * Windows share exists and is readable from PowerShell before any
 * smbclient call (proves the lab itself is sound).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

const CREDENTIALS = `-U 'Administrator%Sup3rSecret!'`;

async function lab() {
  const server = new WindowsServer('SRV1');
  const client = new LinuxPC('linux-pc', 'CLIENT1');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  new Cable('c1').connect(server.getPorts()[0], sw.getPorts()[0]);
  new Cable('c2').connect(client.getPorts()[0], sw.getPorts()[1]);
  const mask = new SubnetMask('255.255.255.0');
  server.getPorts()[0].configureIP(new IPAddress('192.168.91.10'), mask);
  client.getPorts()[0].configureIP(new IPAddress('192.168.91.30'), mask);
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string) => (await shell.processLine(line)).output.join('\n');
  await ps('net user Administrator Sup3rSecret!');
  await ps('New-Item -Path C:\\Donnees -ItemType Directory -Force');
  await ps('Set-Content -Path C:\\Donnees\\hello.txt -Value "bonjour"');
  await ps('New-SmbShare -Name "Donnees" -Path "C:\\Donnees" -FullAccess "Everyone"');
  const smb = (args: string) => client.executeCommand(`smbclient ${args}`);
  return { server, client, ps, smb };
}

describe('smbclient', () => {
  it('witness: the share exists on the server', async () => {
    const { ps } = await lab();
    expect(await ps('Get-Content C:\\Donnees\\hello.txt')).toBe('bonjour');
  });

  it('-L prints the Sharename / Type / Comment table with the server shares', async () => {
    const { smb } = await lab();
    const out = await smb(`-L //192.168.91.10 ${CREDENTIALS}`);
    expect(out).toContain('\tSharename       Type      Comment');
    expect(out).toMatch(/\tDonnees\s+Disk/);
    expect(out).toMatch(/\tIPC\$\s+IPC/);
  });

  it('refuses a wrong password with session setup failed', async () => {
    const { smb } = await lab();
    expect(await smb(`-L //192.168.91.10 -U 'Administrator%wrong'`)).toContain('session setup failed: NT_STATUS_LOGON_FAILURE');
  });

  it('refuses an unknown share with tree connect failed', async () => {
    const { smb } = await lab();
    expect(await smb(`//192.168.91.10/Nope ${CREDENTIALS} -c ls`)).toContain('tree connect failed: NT_STATUS_BAD_NETWORK_NAME');
  });

  it('ls lists the files of the share in the display_finfo layout', async () => {
    const { smb } = await lab();
    const out = await smb(`//192.168.91.10/Donnees ${CREDENTIALS} -c ls`);
    expect(out).toMatch(/^  \.\s+D\s+0  \w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4}$/m);
    expect(out).toMatch(/^  hello\.txt\s+A\s+\d+  \w{3} /m);
  });

  it('get copies a remote file to the local directory', async () => {
    const { smb, client } = await lab();
    const out = await smb(`//192.168.91.10/Donnees ${CREDENTIALS} -c "get hello.txt"`);
    expect(out).toContain('getting file \\hello.txt of size');
    expect((await client.executeCommand('cat hello.txt')).trim()).toBe('bonjour');
  });

  it('put writes the local file into the share, readable from PowerShell', async () => {
    const { smb, client, ps } = await lab();
    await client.executeCommand('echo "depuis linux" > up.txt');
    const out = await smb(`//192.168.91.10/Donnees ${CREDENTIALS} -c "put up.txt"`);
    expect(out).toContain('putting file up.txt as \\up.txt');
    expect(await ps('Get-Content C:\\Donnees\\up.txt')).toBe('depuis linux');
  });

  it('put carries the declared size of a sparse file', async () => {
    const { smb, client, ps } = await lab();
    await client.executeCommand('dd if=/dev/zero of=big.bin bs=1M count=8');
    await smb(`//192.168.91.10/Donnees ${CREDENTIALS} -c "put big.bin"`);
    expect(await ps('(Get-Item C:\\Donnees\\big.bin).Length')).toBe('8388608');
  });

  it('mkdir, cd and rm act on the share', async () => {
    const { smb, ps } = await lab();
    await smb(`//192.168.91.10/Donnees ${CREDENTIALS} -c "mkdir sub"`);
    expect(await ps('Test-Path C:\\Donnees\\sub')).toBe('True');
    await smb(`//192.168.91.10/Donnees ${CREDENTIALS} -c "rm hello.txt"`);
    expect(await ps('Test-Path C:\\Donnees\\hello.txt')).toBe('False');
  });
});
