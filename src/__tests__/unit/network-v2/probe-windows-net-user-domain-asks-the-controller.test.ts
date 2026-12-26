/*
 * `net user [name] /domain` and `net group [name] /domain` typed on a domain member. Measured before the change: a member answered
 * "System error 1355" while its controller was up, the controller printed "Never" for every date whatever the directory held (Password expires, Account
 * expires, Last logon), `net group /domain` listed the domain local groups, and no logon was ever written in the directory.
 * Texts: transcripts of real members (OTRF/Security-Datasets SDWIN-190319021158, TrshPuppy/obsidian-notes net.md, blinkomaniak d34 for the workgroup): the
 * heading "The request will be processed at a domain controller for domain X.", the controller's full name in the title, two group names of 21 characters
 * per line. The controller itself prints no heading.
 * Discriminated on 63bd0f73f: every case falls except 'a controller lists its accounts without the heading' (witness of the lab).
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
const HEADING = 'The request will be processed at a domain controller for domain lab.local.';

async function domain() {
  const dc = new WindowsServer('DC1');
  const pc = new WindowsPC('windows-pc', 'POSTE1', 0, 0);
  pc.setHostname('POSTE1');
  const mask = new SubnetMask('255.255.255.0');
  dc.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  pc.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
  const cable = new Cable('c1');
  cable.connect(dc.getPorts()[0], pc.getPorts()[0]);
  dc.setCurrentUser('Administrator');
  pc.setCurrentUser('Administrator');
  const admin = PowerShellSubShell.create(dc).subShell;
  await run(admin, 'Install-WindowsFeature AD-Domain-Services');
  await run(admin, 'Install-ADDSForest -DomainName lab.local -DomainNetbiosName LAB -SafeModeAdministratorPassword (ConvertTo-SecureString "P@ssw0rd!2024" -AsPlainText -Force)');
  await run(admin, 'New-ADUser -Name "Awa Diop" -DisplayName "Awa Diop" -SamAccountName awa -Description "Comptable" -AccountPassword (ConvertTo-SecureString "P@ssw0rd!2024" -AsPlainText -Force) -Enabled $true');
  await run(admin, 'New-ADGroup -Name Ventes -GroupScope Global');
  await run(admin, 'New-ADGroup -Name DL-Partage -GroupScope DomainLocal');
  await run(admin, 'Add-ADGroupMember -Identity Ventes -Members awa');
  await run(admin, 'Add-ADGroupMember -Identity DL-Partage -Members awa');
  const user = PowerShellSubShell.create(pc).subShell;
  return { dc, pc, cable, admin, user };
}

async function joined() {
  const lab = await domain();
  await run(lab.user, 'Add-Content -Path "C:\\Windows\\System32\\drivers\\etc\\hosts" -Value "10.0.0.1 lab.local`n10.0.0.1 DC1.lab.local"');
  await run(lab.user, 'Add-Computer -DomainName "lab.local" -Credential "Administrator:P@ssw0rd!2024"');
  return lab;
}

describe('net user /domain on a member', () => {
  it('reads the account at the controller, over the wire', async () => {
    const { pc, user } = await joined();
    const before = pc.getPorts()[0].getCounters().framesOut;
    const shown = await run(user, 'net user awa /domain');
    expect(pc.getPorts()[0].getCounters().framesOut).toBeGreaterThan(before);
    expect(shown.startsWith(`${HEADING}\n\nUser name                    awa`)).toBe(true);
    expect(shown).toMatch(/^Full Name\s+Awa Diop$/m);
    expect(shown).toMatch(/^Comment\s+Comptable$/m);
    expect(shown).toMatch(/^Local Group Memberships {6}\*DL-Partage$/m);
    expect(shown).toMatch(/^Global Group memberships {5}\*Domain Users {9}\*Ventes$/m);
  });

  it('says the same as the controller, but for the heading', async () => {
    const { admin, user } = await joined();
    const member = await run(user, 'net user awa /domain');
    expect(member).toBe(`${HEADING}\n\n${await run(admin, 'net user awa /domain')}`);
  });

  it('lists the accounts and the groups under the full name of the controller', async () => {
    const { user } = await joined();
    expect(await run(user, 'net user /domain')).toMatch(/^The request .*lab\.local\.\n\nUser accounts for \\\\DC1\.lab\.local\n\n-{79}\n[^]*awa/i);
    const groups = await run(user, 'net group /domain');
    expect(groups).toContain('*Ventes');
    expect(groups).not.toContain('*DL-Partage');
    expect(await run(user, 'net group Ventes /domain')).toMatch(/^Members\n\n-{79}\nawa\nThe command/m);
  });

  it('refuses an unknown account, and answers 1355 once the controller is out of reach', async () => {
    const { user, cable } = await joined();
    expect(await run(user, 'net user fantome /domain')).toBe(`${HEADING}\n\nThe user name could not be found.\n\nMore help is available by typing NET HELPMSG 2221.`);
    cable.disconnect();
    expect(await run(user, 'net user awa /domain')).toMatch(/^The request .*lab\.local\.\n\nSystem error 1355/);
  });

  it('names WORKGROUP on a machine of no domain', async () => {
    const { user } = await domain();
    expect(await run(user, 'net user /domain')).toMatch(/^The request will be processed at a domain controller for domain WORKGROUP\.\n\nSystem error 1355 has occurred\./);
  });
});

describe('what the directory holds is what the controller prints', () => {
  it('a controller lists its accounts without the heading', async () => {
    const { admin } = await domain();
    const shown = await run(admin, 'net user /domain');
    expect(shown).not.toContain('The request will be processed');
    expect(shown).toContain('User accounts for \\\\DC1');
  });

  it('prints the expiry of the account and of the password, the right to change it and the last logon', async () => {
    const { admin, user } = await joined();
    expect(await run(admin, 'net user awa /domain')).toMatch(/^Last logon\s+Never$/m);
    expect(await run(admin, 'net user awa /domain')).toMatch(/^Password expires\s+\d+\/\d+\/\d{4} /m);
    await run(admin, 'Set-ADAccountExpiration -Identity awa -DateTime "12/31/2030"');
    await run(admin, 'Set-ADUser -Identity awa -PasswordNeverExpires $true -CannotChangePassword $true');
    await run(user, 'net use \\\\10.0.0.1\\SYSVOL /user:LAB\\awa P@ssw0rd!2024');
    const shown = await run(admin, 'net user awa /domain');
    expect(shown).toMatch(/^Account expires\s+12\/31\/2030/m);
    expect(shown).toMatch(/^Password expires\s+Never$/m);
    expect(shown).toMatch(/^User may change password\s+No$/m);
    expect(shown).toMatch(/^Last logon\s+\d+\/\d+\/\d{4} /m);
  });
});
