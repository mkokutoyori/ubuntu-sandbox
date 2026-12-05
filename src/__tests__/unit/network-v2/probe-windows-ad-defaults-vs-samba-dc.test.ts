/**
 * Defaults of a freshly promoted domain, measured against a real Samba 4.23.10 AD DC (docker instantlinux/samba-dc, `samba-tool domain passwordsettings show`).
 * Measured before the change: the Default Domain Policy lockout threshold read 5 where a new domain (Samba, and Microsoft's documented default) reads 0, so a new
 * domain locked accounts that a real one never locks. 1 of 3 cases falls (git stash); the witness and the duration/window case pass either way (witness, non-regression).
 * The domain functional level (Samba 2008 R2, simulator 2016) is not comparable and is left alone.
 */
import { describe, it, expect } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

async function domainController() {
  const dc = new WindowsServer('DC01');
  dc.powerOn();
  const ps = PowerShellSubShell.create(dc as never).subShell;
  const run = async (line: string) => (await ps.processLine(line)).output.join('\n').trim();
  await run('Install-WindowsFeature -Name AD-Domain-Services -IncludeManagementTools');
  await run('Install-ADDSForest -DomainName corp.local -SafeModeAdministratorPassword (ConvertTo-SecureString "P@ssw0rd123!" -AsPlainText -Force) -Force');
  return run;
}

describe('defaults of a new domain against Samba', () => {
  it('WITNESS: password policy defaults match Samba', async () => {
    const run = await domainController();
    const out = await run('Get-ADDefaultDomainPasswordPolicy | Format-List *');
    expect(out).toMatch(/MinPasswordLength\s*:\s*7/);
    expect(out).toMatch(/PasswordHistoryCount\s*:\s*24/);
    expect(out).toMatch(/MaxPasswordAge\s*:\s*42\.00:00:00/);
    expect(out).toMatch(/ComplexityEnabled\s*:\s*True/);
  });

  it('the lockout threshold of a new domain is 0', async () => {
    const run = await domainController();
    expect(await run('(Get-ADDefaultDomainPasswordPolicy).LockoutThreshold')).toBe('0');
  });

  it('lockout duration and observation window stay 30 minutes', async () => {
    const run = await domainController();
    const out = await run('Get-ADDefaultDomainPasswordPolicy | Format-List *');
    expect(out).toMatch(/LockoutDuration\s*:\s*00:30:00/);
    expect(out).toMatch(/LockoutObservationWindow\s*:\s*00:30:00/);
  });
});
