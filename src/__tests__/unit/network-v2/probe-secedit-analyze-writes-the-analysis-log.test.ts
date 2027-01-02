/*
 * `secedit /analyze` answered with the syntax. It now compares the stored
 * template with the machine and appends the analysis log.
 *
 * Texts: string table of scesrv.dll (Windows 10,
 * windows10dll.nirsoft.net/scesrv_dll.html). Order of the lines, tabs, dashes
 * and date line: the logs published at geekstogo.com (topic 96249, Windows XP)
 * and adaptivedefiance.wordpress.com/2011/12/20/system-database/ (Windows 7).
 * A setting that matches writes no line of its own in both. Options: Microsoft
 * Learn, windows-commands/secedit-analyze. The sections the engine does not
 * hold (groups, registry keys, files, services, registry values) are left out
 * of the log.
 *
 * DISCRIMINATION: on the code of d1db45531, 6 of 7 cases fall; the one that
 * passes on both sides is the witness of /validate, whose answer is still
 * without a source.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';

beforeEach(() => { resetCounters(); });

type Shell = (line: string) => Promise<string>;

function shellOf(device: WindowsServer): Shell {
  device.setCurrentUser('Administrator');
  const { subShell } = PowerShellSubShell.create(device);
  return async (line) => (await subShell.processLine(line)).output.join('\n').trim();
}

const template = (...lines: string[]): string =>
  `Set-Content -Path C:\\t.inf -Value ${['[Unicode]', 'Unicode=yes', ...lines, '[Version]', 'signature="$CHICAGO$"', 'Revision=1'].map(l => `'${l}'`).join(',')}`;

const DEFAULT_LOG = 'C:\\Windows\\security\\logs\\scesrv.log';

async function analyzed(...lines: string[]): Promise<{ ps: Shell; screen: string; log: string[] }> {
  const ps = shellOf(new WindowsServer('SRV'));
  await ps(template(...lines));
  const screen = await ps('secedit /analyze /db C:\\d.sdb /cfg C:\\t.inf');
  return { ps, screen, log: (await ps(`Get-Content ${DEFAULT_LOG}`)).split('\n') };
}

describe('secedit /analyze', () => {
  it('announces the end of the task and frames the log like scesrv', async () => {
    const { screen, log } = await analyzed('[System Access]', 'MinimumPasswordLength = 14');
    expect(screen.split('\n')).toEqual([
      'The task has completed successfully.', 'See log %windir%\\security\\logs\\scesrv.log for detail info.',
    ]);
    expect(log[0]).toBe('-'.repeat(43));
    expect(log[1]).toMatch(/^\w+day, \w+ \d+, \d{4} \d+:\d\d:\d\d [AP]M$/);
    expect(log.slice(2, 6)).toEqual([
      '----Analysis engine was initialized successfully.----', '----Reading Configuration Info...', '----Analyze User Rights...',
      '\tAnalyze SeNetworkLogonRight.',
    ]);
    expect(log.at(-1)).toBe('----Un-initialize analysis engine...');
  });

  it('a value that differs is a mismatch, an equal one writes nothing, an absent one is not configured', async () => {
    const { log } = await analyzed('[System Access]', 'MinimumPasswordLength = 14', 'NewGuestName = "Guest"');
    const from = log.indexOf('----Analyze Security Policy...');
    const until = log.indexOf('\tAnalyze password information.');
    expect(log.slice(from + 1, until)).toEqual([
      'Mismatch       - MinimumPasswordLength.', 'Not Configured - PasswordHistorySize.', 'Not Configured - MaximumPasswordAge.',
      'Not Configured - MinimumPasswordAge.', 'Not Configured - PasswordComplexity.', 'Not Configured - RequireLogonToChangePassword.',
      'Not Configured - ClearTextPassword.',
    ]);
    expect(log.some((line) => line.includes('NewGuestName'))).toBe(false);
    expect(log).toContain('Not Configured - NewAdministratorName.');
  });

  it('once the template is configured the mismatch is gone', async () => {
    const { ps, log } = await analyzed('[System Access]', 'MinimumPasswordLength = 14');
    expect(log).toContain('Mismatch       - MinimumPasswordLength.');
    await ps('secedit /configure /db C:\\d.sdb');
    await ps(`Remove-Item ${DEFAULT_LOG}`);
    await ps('secedit /analyze /db C:\\d.sdb');
    expect(await ps(`Get-Content ${DEFAULT_LOG}`)).not.toContain('MinimumPasswordLength');
  });

  it('rights are compared by their holders, whatever the order and the spelling', async () => {
    const { log } = await analyzed('[Privilege Rights]', 'SeRestorePrivilege = *S-1-5-32-551,*S-1-5-32-544',
      'SeTakeOwnershipPrivilege = Administrators', 'SeShutdownPrivilege = *S-1-5-32-544');
    const after = (right: string): string => log[log.indexOf(`\tAnalyze ${right}.`) + 1];
    expect(after('SeRestorePrivilege')).toBe('\tAnalyze SeShutdownPrivilege.');
    expect(after('SeShutdownPrivilege')).toBe('Mismatch       - SeShutdownPrivilege.');
    expect(after('SeTakeOwnershipPrivilege')).toBe('\tAnalyze SeDenyNetworkLogonRight.');
    expect(after('SeDebugPrivilege')).toBe('Not Configured - SeDebugPrivilege.');
  });

  it('/log names the file on the screen and a second run is added after the first', async () => {
    const { ps } = await analyzed('[System Access]', 'MinimumPasswordLength = 14');
    expect(await ps('secedit /analyze /db C:\\d.sdb /log C:\\ana.log')).toContain('See log C:\\ana.log for detail info.');
    expect(await ps('secedit /analyze /db C:\\d.sdb /log C:\\ana.log /quiet')).toBe('');
    expect(await ps("(Get-Content C:\\ana.log | Select-String 'Analysis engine was initialized').Count")).toBe('2');
  });

  it('a database that does not exist and a standard user are refused', async () => {
    const server = new WindowsServer('SRV');
    const ps = shellOf(server);
    expect(await ps('secedit /analyze /db C:\\none.sdb')).toContain('The system cannot find the file specified.');
    await ps('net user marie Trois-cafes-sans-sucre! /add');
    server.setCurrentUser('marie');
    expect(await server.executeCommand('secedit /analyze /db C:\\none.sdb')).toContain('Access is denied.');
  });

  it('/overwrite without /cfg, and /validate, print the syntax', async () => {
    const ps = shellOf(new WindowsServer('SRV'));
    expect(await ps('secedit /analyze /db C:\\d.sdb /overwrite')).toContain('secedit /analyze /db <database file name>');
    expect(await ps('secedit /validate C:\\t.inf')).toContain('secedit /validate <configuration file name>');
  });
});
