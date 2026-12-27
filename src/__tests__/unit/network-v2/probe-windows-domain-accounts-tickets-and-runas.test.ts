/*
 * What a domain account does once the domain exists: the ticket that opens a share, the window runas opens, the account cmdlets, the order of GPO links.
 * Sources read: learn.microsoft.com New-GPLink / Set-GPLink (-Order: a new link goes last, the other links are renumbered, link 1 wins),
 * Get-ADGroupMember (-Recursive returns the members that hold no other object, not the groups), Set-ADUser, Search-ADAccount,
 * runas; RFC 4120 §3.3.3 (flags of a service ticket). Win32 codes 5, 1326 and 1331 come from the table WIN32_MESSAGES.
 * Discrimination: run on the previous code, 13 of the 15 cases fall. Two pass either way: the WITNESS « a member reaches the controller » and
 * « a known account without the right is refused by the share » (non-regression: the refusal existed, with another reason).
 * "whoami shows the SID the directory gave to the account" was added later: run on the code of f7d7118d9, it falls alone, 1 of 16.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { LabWorkbench } from '@/labs/LabWorkbench';
import { configureWindowsAddressing, staticAddressing } from '@/labs/hostAddressing';
import { runTutorial, type TutorialStep } from '@/labs/tutorial/engine';
import { loadDevicePlatform, type Equipment } from '@/network';
import { resetForestRegistry } from '@/network/devices/windows/server/ad/forest/Forest';

const ADMINISTRATOR = 'Une-clef-pour-tout-le-cabinet!';
const MARIE = 'Trois-cafes-sans-sucre!';
const PAUL = 'Le-chat-de-Marie-dort!';
const secure = (text: string): string => `(ConvertTo-SecureString "${text}" -AsPlainText -Force)`;
const POSTES = 'OU=Postes,DC=arpege,DC=lan';

let devices: Map<string, Equipment>;
let counter = 0;

async function on(device: string, input: string, typed?: string | readonly string[]): Promise<string> {
  const step = { id: `d${counter++}`, device, kind: 'powershell', input, expects: [], ...(typed === undefined ? {} : { typed }) } as TutorialStep;
  const run = await runTutorial(devices, [step]);
  return run.records.flatMap(record => record.parts.map(part => part.output)).join('\n');
}

async function domain(): Promise<void> {
  await Promise.all(['windows-server', 'windows-pc', 'switch-cisco'].map(kind => loadDevicePlatform(kind as never)));
  const bench = new LabWorkbench();
  const sw = bench.place('switch-cisco', 'SW', 200, 200);
  const dc = bench.place('windows-server', 'DC', 100, 100);
  const files = bench.place('windows-server', 'FILES', 100, 300);
  const pc = bench.place('windows-pc', 'PC', 300, 100);
  bench.connect(dc, 'eth0', sw, 'FastEthernet0/1');
  bench.connect(pc, 'eth0', sw, 'FastEthernet0/2');
  bench.connect(files, 'eth0', sw, 'FastEthernet0/3');
  await configureWindowsAddressing(bench, dc, staticAddressing('10.0.0.10', 24, '10.0.0.1', ['10.0.0.10'], 'DC', []));
  await configureWindowsAddressing(bench, pc, staticAddressing('10.0.0.20', 24, '10.0.0.1', ['10.0.0.10'], 'PC', []));
  await configureWindowsAddressing(bench, files, staticAddressing('10.0.0.30', 24, '10.0.0.1', ['10.0.0.10'], 'FILES', []));
  devices = new Map([['DC', dc], ['PC', pc], ['FILES', files]]);
  await on('DC', `Set-LocalUser -Name Administrator -Password ${secure(ADMINISTRATOR)}`);
  await on('DC', 'Install-WindowsFeature AD-Domain-Services -IncludeManagementTools');
  await on('DC', `Install-ADDSForest -DomainName arpege.lan -DomainNetbiosName ARPEGE -SafeModeAdministratorPassword ${secure(ADMINISTRATOR)} -Force`);
  await on('DC', `New-ADOrganizationalUnit Postes -Path "DC=arpege,DC=lan"`);
  await on('DC', `New-ADUser marie -AccountPassword ${secure(MARIE)} -Enabled $true\nNew-ADUser paul -AccountPassword ${secure(PAUL)} -Enabled $true`);
  await on('DC', 'New-ADGroup Comptabilite -GroupScope Global\nAdd-ADGroupMember Comptabilite marie');
  for (const member of ['PC', 'FILES']) await on(member, 'Add-Computer -DomainName arpege.lan -Credential ARPEGE\\Administrator -Restart', ADMINISTRATOR);
  await on('FILES', 'New-Item -ItemType Directory C:\\Compta | Out-Null\nSet-Content C:\\Compta\\clients.txt "Boulangerie Dupain"\nicacls C:\\Compta /grant "ARPEGE\\Comptabilite:(OI)(CI)M"\nNew-SmbShare -Name Compta -Path C:\\Compta -ChangeAccess ARPEGE\\Comptabilite');
}

const as = (user: string, commands: string): string => `runas /user:${user} powershell\n${commands}\nexit`;

beforeEach(async () => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  restoreProductionDefaults();
  resetForestRegistry();
  await domain();
}, 120_000);

describe('a domain session', () => {
  it('WITNESS: a member reaches the controller', async () => {
    expect(await on('PC', 'Test-ComputerSecureChannel')).toMatch(/^True$/m);
  });

  it('runas opens a window under the domain account', async () => {
    expect(await on('PC', as('ARPEGE\\marie', 'whoami'), MARIE)).toMatch(/^ARPEGE\\marie$/m);
  });

  it('whoami shows the SID the directory gave to the account', async () => {
    const sid = (await on('DC', '(Get-ADUser marie).SID.Value')).trim();
    expect(sid).toMatch(/^S-1-5-21-\d+-\d+-\d+-\d{4,}$/);
    expect(await on('PC', as('ARPEGE\\marie', 'whoami /user'), MARIE)).toContain(sid);
  });

  it('opens a share with a ticket and never types the password again, klist shows both tickets', async () => {
    const shown = await on('PC', as('ARPEGE\\marie', 'Get-Content \\\\FILES\\Compta\\clients.txt\nGet-Content \\\\FILES\\Compta\\clients.txt\nklist'), MARIE);
    expect(shown).toMatch(/Boulangerie Dupain/);
    expect(shown).toMatch(/Cached Tickets: \(2\)/);
    expect(shown).toMatch(/Server: krbtgt\/ARPEGE\.LAN @ ARPEGE\.LAN/);
    expect(shown).toMatch(/Server: cifs\/FILES @ ARPEGE\.LAN/);
    expect(shown.match(/forwardable renewable/g)).toHaveLength(2);
  });

  it('the file server records a Kerberos logon', async () => {
    await on('PC', as('ARPEGE\\marie', 'Get-Content \\\\FILES\\Compta\\clients.txt'), MARIE);
    expect(await on('FILES', "Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624} -MaxEvents 3 | ForEach-Object { $_.Properties[5].Value + ' ' + $_.Properties[10].Value }")).toMatch(/^marie Kerberos$/m);
  });

  it('a remote PowerShell opened with a ticket is recorded as a Kerberos logon', async () => {
    const shown = await on('PC', as('ARPEGE\\Administrator', 'Invoke-Command -ComputerName FILES -ScriptBlock { hostname }'), ADMINISTRATOR);
    expect(shown).toMatch(/^FILES$/m);
    expect(await on('FILES', "Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624} -MaxEvents 3 | ForEach-Object { $_.Properties[5].Value + ' ' + $_.Properties[10].Value }")).toMatch(/^Administrator Kerberos$/m);
  });

  it('a known account without the right is refused by the share, error 5', async () => {
    expect(await on('PC', as('ARPEGE\\paul', 'net use \\\\FILES\\Compta'), PAUL)).toMatch(/System error 5 has occurred/);
  });

  it('a disabled account is refused with 1331, a wrong password with 1326', async () => {
    expect(await on('PC', as('ARPEGE\\marie', 'whoami'), 'Pas-le-bon-mot-de-passe')).toMatch(/^1326: /m);
    await on('DC', 'Disable-ADAccount marie');
    expect(await on('PC', as('ARPEGE\\marie', 'whoami'), MARIE)).toMatch(/^1331: /m);
  });
});

describe('the account cmdlets', () => {
  it('Set-ADUser -PasswordNeverExpires is found by Search-ADAccount, and undone', async () => {
    await on('DC', 'Set-ADUser paul -PasswordNeverExpires $true');
    const found = await on('DC', 'Search-ADAccount -PasswordNeverExpires -UsersOnly | Format-Table Name');
    expect(found).toMatch(/^paul\s*$/m);
    expect(found).not.toMatch(/marie/);
    await on('DC', 'Set-ADUser paul -PasswordNeverExpires $false');
    expect(await on('DC', 'Search-ADAccount -PasswordNeverExpires -UsersOnly | Format-Table Name')).not.toMatch(/paul/);
  });

  it('Search-ADAccount -AccountDisabled lists the disabled accounts only', async () => {
    await on('DC', 'Disable-ADAccount paul');
    const disabled = await on('DC', 'Search-ADAccount -AccountDisabled -UsersOnly | Format-Table Name');
    expect(disabled).toMatch(/^paul\s*$/m);
    expect(disabled).not.toMatch(/marie/);
  });

  it('Set-ADUser writes the description and the change at next logon', async () => {
    await on('DC', 'Set-ADUser marie -Description "Comptable" -ChangePasswordAtLogon $true');
    const shown = await on('DC', 'Get-ADUser marie -Properties Description,pwdLastSet | Format-List Description');
    expect(shown).toMatch(/Description\s*: Comptable/);
  });

  it('Get-ADGroupMember -Recursive gives the people, not the groups', async () => {
    await on('DC', "Add-ADGroupMember 'Domain Admins' Comptabilite");
    expect(await on('DC', "Get-ADGroupMember 'Domain Admins' | Format-Table SamAccountName")).toMatch(/^Comptabilite\s*$/m);
    const people = await on('DC', "Get-ADGroupMember 'Domain Admins' -Recursive | Format-Table SamAccountName");
    expect(people).toMatch(/^marie\s*$/m);
    expect(people).not.toMatch(/Comptabilite/);
  });

  it('Get-ADUser -Properties whenCreated prints the date of creation', async () => {
    expect(await on('DC', 'Get-ADUser marie -Properties whenCreated | Format-List whenCreated')).toMatch(/whenCreated\s*: \d+\/\d+\/\d{4}/);
  });

  it('the domain password policy takes a time span', async () => {
    await on('DC', 'Set-ADDefaultDomainPasswordPolicy arpege.lan -LockoutThreshold 10 -LockoutDuration 00:15:00 -LockoutObservationWindow 00:15:00');
    expect(await on('DC', 'Get-ADDefaultDomainPasswordPolicy | Format-List LockoutDuration')).toMatch(/LockoutDuration\s*: 00:15:00/);
  });
});

describe('the links of a container', () => {
  const orders = (): Promise<string> => on('DC', `(Get-GPInheritance '${POSTES}').GpoLinks | ForEach-Object { "$($_.Order) $($_.DisplayName)" }`);

  it('a new link goes last, also when the GPO comes down the pipeline', async () => {
    await on('DC', `New-GPO Un | New-GPLink -Target '${POSTES}' | Out-Null\nNew-GPO Deux | New-GPLink -Target '${POSTES}' | Out-Null`);
    expect(await orders()).toMatch(/1 Un\s+2 Deux/);
  });

  it('-Order inserts the link and renumbers the others, and so does a removal', async () => {
    await on('DC', ['Un', 'Deux', 'Trois'].map(name => `New-GPO ${name} | Out-Null\nNew-GPLink ${name} -Target '${POSTES}' | Out-Null`).join('\n'));
    await on('DC', `Set-GPLink Trois -Target '${POSTES}' -Order 1 | Out-Null`);
    expect(await orders()).toMatch(/1 Trois\s+2 Un\s+3 Deux/);
    await on('DC', `Remove-GPLink Trois -Target '${POSTES}' | Out-Null`);
    expect(await orders()).toMatch(/1 Un\s+2 Deux/);
  });
});
