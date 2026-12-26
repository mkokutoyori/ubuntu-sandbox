/*
 * 1. `secedit /db` was required and ignored. The database is now a file that
 *    holds the stored configuration: /import fills it, /configure without
 *    /cfg applies it, /export /db reads it, /overwrite replaces it instead
 *    of appending, /generaterollback writes the present values of what a
 *    template would change (MicrosoftDocs/windowsserverdocs,
 *    windows-commands/secedit-*.md). /analyze and /validate stay out: the
 *    text of their log is not in the documentation.
 * 2. SeInteractiveLogonRight and SeDenyInteractiveLogonRight were stored and
 *    read by nothing: they now decide a logon of type 2 (runas), with
 *    system error 1385. A password logon over SSH is of type 8.
 * 3. A cmdlet that names Force, PassThru, Unique... among its parameters
 *    without listing them as switches lost the word typed after them.
 *
 * DISCRIMINATION: read against 7dd90af06, not run on it. Witness, true on
 * both sides: "runas opens a window for an account that holds the right".
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';

beforeEach(() => { resetCounters(); });

type Shell = (line: string) => Promise<string>;

function shellOf(device: WindowsPC): Shell {
  device.setCurrentUser('Administrator');
  const { subShell } = PowerShellSubShell.create(device);
  return async (line) => (await subShell.processLine(line)).output.join('\n').trim();
}

const template = (section: string, ...lines: string[]): string =>
  `Set-Content -Path C:\\t.inf -Value ${['[Unicode]', 'Unicode=yes', `[${section}]`, ...lines, '[Version]', 'signature="$CHICAGO$"', 'Revision=1'].map(l => `'${l}'`).join(',')}`;

const DONE = 'The task has completed successfully.';

describe('the database of secedit', () => {
  it('/import stores, /configure without /cfg applies what is stored', async () => {
    const ps = shellOf(new WindowsServer('windows-server', 'SRV'));
    await ps(template('System Access', 'MinimumPasswordLength = 11'));
    expect(await ps('secedit /import /db C:\\d.sdb /cfg C:\\t.inf')).toContain(DONE);
    expect(await ps('Test-Path C:\\d.sdb')).toBe('True');
    expect(await ps('net accounts')).not.toMatch(/Minimum password length:\s+11/);
    expect(await ps('secedit /configure /db C:\\d.sdb')).toContain(DONE);
    expect(await ps('net accounts')).toMatch(/Minimum password length:\s+11/);
  });

  it('a second template is appended, or replaces with /overwrite', async () => {
    const ps = shellOf(new WindowsServer('windows-server', 'SRV'));
    await ps(template('System Access', 'MinimumPasswordLength = 11'));
    await ps('secedit /import /db C:\\d.sdb /cfg C:\\t.inf');
    await ps(template('System Access', 'PasswordHistorySize = 7'));
    await ps('secedit /import /db C:\\d.sdb /cfg C:\\t.inf');
    await ps('secedit /export /db C:\\d.sdb /cfg C:\\both.inf');
    const both = await ps('Get-Content C:\\both.inf');
    expect(both).toMatch(/minimumpasswordlength = 11/i);
    expect(both).toMatch(/passwordhistorysize = 7/i);
    await ps('secedit /import /db C:\\d.sdb /cfg C:\\t.inf /overwrite');
    await ps('secedit /export /db C:\\d.sdb /cfg C:\\one.inf');
    expect(await ps('Get-Content C:\\one.inf')).not.toMatch(/minimumpasswordlength/i);
  });

  it('a database that does not exist holds nothing to apply', async () => {
    const ps = shellOf(new WindowsServer('windows-server', 'SRV'));
    expect(await ps('secedit /configure /db C:\\none.sdb')).toContain('The system cannot find the file specified.');
  });

  it('/generaterollback writes the values the template would change', async () => {
    const ps = shellOf(new WindowsServer('windows-server', 'SRV'));
    await ps('net accounts /minpwlen:9');
    await ps(template('System Access', 'MinimumPasswordLength = 14'));
    expect(await ps('secedit /generaterollback /db C:\\d.sdb /cfg C:\\t.inf /rbk C:\\back.inf')).toContain(DONE);
    await ps('secedit /configure /db C:\\d.sdb /cfg C:\\t.inf');
    expect(await ps('net accounts')).toMatch(/Minimum password length:\s+14/);
    await ps('secedit /configure /db C:\\r.sdb /cfg C:\\back.inf');
    expect(await ps('net accounts')).toMatch(/Minimum password length:\s+9/);
  });
});

describe('the interactive logon right', () => {
  async function marie(): Promise<{ server: WindowsServer; ps: Shell }> {
    const server = new WindowsServer('windows-server', 'SRV');
    const ps = shellOf(server);
    await ps('net user marie Trois-cafes-sans-sucre! /add');
    return { server, ps };
  }

  it('runas opens a window for an account that holds the right', async () => {
    const { server } = await marie();
    expect('failure' in server.openRunasWindow('marie', 'Trois-cafes-sans-sucre!')).toBe(false);
  });

  it('SeDenyInteractiveLogonRight refuses it and leaves the network logon alone', async () => {
    const { server, ps } = await marie();
    await ps(template('Privilege Rights', 'SeDenyInteractiveLogonRight = marie'));
    await ps('secedit /configure /db C:\\d.sdb /cfg C:\\t.inf /areas USER_RIGHTS');
    expect(server.openRunasWindow('marie', 'Trois-cafes-sans-sucre!')).toEqual({ failure: 'logon-type' });
    expect(server.openRunasWindow('marie', 'wrong')).toEqual({ failure: 'bad-password' });
    expect(server.checkPassword('marie', 'Trois-cafes-sans-sucre!', 8)).toBe(true);
  });
});

describe('a switch typed before an argument keeps the argument', () => {
  it('Set-Variable -Force, Sort-Object -Unique, Select-String -Quiet', async () => {
    const ps = shellOf(new WindowsPC('windows-pc', 'PC'));
    await ps('Set-Variable -Force colour blue');
    expect(await ps('$colour')).toBe('blue');
    expect(await ps("('b','a','b' | Sort-Object -Unique) -join ','")).toBe('a,b');
    expect(await ps("'abc' | Select-String -Quiet b")).toBe('True');
  });
});
