/**
 * Probe — a command that emitted nothing is not `$null`, and a typed array is built with its length.
 *
 * Measured before the change: `$w = Get-Process | Where-Object Name -eq zorglub; @($w).Count` answered 1, so the
 * script of the Windows Server book that counts failed logons announced one failure on a log holding none;
 * `$null | ForEach-Object` ran zero times; `(New-Object int[] 3).Count` answered 1 and `[int[]]::new(3).Count` 0.
 *
 * Authority: PowerShell 7.6 sources, AutomationNull.cs (the value of a pipeline without output, enumerated as empty,
 * where `$null` is one item) and New-Object.cs (the constructor of the array type takes the length).
 *
 * Discrimination: 5 of the 6 cases fail before the change; the last one, the witness, passes either way.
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

const NOTHING = 'Get-Process | Where-Object Name -eq zorglub';

describe('PowerShell: nothing, $null and arrays of a given length', () => {
  beforeEach(() => restoreProductionDefaults());

  it('counts no item in a variable that received an empty result', async () => {
    const ps = console_();
    expect(await ps(`$w = ${NOTHING}; @($w).Count`)).toBe('0');
    expect(await ps('$copy = $w; @($copy).Count')).toBe('0');
    expect(await ps(`$global:g = ${NOTHING}; @($global:g).Count`)).toBe('0');
    expect(await ps('$i = if ($false) { 1 }; @($i).Count')).toBe('0');
  });

  it('keeps the distinction across a function', async () => {
    const ps = console_();
    await ps('function silent { }');
    await ps('function quit { return }');
    await ps(`function relay { $k = ${NOTHING}; return $k }`);
    expect(await ps('$f = silent; @($f).Count')).toBe('0');
    expect(await ps('$f = quit; @($f).Count')).toBe('0');
    expect(await ps('$f = relay; @($f).Count')).toBe('0');
  });

  it('counts the $null that a function writes', async () => {
    const ps = console_();
    await ps('function writesNull { $null }');
    await ps('function calls { writesNull }');
    expect(await ps('@(writesNull).Count')).toBe('1');
    expect(await ps('@(calls).Count')).toBe('1');
  });

  it('runs ForEach-Object once for $null and never for an empty result', async () => {
    const ps = console_();
    expect(await ps(`$null | ForEach-Object { 'once' }`)).toBe('once');
    expect(await ps(`$w = ${NOTHING}; $w | ForEach-Object { 'once' }`)).toBe('');
  });

  it('builds a typed array from its length', async () => {
    const ps = console_();
    expect(await ps('(New-Object int[] 3).Count')).toBe('3');
    expect(await ps(`(New-Object int[] 3) -join ','`)).toBe('0,0,0');
    expect(await ps(`[bool[]]::new(2) -join ','`)).toBe('False,False');
    expect(await ps('[string[]]::new(2).Length')).toBe('2');
  });

  it('counts one item for $null, for an unset variable and for a value (witness)', async () => {
    const ps = console_();
    expect(await ps('$n = $null; @($n).Count')).toBe('1');
    expect(await ps('@($neverSet).Count')).toBe('1');
    expect(await ps('$x = 3; @($x).Count')).toBe('1');
  });
});
