/**
 * Probe: the security descriptor of an event channel (channelAccess, the SDDL `wevtutil gl` prints) decides who may read the channel.
 *
 * References (rule 8): the Security channel's descriptor O:BAG:SYD:(A;;0xf0005;;;SY)(A;;0x5;;;BA)(A;;0x1;;;S-1-5-32-573) grants read (0x1) to SYSTEM,
 * Builtin Administrators and Event Log Readers only; the SDDL aliases and the well-known SIDs come from learn.microsoft.com (secauthz/sid-strings and
 * "Understand security identifiers"). PowerShell 7.6 GetEventCommand.cs: -ListLog catches UnauthorizedAccessException and writes LogInfoNoAccess,
 * "Access denied for log: '{0}'." (GetEventResources.resx); reading events opens an EventLogReader, whose access denial is .NET's
 * UnauthorizedAccessException, "Attempted to perform an unauthorized operation.". The wevtutil wordings "Failed to read events. Access is denied.",
 * "Failed to export log X. Access is denied." and "Failed to clear log X. Access is denied." follow the "Failed to <action>. <Win32 message>" form of
 * the tool's other refusals; no capture of them was reachable (recorded in TODO.md). Clearing needs 0x4, which the Security descriptor grants to SYSTEM
 * and Administrators only.
 *
 * Measured before the change: the descriptor was stored, printed by `wevtutil gl` and changed by `wevtutil sl /ca:`, and never read: the standard
 * account User read the Security log with Get-WinEvent and wevtutil, exported it and cleared it, and a descriptor that denied everyone left the channel
 * readable (rule 6).
 *
 * Discrimination (git stash push -- src/network src/powershell): 6 of 9 cases fall on the base. Three pass either way: the WITNESS that the Administrator
 * reads the Security log, the WITNESS that the standard user reads the System log (IU is granted read), and the member of Event Log Readers who reads
 * the Security log (non-regression).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

let pc: WindowsPC;
let ps: (line: string) => Promise<string>;

beforeEach(() => {
  pc = new WindowsPC('windows-pc', 'PC1', 0, 0);
  const shell = PowerShellSubShell.create(pc).subShell;
  ps = async (line) => (await shell.processLine(line)).output.join('\n').trim();
});

const asAdministrator = <T>(action: () => Promise<T>): Promise<T> => {
  pc.setCurrentUser('Administrator');
  return action().finally(() => pc.setCurrentUser('User'));
};

describe('reading the Security log', () => {
  it('WITNESS: the Administrator reads it', async () => {
    pc.setCurrentUser('Administrator');
    expect(await ps('(Get-WinEvent -LogName Security -MaxEvents 1).LogName')).toBe('Security');
  });

  it('a standard user is refused by Get-WinEvent in the words of .NET', async () => {
    expect(await ps('Get-WinEvent -LogName Security -MaxEvents 1')).toBe('Get-WinEvent: Attempted to perform an unauthorized operation.');
  });

  it('a standard user is refused by wevtutil qe', async () => {
    expect(await pc.executeCommand('wevtutil qe Security /c:1 /f:text')).toBe('Failed to read events. Access is denied.');
  });

  it('a standard user listing the Security log is told access is denied, and still gets the logs that account may read', async () => {
    const out = await ps('Get-WinEvent -ListLog System,Security');
    expect(out).toContain("Get-WinEvent: Access denied for log: 'Security'.");
    expect(out).toMatch(/^Circular\s+\d+\s+\d+ System\s*$/m);
  });

  it('a standard user can neither export nor clear it', async () => {
    expect(await pc.executeCommand('wevtutil epl Security C:\\security.evtx')).toBe('Failed to export log Security. Access is denied.');
    expect(await pc.executeCommand('wevtutil cl Security')).toBe('Failed to clear log Security. Access is denied.');
    pc.setCurrentUser('Administrator');
    expect(Number(await ps('(Get-WinEvent -LogName Security | Measure-Object).Count'))).toBeGreaterThan(0);
  });

  it('a member of Event Log Readers reads it', async () => {
    await asAdministrator(() => pc.executeCommand('net localgroup "Event Log Readers" User /add'));
    expect(await ps('(Get-WinEvent -LogName Security -MaxEvents 1).LogName')).toBe('Security');
  });
});

describe('a descriptor the operator writes', () => {
  it('WITNESS: a standard user reads the System log under its default descriptor', async () => {
    expect(await ps('(Get-WinEvent -LogName System -MaxEvents 1).LogName')).toBe('System');
  });

  it('a descriptor that grants read to Administrators only shuts the standard user out', async () => {
    await asAdministrator(() => pc.executeCommand('wevtutil sl System /ca:O:BAG:SYD:(A;;0x7;;;BA)'));
    expect(await ps('Get-WinEvent -LogName System -MaxEvents 1')).toBe('Get-WinEvent: Attempted to perform an unauthorized operation.');
    expect(await asAdministrator(() => ps('(Get-WinEvent -LogName System -MaxEvents 1).LogName'))).toBe('System');
  });

  it('a deny entry placed first wins over the allow entry that follows it', async () => {
    await asAdministrator(() => pc.executeCommand('wevtutil sl System /ca:O:BAG:SYD:(D;;0x1;;;IU)(A;;0x1;;;IU)(A;;0x7;;;BA)'));
    expect(await pc.executeCommand('wevtutil qe System /c:1 /f:text')).toBe('Failed to read events. Access is denied.');
  });
});
