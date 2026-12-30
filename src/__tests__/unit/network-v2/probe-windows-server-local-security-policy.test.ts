/**
 * Probe: the local security policy of a Windows Server, as the "Administrer et sécuriser un serveur Windows" book drives it.
 *
 * Measured on the simulator before the fix, on a Windows Server 2022: `secedit` was not a command; password complexity did not exist
 * (`PasswordComplexity` defaults to 1 on a server, and its rule — three character categories, no account name, no display-name token —
 * was never evaluated); `whoami /priv` in PowerShell went to a duplicate cmdlet that ignored the switch; `net user` refusing a password
 * printed no NET HELPMSG line and `Set-LocalUser` printed a home-made text instead of the LocalAccounts resource; `net user` said
 * `Account active Yes` for a locked-out account; an
 * SMB logon on a locked-out LOCAL account was answered `NT_STATUS_LOGON_FAILURE`; smbclient sent no workstation name, so 4625 named
 * the address and 4740 named the server itself as caller; the 4740 subject kept the computer name of before a `Rename-Computer`.
 *
 * Sources: `official_docs/` windows-commands `secedit-export`/`secedit-configure` (syntax, success line), the NERR 2245 text of
 * `NerrMessages`, the `UpdatePasswordError` resource of Microsoft.PowerShell.LocalAccounts, samba-4.19.5 source3/client/client.c
 * (`session setup failed: %s`, netbios name = upper-cased short hostname), and the 4740 field table (Caller Computer Name is the
 * `TargetDomainName` field, the computer the attempt came from).
 *
 * Discriminated with `git stash push -- src/network src/powershell`: 9 of 13 cases fail before the fix. Passing either way: the
 * group case (`net user /add` always joined `Users`; `New-LocalUser` joins no group, NewLocalUserCommand.cs of PowerShell), the
 * witness that a correct password authenticates over SMB (the lab is sound), the `net accounts` witness that the lockout policy itself
 * was already enforced, and the non-regression that `net user /active:yes` unlocks the account at once.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

function serverShell() {
  const server = new WindowsServer('SRV1');
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server).subShell;
  const ps = async (line: string) => (await shell.processLine(line)).output.join('\n');
  return { server, ps };
}

async function smbLab() {
  const { server, ps } = serverShell();
  const attacker = new LinuxPC('linux-pc', 'PIRATE');
  new Cable('c1').connect(server.getPorts()[0], attacker.getPorts()[0]);
  const mask = new SubnetMask('255.255.255.0');
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.10'), mask);
  attacker.getPorts()[0].configureIP(new IPAddress('10.0.0.66'), mask);
  await ps('New-LocalUser -Name marie -Password (ConvertTo-SecureString "Trois-cafes-sans-sucre!" -AsPlainText -Force)');
  await ps('net accounts /lockoutthreshold:3 /lockoutduration:15');
  const smb = (password: string) => attacker.executeCommand(`smbclient -L //10.0.0.10 -U 'marie%${password}'`);
  return { server, ps, smb };
}

describe('Windows Server local security policy', () => {
  it('secedit /export writes the [System Access] section, with complexity on by default on a server', async () => {
    const { ps } = serverShell();
    expect(await ps('secedit /export /cfg C:\\Windows\\Temp\\p.inf /areas SECURITYPOLICY')).toContain('The task has completed successfully.');
    const inf = await ps('Get-Content C:\\Windows\\Temp\\p.inf');
    expect(inf).toMatch(/^\[System Access\]$/m);
    expect(inf).toMatch(/^PasswordComplexity = 1$/m);
    expect(inf).toMatch(/^signature="\$CHICAGO\$"$/m);
  });

  it('secedit /configure applies a template: complexity off, then the guest renamed', async () => {
    const { ps } = serverShell();
    await ps(`Set-Content -Path C:\\t.inf -Value '[System Access]','PasswordComplexity = 0','NewGuestName = "Invite"','[Version]','signature="$CHICAGO$"','Revision=1'`);
    expect(await ps('secedit /configure /db C:\\t.sdb /cfg C:\\t.inf /areas SECURITYPOLICY')).toContain('The task has completed successfully.');
    expect(await ps('net user Invite')).toMatch(/^User name\s+Invite$/m);
    expect(await ps('net user simple azerty /add')).toContain('The command completed successfully.');
  });

  it('complexity refuses a password with too few categories, then one containing the account name', async () => {
    const { ps } = serverShell();
    expect(await ps('Set-LocalUser -Name Administrator -Password (ConvertTo-SecureString "azertyuiop" -AsPlainText -Force)'))
      .toBe('Set-LocalUser: Unable to update the password. The value provided for the new password does not meet the length, complexity, or history requirements of the domain.');
    const named = await ps('net user julie Julie-2025! /add');
    expect(named).toMatch(/^The password does not meet the password policy requirements\./m);
    expect(named).toContain('More help is available by typing NET HELPMSG 2245.');
    expect(await ps('net user julie Le-chat-dort-2025! /add')).toContain('The command completed successfully.');
  });

  it('net user /add puts the account in Users, New-LocalUser in no group', async () => {
    const { ps } = serverShell();
    await ps('New-LocalUser -Name paul -Password (ConvertTo-SecureString "Le-chat-dort-2025!" -AsPlainText -Force)');
    expect(await ps('net user paul')).not.toMatch(/\*Users$/m);
    await ps("net user rose 'Nouvelle-Phrase-1' /add");
    expect(await ps('net user rose')).toMatch(/^Local Group Memberships\s+\*Users$/m);
  });

  it('whoami /priv in PowerShell prints the privilege table of the native command', async () => {
    const { ps } = serverShell();
    const out = await ps('whoami /priv');
    expect(out).toMatch(/^PRIVILEGES INFORMATION$/m);
    expect(out).toMatch(/^SeShutdownPrivilege\s+/m);
  });

  it('WITNESS: the right password authenticates over SMB before any failure', async () => {
    const { smb } = await smbLab();
    expect(await smb('Trois-cafes-sans-sucre!')).not.toMatch(/session setup failed/);
  });

  it('WITNESS: net accounts holds the lockout policy', async () => {
    const { ps } = await smbLab();
    expect(await ps('net accounts')).toMatch(/^Lockout threshold:\s+3$/m);
  });

  it('a locked-out local account is answered NT_STATUS_ACCOUNT_LOCKED_OUT, even with the right password', async () => {
    const { smb } = await smbLab();
    for (const wrong of ['a', 'b', 'c']) expect(await smb(wrong)).toContain('session setup failed: NT_STATUS_LOGON_FAILURE');
    expect(await smb('Trois-cafes-sans-sucre!')).toContain('session setup failed: NT_STATUS_ACCOUNT_LOCKED_OUT');
  });

  it('net user reports a locked-out account as Locked', async () => {
    const { ps, smb } = await smbLab();
    for (const wrong of ['a', 'b', 'c']) await smb(wrong);
    expect(await ps('net user marie')).toMatch(/^Account active\s+Locked$/m);
  });

  it('4740 names the client computer as caller, and 4625 its workstation name and address', async () => {
    const { ps, smb } = await smbLab();
    for (const wrong of ['a', 'b', 'c']) await smb(wrong);
    expect(await ps("Get-WinEvent -FilterHashtable @{LogName='Security';Id=4740} -MaxEvents 1 | Format-List Message"))
      .toMatch(/Caller Computer Name:\tPIRATE$/m);
    const failure = await ps("Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 1 | Format-List Message");
    expect(failure).toMatch(/Workstation Name:\tPIRATE$/m);
    expect(failure).toMatch(/Source Network Address:\t10\.0\.0\.66$/m);
  });

  it('a logon on the locked-out account writes 4625 with status 0xC0000234', async () => {
    const { ps, smb } = await smbLab();
    for (const wrong of ['a', 'b', 'c', 'd']) await smb(wrong);
    expect(await ps("Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 1 | Format-List Message"))
      .toMatch(/Status:\t\t\t0xC0000234$/m);
  });

  it('the 4740 subject follows a Rename-Computer', async () => {
    const { ps, smb } = await smbLab();
    await ps('Rename-Computer -NewName SRV-NEUF -Force');
    for (const wrong of ['a', 'b', 'c']) await smb(wrong);
    expect(await ps("Get-WinEvent -FilterHashtable @{LogName='Security';Id=4740} -MaxEvents 1 | Format-List Message"))
      .toMatch(/Account Name:\t\tSRV-NEUF\$$/m);
  });

  it('net user /active:yes unlocks the account at once', async () => {
    const { ps, smb } = await smbLab();
    for (const wrong of ['a', 'b', 'c']) await smb(wrong);
    await ps('net user marie /active:yes');
    expect(await smb('Trois-cafes-sans-sucre!')).not.toMatch(/session setup failed/);
  });
});
