/**
 * Account lockout driven by network logons against a domain controller. The directory already counted bad passwords for Kerberos
 * pre-authentication (Search-ADAccount -LockedOut); an NTLM logon over SMB (net use \\dc\C$ /user:DOMAIN\user) validated the bind and
 * never told the directory, so five wrong passwords left the account open and Get-ADUser had no LockedOut, BadLogonCount or lockoutTime to show.
 * Measured before the change on a two-machine lab (DC with a promoted forest, one user, LockoutThreshold 5, a member machine):
 * LockedOut came back empty, the counter stayed at 0 after five failures, and a locked account would have accepted its right password.
 * Five of the six cases fall before the change (measured with git stash: the property reads, the counter, the lockout, the refusal of the right
 * password and the unlock); the one that passes either way is the right-password witness (authenticated, then error 5 on the admin share for a
 * non-administrator).
 * Windows answers 1909 for a locked account (NERR/Win32 ERROR_ACCOUNT_LOCKED_OUT text "The referenced account is currently locked out and may not be logged on to.").
 */
import { describe, it, expect } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

function pwsh(dev: WindowsPC | WindowsServer) {
  const ps = PowerShellSubShell.create(dev as never).subShell;
  return async (line: string) => (await ps.processLine(line)).output.join('\n').trim();
}

async function lab() {
  const dc = new WindowsServer('DC01');
  const pc = new WindowsPC('windows-pc', 'WIN-MEMBER');
  dc.powerOn();
  pc.powerOn();
  new Cable('c-dc').connect(dc.getPort('eth0') as never, pc.getPort('eth0') as never);
  await dc.executeCommand('netsh interface ip set address "Ethernet0" static 10.10.10.10 255.255.255.0 10.10.10.1');
  await pc.executeCommand('netsh interface ip set address "Ethernet0" static 10.10.10.20 255.255.255.0 10.10.10.1');
  const onDc = pwsh(dc);
  const onPc = pwsh(pc);
  await onDc('Install-WindowsFeature -Name AD-Domain-Services -IncludeManagementTools');
  await onDc('Install-ADDSForest -DomainName corp.local -SafeModeAdministratorPassword (ConvertTo-SecureString "P@ssw0rd123!" -AsPlainText -Force) -Force');
  await onDc('New-ADUser -Name Victime -SamAccountName Victime -AccountPassword (ConvertTo-SecureString "Bon-Passw0rd!" -AsPlainText -Force) -Enabled $true');
  await onDc('Set-ADDefaultDomainPasswordPolicy -Identity corp.local -LockoutThreshold 5');
  const fail = (): Promise<string> => onPc('net use \\\\10.10.10.10\\C$ /user:CORP\\Victime FauxMotDePasse');
  const state = (property: string): Promise<string> => onDc(`Get-ADUser -Identity Victime -Properties ${property} | Select-Object -ExpandProperty ${property}`);
  return { onDc, onPc, fail, state };
}

describe('domain lockout over NTLM', () => {
  it('WITNESS: a wrong password is answered 1326 and a fresh account is not locked out', async () => {
    const { fail, state } = await lab();
    expect(await state('LockedOut')).toBe('False');
    expect(await fail()).toContain('System error 1326');
  });

  it('WITNESS: the right password authenticates before any failure (an ordinary user is then refused the admin share, error 5)', async () => {
    const { onPc } = await lab();
    const answer = await onPc('net use \\\\10.10.10.10\\C$ /user:CORP\\Victime Bon-Passw0rd!');
    expect(answer).toContain('System error 5');
    expect(answer).not.toContain('System error 1326');
  });

  it('every wrong password increments BadLogonCount', async () => {
    const { fail, state } = await lab();
    await fail();
    await fail();
    expect(await state('BadLogonCount')).toBe('2');
  });

  it('five wrong passwords lock the account out', async () => {
    const { fail, state } = await lab();
    for (let attempt = 0; attempt < 5; attempt++) await fail();
    expect(await state('LockedOut')).toBe('True');
  });

  it('a locked account refuses the right password with error 1909', async () => {
    const { fail, onPc } = await lab();
    for (let attempt = 0; attempt < 5; attempt++) await fail();
    const answer = await onPc('net use \\\\10.10.10.10\\C$ /user:CORP\\Victime Bon-Passw0rd!');
    expect(answer).toContain('System error 1909');
    expect(answer).toContain('currently locked out');
  });

  it('Unlock-ADAccount lets the right password in again', async () => {
    const { fail, onDc, onPc, state } = await lab();
    for (let attempt = 0; attempt < 5; attempt++) await fail();
    await onDc('Unlock-ADAccount -Identity Victime');
    expect(await state('LockedOut')).toBe('False');
    const answer = await onPc('net use \\\\10.10.10.10\\C$ /user:CORP\\Victime Bon-Passw0rd!');
    expect(answer).toContain('System error 5');
    expect(answer).not.toContain('System error 1909');
  });
});
