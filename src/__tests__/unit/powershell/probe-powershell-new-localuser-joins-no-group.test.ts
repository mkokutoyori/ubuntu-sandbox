/**
 * New-LocalUser creates the account and nothing else; `net user /add` also adds it to Users.
 *
 * Measured before the change, on a Windows server:
 *   New-LocalUser julien ...   net user julien    ->  Local Group Memberships  *Users
 *   New-LocalUser ... -Disabled / -PasswordNeverExpires / -AccountExpires / -UserMayNotChangePassword   accepted, no effect
 *   net user X pw /add                            ->  no event 4732 for the Users group
 *   Rename-LocalUser                              ->  the password no longer opened a session
 *
 * Authority: PowerShell v6.0.0, Microsoft.PowerShell.LocalAccounts, Sam.cs (CreateUser calls
 * SamCreateUser2InDomain and SetUserData, no alias membership) and Commands/NewLocalUserCommand.cs (parameters).
 *
 * Discrimination (production files put back to dbe3593cb): 5 of the 6 cases fall, the witness passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const SECRET = '(ConvertTo-SecureString "Des-velos-pour-tous-2024" -AsPlainText -Force)';

describe('New-LocalUser', () => {
  let server: WindowsServer;
  let shell: PowerShellSubShell;
  const run = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n');

  beforeEach(() => {
    EquipmentRegistry.resetInstance();
    server = new WindowsServer('SRV');
    shell = PowerShellSubShell.create(server).subShell;
  });

  it('leaves the account in no group', async () => {
    await run(`New-LocalUser julien -Password ${SECRET}`);
    expect(await run('(Get-LocalGroupMember Users).Name')).not.toContain('SRV\\julien');
    expect(await run('net user julien')).toMatch(/^Local Group Memberships\s*$/m);
  });

  it('net user /add puts the account in Users and the log says so', async () => {
    await run('auditpol /set /subcategory:"Security Group Management" /success:enable');
    await run('net user lea Des-velos-pour-tous-2024 /add');
    expect(await run('(Get-LocalGroupMember Users).Name')).toContain('SRV\\lea');
    expect(await run('(Get-WinEvent -FilterHashtable @{LogName="Security"; Id=4732} -MaxEvents 1).Message')).toMatch(/Group Name:\s+Users/);
  });

  it('applies the switches it accepts', async () => {
    await run(`New-LocalUser lucas -Password ${SECRET} -Disabled -PasswordNeverExpires -UserMayNotChangePassword -AccountExpires (Get-Date "2030-05-01")`);
    expect(await run('(Get-LocalUser lucas).Enabled')).toBe('False');
    expect(await run('(Get-LocalUser lucas).UserMayChangePassword')).toBe('False');
    expect(await run('net user lucas')).toMatch(/^Password expires\s+Never$/m);
    expect(await run('net user lucas')).toMatch(/^Account expires\s+.*2030/m);
  });

  it('creates an account without a password when asked', async () => {
    await run('New-LocalUser borne -NoPassword');
    expect(await run('(Get-LocalUser borne).PasswordRequired')).toBe('False');
  });

  it('a renamed account keeps its password', async () => {
    await run(`New-LocalUser julien -Password ${SECRET}`);
    await run('Rename-LocalUser -Name julien -NewName jules');
    expect(server.getUserManager().getLogonSecret('jules')).toBe('Des-velos-pour-tous-2024');
  });

  it('witness: the account is created, enabled, with its password', async () => {
    await run(`New-LocalUser julien -Password ${SECRET}`);
    expect(await run('(Get-LocalUser julien).Enabled')).toBe('True');
    expect(server.getUserManager().getLogonSecret('julien')).toBe('Des-velos-pour-tous-2024');
  });
});
