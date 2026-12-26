/**
 * Probe — `gpresult /r` lists the security groups of the computer and of the user, and the policies that were filtered out.
 *
 * Measured before the change: neither section existed, and a policy that sets nothing for the computer was announced as
 * applied to it.
 *
 * Authority: a complete capture of the report on Windows 10 1809, posted as text on lists.samba.org (April 2019,
 * message 222570): the titles, their underlines, `Filtering:  Not Applied (Empty)`, the Local Group Policy entry, the
 * names without their domain, `This Organization` and the integrity label at the end. The Microsoft page of gpresult
 * shows no output. The other reasons (security, WMI, disabled link) are not written: this directory has no security
 * nor WMI filter on a policy, and no text capture of the disabled link was found.
 *
 * Discrimination (deduced from these measurements, not rerun on the base): 5 of the 6 cases fail before the change; the last one, the witness, passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { gpo, joinIn, lab, POSTES, resetGpoWorld, run, type Lab } from './gpoLab';

const FILTERED = '    The following GPOs were not applied because they were filtered out\n    -------------------------------------------------------------------\n';
const COMPUTER_GROUPS = '    The computer is a part of the following security groups\n    -------------------------------------------------------\n';
const USER_GROUPS = '    The user is a part of the following security groups\n    ---------------------------------------------------\n';

function listAfter(report: string, title: string): string[] {
  const start = report.indexOf(title);
  if (start < 0) return [];
  return report.slice(start + title.length).split('\n\n')[0].split('\n').map((line) => line.trim());
}

describe('gpresult /r: security groups and filtered policies', () => {
  let l: Lab;

  beforeEach(async () => {
    resetGpoWorld();
    l = await lab();
    await gpo(l.dc, 'PostesGpo', POSTES, 'on');
    await gpo(l.dc, 'VideGpo', POSTES);
    await joinIn(l, POSTES);
    await l.client.executeCmdCommand('gpupdate /force');
  });

  it('files a policy that sets nothing under the filtered ones', async () => {
    const report = await l.client.executeCmdCommand('gpresult /r /scope computer');
    const applied = report.slice(report.indexOf('Applied Group Policy Objects'), report.indexOf('The following GPOs'));
    expect(applied).toContain('PostesGpo');
    expect(applied).not.toContain('VideGpo');
    expect(report).toContain(`${FILTERED}        Local Group Policy\n            Filtering:  Not Applied (Empty)\n\n        VideGpo\n            Filtering:  Not Applied (Empty)\n\n${COMPUTER_GROUPS}`);
  });

  it('files a policy of the computer under the filtered ones of the user', async () => {
    await run(l.dc, 'New-ADUser -Name marie -SamAccountName marie -AccountPassword (ConvertTo-SecureString "Azerty-2026!" -AsPlainText -Force) -Enabled $true');
    expect(l.client.logonDomain('CORP\\marie', 'Azerty-2026!').ok).toBe(true);
    await l.client.executeCmdCommand('gpupdate /force');
    const report = await l.client.executeCmdCommand('gpresult /r /scope user');
    expect(report).toContain('        Default Domain Policy\n            Filtering:  Not Applied (Empty)');
    expect(listAfter(report, USER_GROUPS)[0]).toBe('Domain Users');
    expect(listAfter(report, USER_GROUPS)).toContain('NT AUTHORITY\\Authenticated Users');
    expect(listAfter(report, USER_GROUPS).at(-1)).toBe('Medium Mandatory Level');
  });

  it('gives the groups the computer account has in the directory', async () => {
    await run(l.dc, 'New-ADGroup -Name PostesPilotes -GroupScope Global');
    await run(l.dc, 'Add-ADGroupMember -Identity PostesPilotes -Members PC01$');
    await l.client.executeCmdCommand('gpupdate /force');
    const groups = listAfter(await l.client.executeCmdCommand('gpresult /r'), COMPUTER_GROUPS);
    expect(groups[0]).toBe('Domain Computers');
    expect(groups).toEqual(expect.arrayContaining(['PostesPilotes', 'NT AUTHORITY\\NETWORK', 'This Organization']));
  });

  it('names Domain Controllers on a controller', async () => {
    await l.dc.executeCmdCommand('gpupdate /force');
    expect(listAfter(await l.dc.executeCmdCommand('gpresult /r'), COMPUTER_GROUPS)[0]).toBe('Domain Controllers');
  });

  it('gives the user the groups whoami gives', async () => {
    const reported = listAfter(await l.dc.executeCmdCommand('gpresult /r'), USER_GROUPS);
    const token = await l.dc.executeCmdCommand('whoami /groups');
    expect(reported.length).toBeGreaterThan(5);
    for (const name of reported) expect(token).toContain(name);
  });

  it('keeps the applied policies in their section (witness)', async () => {
    expect(await l.client.executeCmdCommand('gpresult /r')).toMatch(/Applied Group Policy Objects\n {4}-+\n {8}PostesGpo\n/);
  });
});
