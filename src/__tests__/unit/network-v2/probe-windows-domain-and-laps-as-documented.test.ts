/*
 * Promotion of a first domain controller, Group Policy objects and Windows LAPS as learn.microsoft.com documents them.
 * Sources read: the pages of the LAPS module (Update-LapsADSchema, Set-LapsADComputerSelfPermission, Set-LapsADReadPasswordPermission, Get-LapsADPassword,
 * Set-LapsADPasswordExpirationTime, Invoke-LapsPolicyProcessing), « Configure policy settings for Windows LAPS », « Windows LAPS event log »,
 * « Windows LAPS technical reference » (schema), New-GPO, New-GPLink, Install-ADDSForest (-NoRebootOnCompletion, -SafeModeAdministratorPassword).
 * Measured before the change: no LAPS cmdlet existed, the domain Administrator took the DSRM password, the promotion never restarted the server,
 * New-GPO had neither Id nor versions, whoami printed one SID for every domain group.
 * Discrimination: run on the previous code, the 14 cases fall; none passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { LabWorkbench } from '@/labs/LabWorkbench';
import { configureWindowsAddressing, staticAddressing } from '@/labs/hostAddressing';
import { runTutorial, type TutorialStep } from '@/labs/tutorial/engine';
import { loadDevicePlatform, type Equipment } from '@/network';
import { resetForestRegistry } from '@/network/devices/windows/server/ad/forest/Forest';

const LOCAL_PASSWORD = 'Une-clef-pour-tout-le-cabinet!';
const DSRM_PASSWORD = 'Dans-le-coffre-et-nulle-part-ailleurs';
const secure = (text: string): string => `(ConvertTo-SecureString "${text}" -AsPlainText -Force)`;
const POSTES = 'OU=Postes,DC=arpege,DC=lan';
const LAPS_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\LAPS';

let devices: Map<string, Equipment>;
let counter = 0;

async function on(device: string, input: string, typed?: string): Promise<string> {
  const step: TutorialStep = { id: `p${counter++}`, device, kind: 'powershell', input, expects: [], ...(typed === undefined ? {} : { typed }) };
  const run = await runTutorial(devices, [step]);
  return run.records.flatMap(record => record.parts.map(part => part.output)).join('\n');
}

async function lab(): Promise<void> {
  await Promise.all(['windows-server', 'windows-pc', 'switch-cisco'].map(kind => loadDevicePlatform(kind as never)));
  const bench = new LabWorkbench();
  const sw = bench.place('switch-cisco', 'SW', 200, 200);
  const dc = bench.place('windows-server', 'DC', 100, 100);
  const pc = bench.place('windows-pc', 'PC', 300, 100);
  bench.connect(dc, 'eth0', sw, 'FastEthernet0/1');
  bench.connect(pc, 'eth0', sw, 'FastEthernet0/2');
  await configureWindowsAddressing(bench, dc, staticAddressing('10.0.0.10', 24, '10.0.0.1', ['10.0.0.10'], 'DC', []));
  await configureWindowsAddressing(bench, pc, staticAddressing('10.0.0.20', 24, '10.0.0.1', ['10.0.0.10'], 'PC', []));
  devices = new Map([['DC', dc], ['PC', pc]]);
}

async function promote(): Promise<void> {
  await on('DC', `Set-LocalUser -Name Administrator -Password ${secure(LOCAL_PASSWORD)}`);
  await on('DC', 'Install-WindowsFeature AD-Domain-Services -IncludeManagementTools');
  await on('DC', `Install-ADDSForest -DomainName arpege.lan -DomainNetbiosName ARPEGE -SafeModeAdministratorPassword ${secure(DSRM_PASSWORD)} -Force`);
}

async function join(password = LOCAL_PASSWORD): Promise<string> {
  await on('DC', 'New-ADOrganizationalUnit Postes -Path "DC=arpege,DC=lan"');
  return on('PC', `Add-Computer -DomainName arpege.lan -Credential ARPEGE\\Administrator -OUPath "${POSTES}" -Restart`, password);
}

async function lapsPolicy(): Promise<void> {
  await on('DC', 'New-GPO -Name Postes');
  await on('DC', `New-GPLink -Name Postes -Target "${POSTES}"`);
  for (const [name, value] of [['BackupDirectory', 2], ['PasswordLength', 20]] as const) {
    await on('DC', `Set-GPRegistryValue -Name Postes -Key "${LAPS_KEY}" -ValueName ${name} -Type DWord -Value ${value}`);
  }
}

async function preparedDirectory(): Promise<void> {
  await on('DC', 'Update-LapsADSchema -Confirm:$false');
  await on('DC', `Set-LapsADComputerSelfPermission -Identity "${POSTES}"`);
}

const lapsLog = (): Promise<string> => on('PC', 'Get-WinEvent -LogName "Microsoft-Windows-LAPS/Operational" | Format-List Id,Message');
const clearText = async (): Promise<string> => /^Password\s*:\s*(\S+)$/m.exec(await on('DC', 'Get-LapsADPassword PC -AsPlainText'))?.[1] ?? '';

beforeEach(async () => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  restoreProductionDefaults();
  resetForestRegistry();
  await lab();
});

describe('promotion of the first domain controller', () => {
  it('the domain Administrator keeps the password of the local Administrator', async () => {
    await promote();
    await join();
    expect(await on('PC', '(Get-CimInstance Win32_ComputerSystem).Domain')).toMatch(/arpege\.lan/);
  });

  it('the DSRM password does not open the domain', async () => {
    await promote();
    await join(DSRM_PASSWORD);
    expect(await on('PC', '(Get-CimInstance Win32_ComputerSystem).PartOfDomain')).toMatch(/False/);
  });

  it('the server restarts by itself, and does not with -NoRebootOnCompletion', async () => {
    const bootsOf = (dc: Equipment): { count: number } => {
      const boots = { count: 0 };
      dc.getBus().subscribeAll(event => { if (/power|boot/i.test(event.topic)) boots.count++; });
      return boots;
    };
    const boots = bootsOf(devices.get('DC')!);
    await on('DC', 'Install-WindowsFeature AD-Domain-Services -IncludeManagementTools');
    await on('DC', `Install-ADDSForest -DomainName arpege.lan -SafeModeAdministratorPassword ${secure(DSRM_PASSWORD)} -NoRebootOnCompletion -Force`);
    const kept = boots.count;
    expect(kept).toBe(0);
    await lab();
    resetForestRegistry();
    const second = bootsOf(devices.get('DC')!);
    await promote();
    expect(second.count).toBeGreaterThan(0);
  });

  it('the services of the controller carry their display names', async () => {
    await promote();
    const services = await on('DC', 'Get-Service NTDS,DNS,Kdc');
    expect(services).toMatch(/NTDS\s+Active Directory Domain Services/);
    expect(services).toMatch(/DNS\s+DNS Server/);
    expect(services).toMatch(/Kdc\s+Kerberos Key Distribution Center/);
  });

  it('whoami names the domain groups with their own SID', async () => {
    await promote();
    const groups = await on('DC', 'whoami /groups');
    expect(groups).toMatch(/ARPEGE\\Domain Admins\s+Group\s+S-1-5-21-[\d-]+-512 /);
    expect(groups).toMatch(/ARPEGE\\Domain Users\s+Group\s+S-1-5-21-[\d-]+-513 /);
    expect(groups).not.toMatch(/ARPEGE\\Administrators/);
    expect(await on('DC', 'whoami /user')).toMatch(/ARPEGE\\Administrator\s+S-1-5-21-[\d-]+-500/i);
  });
});

describe('Group Policy objects', () => {
  it('New-GPO prints the object with its identifier and versions, Set-GPRegistryValue raises the computer version', async () => {
    await promote();
    expect(await on('DC', 'New-GPO -Name Postes')).toMatch(/Id\s+: [0-9a-f]{8}-[0-9a-f-]{27}[\s\S]*ComputerVersion\s+: AD Version: 0, SysVol Version: 0/);
    expect(await on('DC', 'Set-GPRegistryValue -Name Postes -Key "HKLM\\SOFTWARE\\Policies\\Essai" -ValueName Actif -Type DWord -Value 1'))
      .toMatch(/ComputerVersion\s+: AD Version: 1, SysVol Version: 1/);
  });

  it('a promoted domain has its two default policies', async () => {
    await promote();
    const all = await on('DC', 'Get-GPO -All | Format-Table DisplayName,Id');
    expect(all).toMatch(/Default Domain Policy\s+31b2f340-016d-11d2-945f-00c04fb984f9/);
    expect(all).toMatch(/Default Domain Controllers Policy\s+6ac1786c-016f-11d2-945f-00c04fb984f9/);
  });
});

describe('Windows LAPS', () => {
  it('rotates the password of the RID 500 account and stores it in the directory', async () => {
    await promote();
    await join();
    await preparedDirectory();
    await lapsPolicy();
    await on('PC', 'gpupdate /force');
    const log = await lapsLog();
    for (const id of [10003, 10021, 10018, 10020, 10004]) expect(log).toMatch(new RegExp(`Id\\s+: ${id}`));
    expect(await clearText()).toHaveLength(20);
  });

  it('the stored password opens the account of the workstation', async () => {
    await promote();
    await join();
    await preparedDirectory();
    await lapsPolicy();
    await on('PC', 'gpupdate /force');
    const password = await clearText();
    const pc = devices.get('PC') as unknown as { getUserManager(): { checkPassword(name: string, password: string): boolean } };
    expect(password).not.toBe('');
    expect(pc.getUserManager().checkPassword('Administrator', password)).toBe(true);
  });

  it('without the right granted to the computers nothing is written and the event is 10005', async () => {
    await promote();
    await join();
    await on('DC', 'Update-LapsADSchema -Confirm:$false');
    await lapsPolicy();
    await on('PC', 'gpupdate /force');
    const log = await lapsLog();
    expect(log).toMatch(/Id\s+: 10005/);
    expect(log).toMatch(/Error code: 80070005/);
    expect(await clearText()).toBe('');
  });

  it('a password past its expiration is changed at the next cycle, one still valid is kept', async () => {
    await promote();
    await join();
    await preparedDirectory();
    await lapsPolicy();
    await on('PC', 'gpupdate /force');
    const first = await clearText();
    await on('PC', 'Invoke-LapsPolicyProcessing');
    expect(first).not.toBe('');
    expect(await clearText()).toBe(first);
    expect(await on('DC', 'Set-LapsADPasswordExpirationTime -Identity PC')).toMatch(/PasswordReset/);
    await on('PC', 'Invoke-LapsPolicyProcessing');
    expect(await clearText()).not.toBe(first);
  });

  it('only the granted readers read it, over the network too', async () => {
    await promote();
    await join();
    await preparedDirectory();
    await on('DC', 'New-ADGroup Helpdesk -GroupScope Global');
    for (const name of ['paul', 'lea']) {
      await on('DC', `New-ADUser ${name} -AccountPassword ${secure('Trois-cafes-sans-sucre!')} -Enabled $true`);
    }
    await on('DC', 'Add-ADGroupMember Helpdesk paul');
    await on('DC', `Set-LapsADReadPasswordPermission -Identity "${POSTES}" -AllowedPrincipals ARPEGE\\Helpdesk`);
    expect(await on('DC', `Find-LapsADExtendedRights -Identity "${POSTES}" | Format-List`)).toMatch(/ARPEGE\\Helpdesk/);
    await lapsPolicy();
    await on('DC', `Set-GPRegistryValue -Name Postes -Key "${LAPS_KEY}" -ValueName ADPasswordEncryptionEnabled -Type DWord -Value 0`);
    await on('PC', 'gpupdate /force');
    const expected = await clearText();
    const reads = (user: string): Promise<string> => on('PC', `Get-LapsADPassword PC -AsPlainText -Credential ARPEGE\\${user}`, 'Trois-cafes-sans-sucre!');
    expect(expected).not.toBe('');
    expect(await reads('paul')).toContain(expected);
    expect(await reads('lea')).not.toContain(expected);
  });

  it('Get-LapsADPassword hides the password unless -AsPlainText is given', async () => {
    await promote();
    await join();
    await preparedDirectory();
    await lapsPolicy();
    await on('PC', 'gpupdate /force');
    const hidden = await on('DC', 'Get-LapsADPassword PC');
    expect(hidden).toMatch(/Password\s+: System\.Security\.SecureString/);
    expect(hidden).not.toContain(await clearText());
  });

  it('Get-LapsADPassword without -Credential refuses a local account', async () => {
    await promote();
    await join();
    expect(await on('PC', 'Get-LapsADPassword PC')).toMatch(/Get-LapsADPassword: Access is denied\./);
  });
});
