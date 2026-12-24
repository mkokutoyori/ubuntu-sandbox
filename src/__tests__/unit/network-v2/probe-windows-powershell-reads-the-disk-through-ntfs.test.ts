/**
 * Probe: on one Windows machine, cmd and PowerShell are two interfaces over one disk, and NTFS decides for both. cmd read and wrote
 * through the guarded file system (`WindowsFsAccess.guardedFileSystem`); the PowerShell FileSystem provider read the disk raw, so a
 * standard user refused by `type C:\Secret\salaires.csv` read the same file with `Get-Content`, listed the folder, wrote in
 * C:\Windows and copied the protected file out.
 *
 * Source of the texts and error ids: PowerShell 7.6.0, src/System.Management.Automation/namespaces/FileSystemProvider.cs
 * (GetContentReaderUnauthorizedAccessError, GetContentWriterUnauthorizedAccessError, DirUnauthorizedAccessError,
 * CreateDirectoryUnauthorizedAccessError, CopyFileInfoItemUnauthorizedAccessError, all PermissionDenied) and the .NET
 * UnauthorizedAccessException text "Access to the path '…' is denied.".
 *
 * Discriminated with `git stash push -- src/network src/powershell`: 5 of 8 cases fail before the change. Passing either way: cmd
 * refusing the file (witness that the ACL denies), the standard user writing in a folder the ACL grants them, and the Administrator reading the
 * file (witnesses that the guard refuses only what the ACL refuses).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

async function lab(account: string) {
  const server = new WindowsServer('SRV');
  server.powerOn();
  await server.executeCommand('net user julien Velo-du-dimanche-42 /add');
  await server.executeCommand('mkdir C:\\Secret');
  await server.executeCommand('echo 1;Dupont;4200> C:\\Secret\\salaires.csv');
  await server.executeCommand('icacls C:\\Secret /inheritance:r /grant "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F"');
  await server.executeCommand('mkdir C:\\Travail');
  await server.executeCommand('icacls C:\\Travail /grant "julien:(OI)(CI)M"');
  server.setCurrentUser(account);
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
  return { server, ps };
}

describe('a standard user meets NTFS in PowerShell as in cmd', () => {
  it('passes either way: cmd refuses the protected file (witness)', async () => {
    const { server } = await lab('julien');
    expect((await server.executeCommand('type C:\\Secret\\salaires.csv')).trim()).toBe('Access is denied.');
  });

  it('Get-Content refuses the same file', async () => {
    const { ps } = await lab('julien');
    expect(await ps('Get-Content C:\\Secret\\salaires.csv')).toBe("Get-Content: Access to the path 'C:\\Secret\\salaires.csv' is denied.");
  });

  it('Get-ChildItem refuses to list the folder', async () => {
    const { ps } = await lab('julien');
    expect(await ps('Get-ChildItem C:\\Secret')).toBe("Get-ChildItem: Access to the path 'C:\\Secret' is denied.");
  });

  it('Set-Content refuses a file in C:\\Windows', async () => {
    const { ps } = await lab('julien');
    expect(await ps('Set-Content C:\\Windows\\essai.txt x')).toBe("Set-Content: Access to the path 'C:\\Windows\\essai.txt' is denied.");
  });

  it('Copy-Item names the source it may not read', async () => {
    const { ps } = await lab('julien');
    expect(await ps('Copy-Item C:\\Secret\\salaires.csv C:\\Travail\\vol.csv')).toBe("Copy-Item: Access to the path 'C:\\Secret\\salaires.csv' is denied.");
    expect(await ps('Test-Path C:\\Travail\\vol.csv')).toBe('False');
  });

  it('New-Item refuses a folder under C:\\Windows', async () => {
    const { ps } = await lab('julien');
    expect(await ps('New-Item -ItemType Directory C:\\Windows\\Outils')).toBe("New-Item: Access to the path 'C:\\Windows\\Outils' is denied.");
  });

  it('passes either way: the standard user writes in a folder the ACL grants them', async () => {
    const { ps } = await lab('julien');
    await ps('Set-Content C:\\Travail\\note.txt bonjour');
    expect(await ps('Get-Content C:\\Travail\\note.txt')).toBe('bonjour');
  });

  it('passes either way: the Administrator reads the protected file', async () => {
    const { ps } = await lab('Administrator');
    expect(await ps('Get-Content C:\\Secret\\salaires.csv')).toBe('1;Dupont;4200');
  });
});
