/**
 * Probe — three rules of a PowerShell pipeline: what a `Select-String` match is, how `Where-Object` compares, and what
 * becomes of an error written by a stage that is not the last one.
 *
 * Measured before the change: a match converted to a string read `@{IgnoreCase=...}`; `-Raw` was refused; a second
 * `Select-String` searched that text and restarted the line numbers; `Where-Object V -gt 9` compared numbers where the
 * language compares the strings of its left operand, and had no case-sensitive form; the error of
 * `Get-LocalUser nobody | Format-List` was dropped.
 *
 * Authority: PowerShell 7.6 sources, MatchString.cs (MatchInfo.ToString, filter mode over MatchInfo, Raw) and
 * InternalCommands.cs (WhereObjectCommand delegates to ParserOps).
 *
 * Discrimination: 6 of the 7 cases fail before the change; the witness passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

function console_(): (line: string) => Promise<string> {
  const pc = new WindowsPC('windows-pc', 'PC1');
  pc.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(pc).subShell;
  return async (line) => (await shell.processLine(line)).output.join('\n').trim();
}

describe('PowerShell pipeline: MatchInfo, Where-Object and the errors of a stage', () => {
  beforeEach(() => restoreProductionDefaults());

  it('converts a match to the line it found', async () => {
    const ps = console_();
    expect(await ps(`"[$('alpha','beta' | Select-String bet)]"`)).toBe('[beta]');
  });

  it('gives the bare strings with -Raw', async () => {
    const ps = console_();
    expect(await ps(`('alpha','beta' | Select-String a -Raw).Count`)).toBe('2');
    expect(await ps(`('alpha','beta' | Select-String bet -Raw).GetType().Name`)).toBe('String');
  });

  it('filters earlier matches and keeps their line numbers', async () => {
    const ps = console_();
    expect(await ps(`('one a','two b','three ab' | Select-String b | Select-String a).LineNumber`)).toBe('3');
  });

  it('compares as the language operators do', async () => {
    const ps = console_();
    await ps(`$rows = [pscustomobject]@{V='10'},[pscustomobject]@{V='95'}`);
    expect(await ps(`($rows | Where-Object V -gt 9).V`)).toBe(await ps(`($rows | Where-Object { $_.V -gt 9 }).V`));
    expect(await ps(`($rows | Where-Object V -gt 9).V`)).toBe('95');
  });

  it('has the case-sensitive operators', async () => {
    const ps = console_();
    await ps(`$rows = [pscustomobject]@{N='Ann'},[pscustomobject]@{N='ann'}`);
    expect(await ps(`@($rows | Where-Object N -ceq 'ann').Count`)).toBe('1');
    expect(await ps(`@($rows | Where-Object N -eq 'ann').Count`)).toBe('2');
  });

  it('shows the error of a stage that is not the last', async () => {
    const ps = console_();
    expect(await ps('Get-LocalUser nobody | Format-List')).toContain('User nobody was not found');
  });

  it('witness: a pipeline without an error prints only its result', async () => {
    const ps = console_();
    expect(await ps(`('alpha','beta' | Where-Object Length -eq 4)`)).toBe('beta');
  });
});
