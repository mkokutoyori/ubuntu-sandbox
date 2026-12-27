/**
 * A GPO linked to a container is not applied by everyone. Measured before the
 * fix: Set-GPPermission, Get-GPPermission and New-ADObject did not exist,
 * GpoStatus was always AllSettingsEnabled and WmiFilter always empty, so every
 * linked GPO applied to every machine and user below the link.
 *
 * Authorities: MS-GPOL 3.2.5.1.5 to 3.2.5.1.7 (flags, access check on the
 * Apply-Group-Policy right, WMI filter), the AD schema page of
 * groupPolicyContainer (default descriptor), learn.microsoft.com pages of
 * Get/Set-GPPermission, Get/Set-GPInheritance, New-ADObject; gpresult lines
 * « Denied (Security) » (lists.samba.org message 222570), « Denied (WMI
 * Filter) » (experts-exchange question 26523851), « Not Applied (Unknown
 * Reason) » (racknotes.pro). No capture was found for a GPO whose settings are
 * disabled: it does not apply and gpresult does not name it.
 *
 * Discrimination (production files checked out before the fix): 12 cases of 13
 * fall. The witness passes either way, a disabled link was already honoured.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { withPoliciesNamedByGuid } from '@/network/devices/windows/server/ad/adGpo';
import { applied, gpo, joinIn, lab, policyValue, resetGpoWorld, run, POSTES, ROOT, type Lab } from './gpoLab';

const FILTER_ID = '{11111111-2222-3333-4444-555555555555}';
const VALUE = /Mode\s+REG_SZ\s+postes/;
const PASSWORD = 'Lune-2026-ok';

async function domainLab(): Promise<Lab> {
  const l = await lab();
  await joinIn(l, POSTES);
  await gpo(l.dc, 'Postes', POSTES, 'postes');
  return l;
}

async function filterOn(l: Lab, query: string): Promise<void> {
  await run(l.dc, `New-ADObject -Name '${FILTER_ID}' -Type msWMI-Som -Path 'CN=SOM,CN=WMIPolicy,CN=System,${ROOT}' `
    + `-OtherAttributes @{'msWMI-Name'='Filtre postes';'msWMI-ID'='${FILTER_ID}';'msWMI-Parm2'='1;3;10;${query.length};WQL;root\\CIMv2;${query};'}`);
  await run(l.dc, `Set-ADObject -Identity "CN={$((Get-GPO Postes).Id)},CN=Policies,CN=System,${ROOT}" -Replace @{gPCWQLFilter='[corp.lab;${FILTER_ID};0]'}`);
}

async function userGpo(l: Lab): Promise<void> {
  await run(l.dc, 'New-ADGroup -Name Compta -SamAccountName Compta -GroupScope Global');
  for (const sam of ['claire', 'denis']) {
    await run(l.dc, `New-ADUser -Name ${sam} -SamAccountName ${sam} -AccountPassword (ConvertTo-SecureString '${PASSWORD}' -AsPlainText -Force) -Enabled $true`);
  }
  await run(l.dc, 'Add-ADGroupMember -Identity Compta -Members claire');
  await run(l.dc, 'New-GPO -Name Bureau');
  await run(l.dc, 'Set-GPRegistryValue -Name Bureau -Key "HKCU\\SOFTWARE\\Policies\\Lab" -ValueName Mode -Type String -Value "bureau"');
  await run(l.dc, `New-GPLink -Name Bureau -Target "${ROOT}"`);
}

async function userReport(l: Lab, sam: string): Promise<string> {
  l.client.logonDomain(`CORP\\${sam}`, PASSWORD);
  const report = await applied(l.client);
  return report.slice(report.indexOf('USER SETTINGS'));
}

const appliedList = (report: string): string => report.slice(report.indexOf('Applied Group Policy Objects'), report.indexOf('The following GPOs'));

describe('GPO filtering', () => {
  beforeEach(resetGpoWorld);

  it('witness: a linked GPO applies, a disabled link does not', async () => {
    const l = await domainLab();
    expect(await applied(l.client)).toMatch(/Applied Group Policy Objects\n\s*-+\n\s+Postes/);
    expect(await policyValue(l.client)).toMatch(VALUE);
    await run(l.dc, `Set-GPLink -Name Postes -Target "${POSTES}" -LinkEnabled No`);
    expect(appliedList(await applied(l.client))).not.toContain('Postes');
  });

  it('GpoStatus decides which half of the GPO applies', async () => {
    const l = await domainLab();
    expect(await run(l.dc, '$g = Get-GPO Postes; $g.gpostatus = "ComputerSettingsDisabled"; (Get-GPO Postes).GpoStatus')).toBe('ComputerSettingsDisabled');
    expect(await applied(l.client)).not.toMatch(/^ +Postes$/m);
    expect(await policyValue(l.client)).not.toMatch(VALUE);
    await run(l.dc, '$g = Get-GPO Postes; $g.GpoStatus = "UserSettingsDisabled"');
    expect(appliedList(await applied(l.client))).toContain('Postes');
    expect(await run(l.dc, '$g = Get-GPO Postes; $g.GpoStatus = "Zorglub"')).toMatch(/Exception setting "GpoStatus": .*Microsoft\.GroupPolicy\.GpoStatus/);
  });

  it('a computer without the Apply right is denied, and one group is enough to give it back', async () => {
    const l = await domainLab();
    await run(l.dc, 'Set-GPPermission -Name Postes -TargetName "Authenticated Users" -TargetType Group -PermissionLevel GpoRead -Replace');
    expect(await applied(l.client)).toContain('        Postes\n            Filtering:  Denied (Security)');
    expect(await policyValue(l.client)).not.toMatch(VALUE);
    await run(l.dc, 'Set-GPPermission -Name Postes -TargetName "Domain Computers" -TargetType Group -PermissionLevel GpoApply');
    expect(appliedList(await applied(l.client))).toContain('Postes');
    expect(await policyValue(l.client)).toMatch(VALUE);
  });

  it('a Deny entry on the Apply right wins over the Allow of Authenticated Users', async () => {
    const l = await domainLab();
    await run(l.dc, `$dn = "CN={$((Get-GPO Postes).Id)},CN=Policies,CN=System,${ROOT}"; `
      + "Set-ADObject -Identity $dn -Replace @{nTSecurityDescriptor='D:P(OD;CI;CR;edacfd8f-ffb3-11d1-b41d-00a0c968f939;;AU)(A;CI;RPLCLORC;;;AU)(OA;CI;CR;edacfd8f-ffb3-11d1-b41d-00a0c968f939;;AU)'}");
    expect(await applied(l.client)).toContain('        Postes\n            Filtering:  Denied (Security)');
  });

  it('the user half follows the groups of the user who logs on', async () => {
    const l = await domainLab();
    await userGpo(l);
    expect(appliedList(await userReport(l, 'denis'))).toContain('Bureau');
    await run(l.dc, 'Set-GPPermission -Name Bureau -TargetName "Authenticated Users" -TargetType Group -PermissionLevel GpoRead -Replace');
    await run(l.dc, 'Set-GPPermission -Name Bureau -TargetName Compta -TargetType Group -PermissionLevel GpoApply');
    expect(await userReport(l, 'denis')).toContain('        Bureau\n            Filtering:  Denied (Security)');
    expect(appliedList(await userReport(l, 'claire'))).toContain('Bureau');
  });

  it('a user GPO that the computer cannot read is not applied (MS16-072)', async () => {
    const l = await domainLab();
    await userGpo(l);
    await run(l.dc, 'Set-GPPermission -Name Bureau -TargetName "Authenticated Users" -TargetType Group -PermissionLevel None -Replace');
    await run(l.dc, 'Set-GPPermission -Name Bureau -TargetName Compta -TargetType Group -PermissionLevel GpoApply');
    expect(await userReport(l, 'claire')).toContain('        Bureau\n            Filtering:  Not Applied (Unknown Reason)');
    await run(l.dc, 'Set-GPPermission -Name Bureau -TargetName "Domain Computers" -TargetType Group -PermissionLevel GpoRead');
    expect(appliedList(await userReport(l, 'claire'))).toContain('Bureau');
  });

  it('a WMI filter whose query returns nothing denies the GPO and is named', async () => {
    const l = await domainLab();
    await filterOn(l, 'Select * from Win32_OperatingSystem where ProductType <> 1');
    expect(await run(l.dc, 'Get-GPO Postes')).toMatch(/^WmiFilter\s+: Filtre postes$/m);
    expect(await applied(l.client)).toContain('        Postes\n            Filtering:  Denied (WMI Filter)\n            WMI Filter:  Filtre postes');
    expect(await policyValue(l.client)).not.toMatch(VALUE);
    await run(l.dc, '$g = Get-GPO Postes; $g.WmiFilter = $null');
    expect(appliedList(await applied(l.client))).toContain('Postes');
  });

  it('a WMI filter whose query matches lets the GPO through', async () => {
    const l = await domainLab();
    await filterOn(l, 'Select * from Win32_OperatingSystem where ProductType = 1');
    expect(await run(l.dc, '(Get-GPO Postes).WmiFilter.Name')).toBe('Filtre postes');
    expect(appliedList(await applied(l.client))).toContain('Postes');
  });

  it('Get-GPPermission shows the default descriptor in the layout of its page', async () => {
    const l = await lab();
    await run(l.dc, 'New-GPO Essai');
    expect((await run(l.dc, 'Get-GPPermission -Name Essai -All')).trim()).toBe([
      ['Authenticated Users', 'WellKnownGroup', 'GpoApply'], ['Domain Admins', 'Group', 'GpoEditDeleteModifySecurity'],
      ['Enterprise Admins', 'Group', 'GpoEditDeleteModifySecurity'], ['ENTERPRISE DOMAIN CONTROLLERS', 'WellKnownGroup', 'GpoRead'],
      ['SYSTEM', 'WellKnownGroup', 'GpoEditDeleteModifySecurity'],
    ].map(([trustee, type, permission]) => `Trustee     : ${trustee}\nTrusteeType : ${type}\nPermission  : ${permission}\nInherited   : False`).join('\n\n'));
  });

  it('without -Replace a higher level is kept, with it the level is written', async () => {
    const l = await lab();
    await run(l.dc, 'New-GPO Essai');
    const level = (): Promise<string> => run(l.dc, '(Get-GPPermission -Name Essai -TargetName "Domain Admins" -TargetType Group).Permission');
    expect(await run(l.dc, 'Set-GPPermission -Name Essai -TargetName "Domain Admins" -TargetType Group -PermissionLevel GpoRead')).toMatch(/^DisplayName\s+: Essai$/m);
    expect(await level()).toBe('GpoEditDeleteModifySecurity');
    await run(l.dc, 'Get-GPO Essai | Set-GPPermission -TargetName "Domain Admins" -TargetType Group -PermissionLevel GpoEdit -Replace');
    expect(await level()).toBe('GpoEdit');
    expect(await run(l.dc, 'Set-GPPermission -Name Essai -TargetName "Domain Admins" -TargetType Group -PermissionLevel Total')).toMatch(/PermissionLevel.*GPPermissionType/s);
  });

  it('Get-GPInheritance separates the links of the container from those that apply', async () => {
    const l = await lab();
    await gpo(l.dc, 'Base', ROOT);
    await gpo(l.dc, 'Imposee', ROOT, undefined, '-Enforced Yes');
    await gpo(l.dc, 'Postes', POSTES);
    await gpo(l.dc, 'Coupee', POSTES, undefined, '-LinkEnabled No');
    const view = (blocked: string, inherited: string): string => [
      'Name                  : Postes', 'ContainerType         : OU', `Path                  : ${POSTES}`, `GpoInheritanceBlocked : ${blocked}`,
      'GpoLinks              : {Postes, Coupee}', `InheritedGpoLinks     : {${inherited}}`,
    ].join('\n');
    expect((await run(l.dc, `Get-GPInheritance -Target "${POSTES}"`)).trim()).toBe(view('No', 'Imposee, Postes, Default Domain Policy, Base'));
    expect((await run(l.dc, `Set-GPInheritance -Target "${POSTES}" -IsBlocked Yes`)).trim()).toBe(view('Yes', 'Imposee, Postes'));
  });

  it('the directory names a GPO by its GUID, so a rename leaves the links alone', async () => {
    const l = await domainLab();
    const id = await run(l.dc, '(Get-GPO Postes).Id');
    expect(await run(l.dc, `(Get-ADObject -Identity "CN={${id}},CN=Policies,CN=System,${ROOT}").ObjectClass`)).toBe('groupPolicyContainer');
    await run(l.dc, 'Rename-GPO -Name Postes -TargetName Ateliers');
    expect(await run(l.dc, `(Get-GPO -Guid ${id}).DisplayName`)).toBe('Ateliers');
    expect(appliedList(await applied(l.client))).toContain('Ateliers');
  });

  it('a topology saved when GPOs were named by their display name reopens with its links', () => {
    const guid = '45693fdd-d1ab-4190-b9a5-ef870cebbfea';
    const old = 'CN=Postes,CN=Policies,CN=System,DC=corp,DC=lab';
    const [policy, unit] = withPoliciesNamedByGuid([
      { dn: old, attributes: { objectclass: ['groupPolicyContainer'], objectguid: [guid], cn: ['Postes'], displayname: ['Postes'] } },
      { dn: 'OU=Postes,DC=corp,DC=lab', attributes: { gplink: [`${old};linkEnabled=1;enforced=0;order=1`] } },
    ]);
    expect(policy.dn).toBe(`CN={${guid}},CN=Policies,CN=System,DC=corp,DC=lab`);
    expect(policy.attributes.displayname).toEqual(['Postes']);
    expect(unit.attributes.gplink).toEqual([`${policy.dn};linkEnabled=1;enforced=0;order=1`]);
  });
});
