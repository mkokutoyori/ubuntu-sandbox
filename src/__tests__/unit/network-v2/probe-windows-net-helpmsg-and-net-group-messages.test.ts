/**
 * NET HELPMSG <n> and the messages of NET GROUP. Source: Microsoft Learn, "Network Management Error Codes" (learn.microsoft.com/en-us/windows/win32/netmgmt/network-management-error-codes),
 * which gives NERR 2220 "The group name could not be found.", 2221 "The user name could not be found.", 2223 "The group already exists.", 2236 "The user already belongs to this group."
 * and 2237 "The user does not belong to this group."; the page has no entry for 3515, whose text ("This command can be used only on a Windows Domain Controller.") stays as the
 * simulator already printed it and is not sourced. The Win32 texts of 5, 53, 67, 85, 1219, 1225, 1326, 1355, 1909 and 6118 are the ones the simulator's own `System error` lines already carry.
 * Measured before the change: `net helpmsg <n>` answered the syntax text for every number, `net group nosuch` on a domain controller printed "The specified group does not exist." under
 * NET HELPMSG 2220 where Microsoft's text for 2220 is "The group name could not be found.", and the same message was written in three files. 4 of the 7 cases fall (git stash);
 * the unknown number now answers Microsoft's line "<n> is not a valid Windows network message number." (devblogs.microsoft.com/oldnewthing/20170919-00, Raymond Chen; that case falls before the change too, so 5 of 7 fall); the two that pass either way are `net helpmsg` with no number (the old fallback also named NET HELPMSG) and the
 * existing-group / missing-user messages that already matched Microsoft's text.
 * The whole NERR table 2102-2719 (NerrMessages.ts, 316 rows) is imported from the same page; the three codes above fall before the change (unknown-number answer). The Win32 system error table (Win32Messages.ts, pages System Error Codes 0-15999 of Microsoft Learn) is imported minus the messages with %N insertions, which net helpmsg refuses (Raymond Chen's example 34); where Win32 and NERR share a number, NERR wins. 3515 is given by a third-party lookup (system32.eventsentry.com) with the same text; no Microsoft page carries it.
 */
import { describe, it, expect } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

function pwsh(dev: WindowsServer) {
  const ps = PowerShellSubShell.create(dev as never).subShell;
  return async (line: string) => (await ps.processLine(line)).output.join('\n').trim();
}

async function domainController() {
  const dc = new WindowsServer('DC01');
  dc.powerOn();
  const run = pwsh(dc);
  await run('Install-WindowsFeature -Name AD-Domain-Services -IncludeManagementTools');
  await run('Install-ADDSForest -DomainName corp.local -SafeModeAdministratorPassword (ConvertTo-SecureString "P@ssw0rd123!" -AsPlainText -Force) -Force');
  await run('New-ADUser -Name Victime -SamAccountName Victime -AccountPassword (ConvertTo-SecureString "Bon-Passw0rd!" -AsPlainText -Force) -Enabled $true');
  return { dc, net: async (line: string) => String(await dc.executeCommand(line)).trim() };
}

describe('NET HELPMSG and NET GROUP messages', () => {
  it('WITNESS: a number outside the table is not a valid message number', async () => {
    const { net } = await domainController();
    expect(await net('net helpmsg 99999')).toBe('99999 is not a valid Windows network message number.');
  });

  it('net helpmsg prints the Microsoft text of each NERR code', async () => {
    const { net } = await domainController();
    expect(await net('net helpmsg 2220')).toBe('The group name could not be found.');
    expect(await net('net helpmsg 2221')).toBe('The user name could not be found.');
    expect(await net('net helpmsg 2223')).toBe('The group already exists.');
    expect(await net('net helpmsg 2236')).toBe('The user already belongs to this group.');
    expect(await net('net helpmsg 2237')).toBe('The user does not belong to this group.');
  });

  it('net helpmsg answers the Win32 texts the simulator prints in its own System error lines', async () => {
    const { net } = await domainController();
    expect(await net('net helpmsg 1326')).toBe('The user name or password is incorrect.');
    expect(await net('net helpmsg 1909')).toBe('The referenced account is currently locked out and may not be logged on to.');
    expect(await net('net helpmsg 5')).toBe('Access is denied.');
  });

  it('net helpmsg with no number prints its syntax', async () => {
    const { net } = await domainController();
    expect(await net('net helpmsg')).toContain('NET HELPMSG');
  });

  it('net group on a missing group uses the Microsoft text of 2220 and names the help number', async () => {
    const { net } = await domainController();
    expect(await net('net group NoSuchGroup /domain')).toBe('The group name could not be found.\n\nMore help is available by typing NET HELPMSG 2220.');
  });

  it('WITNESS: net group /add on an existing group, and a missing user, keep their texts', async () => {
    const { net } = await domainController();
    await net('net group Equipe /add /domain');
    expect(await net('net group Equipe /add /domain')).toBe('The group already exists.\n\nMore help is available by typing NET HELPMSG 2223.');
    expect(await net('net group Equipe Fantome /add /domain')).toBe('The user name could not be found.\n\nMore help is available by typing NET HELPMSG 2221.');
  });

  it('the text under every "More help" line is what net helpmsg prints for that number', async () => {
    const { net } = await domainController();
    const shown = await net('net group NoSuchGroup /domain');
    const code = /NET HELPMSG (\d+)/.exec(shown)![1];
    expect(shown.startsWith(await net(`net helpmsg ${code}`))).toBe(true);
  });
  it('net helpmsg answers the whole Microsoft NERR table, not only the codes the simulator prints', async () => {
    const { net } = await domainController();
    expect(await net('net helpmsg 2202')).toContain('The user name or group name parameter is invalid.');
    expect(await net('net helpmsg 2453')).toContain('Could not find domain controller for this domain.');
    expect(await net('net helpmsg 2719')).toContain('Computer account provisioning blob version is not supported.');
  });
  it('net helpmsg decodes the Win32 system error table, and refuses a message that carries insertions', async () => {
    const { net } = await domainController();
    expect(await net('net helpmsg 2')).toBe('The system cannot find the file specified.');
    expect(await net('net helpmsg 1332')).toBe('No mapping between account names and security IDs was done.');
    expect(await net('net helpmsg 34')).toBe('34 is not a valid Windows network message number.');
  });
});
