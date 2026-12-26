/**
 * Probe — `$null` written among other values stays in the output, an array keeps the type it was built with, and
 * Write-Host writes to the host.
 *
 * Measured before the change: a function writing `1; $null; 3` gave two objects; `(New-Object byte[] 4).GetType().Name`,
 * `[string[]]::new(2)`, `-split` and `String.Split` answered `Object[]`; `$i[-1] = 5` on an int[] was lost and
 * `$i[0] = '7'` stored a String; the text of Write-Host inside a function was one of the values it returned.
 *
 * Authority: official_docs/powershell-7.6-documentation, about_Arrays (typed arrays, conversion on assignment),
 * about_Functions and about_Pipelines ($null is an object in the pipeline), Write-Host ("sends the output to the host",
 * information stream, `-InformationAction Ignore`). The PowerShell 7 files that carry this behaviour are Pipe.cs and
 * MshCommandRuntime.cs (a null is written, AutomationNull is not), New-Object.cs and ParserOps.cs (`-split`), named from
 * knowledge: the repository could not be read from this session.
 *
 * Discrimination (deduced from these measurements, not rerun on the base): 9 of the 10 cases fail before the change; the witness (silent functions stay empty) passes either way.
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

describe('PowerShell: a written $null, typed arrays and Write-Host', () => {
  beforeEach(() => restoreProductionDefaults());

  it('keeps the $null a function writes among other values, in its place', async () => {
    const ps = console_();
    await ps('function f { 1; $null; 3 }');
    expect(await ps('@(f).Count')).toBe('3');
    expect(await ps('$r = f; $null -eq $r[1]')).toBe('True');
    expect(await ps('f | ForEach-Object { "[$_]" }')).toBe('[1]\n[]\n[3]');
  });

  it('keeps the $null of a return, an if, a loop, a switch and a try', async () => {
    const ps = console_();
    await ps(`function r { 'x'; return $null }`);
    await ps(`function i { if ($true) { $null }; 'b' }`);
    await ps('function l { foreach ($n in 1..3) { if ($n -eq 2) { $null } else { $n } } }');
    expect(await ps('@(r).Count; @(i).Count; @(l).Count')).toBe('2\n2\n3');
    expect(await ps(`@(switch (1) { 1 { $null; 'q' } }).Count; @(try { $null; 1 } catch {}).Count`)).toBe('2\n2');
  });

  it('keeps the $null a ForEach-Object block writes', async () => {
    const ps = console_();
    expect(await ps('@(1..3 | ForEach-Object { if ($_ -eq 2) { $null } else { $_ } }).Count')).toBe('3');
    expect(await ps('@(1 | ForEach-Object { $null }).Count')).toBe('1');
  });

  it('shows nothing for a $null that reaches the console', async () => {
    expect(await console_()('1,$null,3')).toBe('1\n3');
  });

  it('gives a new array the type it was asked for', async () => {
    const ps = console_();
    expect(await ps('(New-Object byte[] 4).GetType().Name; [string[]]::new(2).GetType().Name; ([int[]](1,2)).GetType().Name'))
      .toBe('Byte[]\nString[]\nInt32[]');
  });

  it('answers String[] for a split', async () => {
    expect(await console_()(`('a,b' -split ',').GetType().Name; 'a,b'.Split(',').GetType().Name`)).toBe('String[]\nString[]');
  });

  it('converts what is stored in a typed array and refuses what does not fit', async () => {
    const ps = console_();
    expect(await ps(`$i = [int[]](1,2); $i[0] = '7'; $i[-1] = 5; $i[0].GetType().Name; $i -join ','`)).toBe('Int32\n7,5');
    expect(await ps('$b = New-Object byte[] 2; $b[0] = 300')).toContain('Value was either too large or too small');
    expect(await ps('$i.Clone().GetType().Name')).toBe('Int32[]');
  });

  it('refuses an index outside the array', async () => {
    expect(await console_()('$i = [int[]](1,2); $i[2] = 1')).toContain('Index was outside the bounds of the array.');
  });

  it('writes Write-Host to the host, not to the value of the function', async () => {
    const ps = console_();
    await ps(`function talk { Write-Host 'hi'; 'z' }`);
    expect(await ps('$x = talk; @($x).Count')).toBe('hi\n1');
    expect(await ps('talk | ForEach-Object { "[$_]" }')).toBe('hi\n[z]');
    expect(await ps(`Write-Host 'gone' 6>$null`)).toBe('');
  });

  it('keeps silent what writes nothing (witness)', async () => {
    const ps = console_();
    await ps(`function v { $l = [System.Collections.ArrayList]::new(); $l.Clear(); if ($false) { 1 }; 'z' }`);
    expect(await ps('@(v).Count')).toBe('1');
    expect(await ps('@(1..3 | ForEach-Object { if ($_ -gt 5) { 1 } }).Count')).toBe('0');
  });
});
