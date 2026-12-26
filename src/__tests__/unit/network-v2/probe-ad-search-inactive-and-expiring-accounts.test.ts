/*
 * Search-ADAccount -AccountInactive and -AccountExpiring, with -TimeSpan and -DateTime. Measured before the change: the four parameters were refused, no
 * logon was written in the directory, LastLogonDate did not exist on Get-ADUser and Get-ADComputer; Set-ADAccountExpiration and
 * Clear-ADAccountExpiration, exported by the module, were not implemented.
 * Now a successful pre-authentication stamps lastLogon (this controller only, never replicated) and lastLogonTimestamp (replicated, rewritten only when it is
 * 14 days old, the documented ms-DS-Logon-Time-Sync-Interval). Microsoft's page of the cmdlet documents the parameters; an account that never logged on is
 * returned as inactive, the periods used without -TimeSpan are 15 days (inactive, Netwrix) and 10 days (expiring, the period of Microsoft's own example).
 * Discriminated on 63bd0f73f: every case falls except 'an expired account is found by -AccountExpired' (witness: the date is set by Set-ADUser).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetForestRegistry } from '@/network/devices/windows/server/ad/forest/Forest';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

beforeEach(() => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  resetCounters();
  resetDeviceCounters();
  resetForestRegistry();
  EquipmentRegistry.resetInstance();
  Logger.reset();
});

type Shell = ReturnType<typeof PowerShellSubShell.create>['subShell'];
const run = async (shell: Shell, line: string): Promise<string> => (await shell.processLine(line)).output.join('\n');
const SECRET = '(ConvertTo-SecureString "P@ssw0rd!2024" -AsPlainText -Force)';

async function domain() {
  const dc = new WindowsServer('DC1');
  const pc = new WindowsPC('windows-pc', 'POSTE1', 0, 0);
  const mask = new SubnetMask('255.255.255.0');
  dc.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  pc.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
  new Cable('c1').connect(dc.getPorts()[0], pc.getPorts()[0]);
  dc.setCurrentUser('Administrator');
  pc.setCurrentUser('Administrator');
  const admin = PowerShellSubShell.create(dc).subShell;
  const user = PowerShellSubShell.create(pc).subShell;
  await run(admin, 'Install-WindowsFeature AD-Domain-Services');
  await run(admin, `Install-ADDSForest -DomainName lab.local -DomainNetbiosName LAB -SafeModeAdministratorPassword ${SECRET}`);
  for (const sam of ['awa', 'moussa']) await run(admin, `New-ADUser -Name ${sam} -SamAccountName ${sam} -AccountPassword ${SECRET} -Enabled $true`);
  const logon = (sam: string) => run(user, `net use \\\\10.0.0.1\\SYSVOL /user:LAB\\${sam} P@ssw0rd!2024`);
  const found = async (search: string) => (await run(admin, `Search-ADAccount ${search} -UsersOnly | Sort-Object SamAccountName | Select-Object -ExpandProperty SamAccountName`)).split('\n');
  return { dc, admin, user, logon, found };
}

describe('Search-ADAccount -AccountInactive', () => {
  it('leaves out the account that has just logged on and keeps the one that never did', async () => {
    const { admin, logon, found } = await domain();
    expect(await run(admin, '(Get-ADUser awa -Properties LastLogonDate).LastLogonDate')).toBe('');
    await logon('awa');
    expect(await run(admin, '(Get-ADUser awa -Properties LastLogonDate).LastLogonDate')).not.toBe('');
    const inactive = await found('-AccountInactive');
    expect(inactive).toContain('moussa');
    expect(inactive).not.toContain('awa');
  });

  it('compares the last logon with -TimeSpan and with -DateTime', async () => {
    const { admin, logon, found } = await domain();
    await logon('awa');
    await run(admin, 'Set-Date (Get-Date).AddDays(20)');
    expect(await found('-AccountInactive')).toContain('awa');
    expect(await found('-AccountInactive -TimeSpan 90.00:00:00')).not.toContain('awa');
    expect(await found('-AccountInactive -TimeSpan (New-TimeSpan -Days 5)')).toContain('awa');
    expect(await found('-AccountInactive -DateTime (Get-Date).AddDays(-30)')).not.toContain('awa');
    expect(await found('-AccountInactive -DateTime (Get-Date).AddDays(-10)')).toContain('awa');
  });

  it('writes the replicated date again only after 14 days', async () => {
    const { dc, admin } = await domain();
    const stamp = () => run(admin, '(Get-ADUser awa -Properties LastLogonDate).LastLogonDate');
    const logon = () => dc.tryDomainAuth('LAB\\awa', 'P@ssw0rd!2024')?.ok;
    expect(logon()).toBe(true);
    const first = await stamp();
    await run(admin, 'Set-Date (Get-Date).AddDays(5)');
    logon();
    expect(await stamp()).toBe(first);
    expect(await run(admin, 'net user awa /domain')).not.toContain(`Last logon                   ${first}`);
    await run(admin, 'Set-Date (Get-Date).AddDays(10)');
    logon();
    expect(await stamp()).not.toBe(first);
  });
});

describe('Search-ADAccount -AccountExpiring', () => {
  it('returns the accounts whose expiry falls within the period', async () => {
    const { admin, found } = await domain();
    await run(admin, 'Set-ADAccountExpiration -Identity awa -DateTime (Get-Date).AddDays(5)');
    await run(admin, 'Set-ADAccountExpiration -Identity moussa -DateTime (Get-Date).AddDays(40)');
    expect(await found('-AccountExpiring')).toEqual(['awa']);
    expect(await found('-AccountExpiring -TimeSpan 60.00:00:00')).toEqual(['awa', 'moussa']);
    expect(await found('-AccountExpiring -DateTime (Get-Date).AddDays(2)')).toEqual(['']);
  });

  it('refuses a period with another search, and two periods at once', async () => {
    const { admin } = await domain();
    expect(await run(admin, 'Search-ADAccount -AccountDisabled -TimeSpan 5.00:00:00')).toContain('Parameter set cannot be resolved');
    expect(await run(admin, 'Search-ADAccount -AccountInactive -TimeSpan 5.00:00:00 -DateTime 1/1/2026')).toContain('Parameter set cannot be resolved');
  });

  it('Clear-ADAccountExpiration takes the date away, and the search feeds the pipeline', async () => {
    const { admin, found } = await domain();
    await run(admin, 'Set-ADAccountExpiration -Identity awa -TimeSpan 3.00:00:00');
    expect(await found('-AccountExpiring')).toEqual(['awa']);
    await run(admin, 'Search-ADAccount -AccountExpiring | Clear-ADAccountExpiration');
    expect(await found('-AccountExpiring')).toEqual(['']);
    expect(await run(admin, 'net user awa /domain')).toMatch(/^Account expires\s+Never$/m);
  });

  it('an expired account is found by -AccountExpired', async () => {
    const { admin, found } = await domain();
    await run(admin, 'Set-ADUser -Identity awa -AccountExpirationDate "1/1/2020"');
    expect(await found('-AccountExpired')).toEqual(['awa']);
  });
});
