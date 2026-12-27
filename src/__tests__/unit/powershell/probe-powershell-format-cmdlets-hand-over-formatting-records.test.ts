/**
 * Measured on the lab of the Windows Server book: `Get-LocalUser | Format-Table Name,Enabled | Measure-Object` counted 1 and
 * `... | Export-Csv` wrote the letters of the rendered table one per cell, because Format-* handed a text to the next cmdlet.
 *
 * Authority: PowerShell v7.6.0, FormatAndOutput/common/FormattingObjects.cs (classes, ClassId values and property order),
 * BaseOutputtingCommand.cs (ValidateCurrentFormattingState) and FormatAndOut_out_xxx.resx (OutLineOutput_OutOfSequencePacket).
 *
 * Discrimination (production files of c0318a12a put back): 3 of the 5 cases fall. "prints the table when the whole sequence reaches the
 * screen" and "gives the text of the table to Out-String" pass either way: non-regressions of what the operator reads.
 */
import { describe, it, expect } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

async function run(...lines: string[]): Promise<string> {
  const shell = PowerShellSubShell.create(new WindowsServer('SRV1')).subShell;
  let output: string[] = [];
  for (const line of lines) output = (await shell.processLine(line)).output;
  return output.join('\n');
}

const THREE = '1..3 | ForEach-Object { [pscustomobject]@{ Rank = $_ } }';

describe('what a Format cmdlet hands to the next one', () => {
  it('counts one record per object and four of framing', async () => {
    expect((await run(`(${THREE} | Format-Table Rank | Measure-Object).Count`)).trim()).toBe('7');
    expect((await run(`(${THREE} | Format-List Rank | Measure-Object).Count`)).trim()).toBe('7');
  });

  it('exports the identifiers of the records, not the table', async () => {
    const lines = (await run(`${THREE} | Format-Table Rank | Export-Csv C:\\t.csv`, 'Get-Content C:\\t.csv')).split('\n');
    expect(lines).toEqual([
      '"ClassId2e4f51ef21dd47e99d3c952918aff9cd","pageHeaderEntry","pageFooterEntry","autosizeInfo","shapeInfo","groupingEntry"',
      '"033ecb2bc07a4d43b5ef94ed5a35d280",,,,"Microsoft.PowerShell.Commands.Internal.Format.TableHeaderInfo",',
      '"9e210fe47d09416682b841769c78b8a3",,,,,',
      ...Array.from({ length: 3 }, () => '"27c87ef9bbda4f709f6b4002fa4af63c",,,,,'),
      '"4ec4f0187cb04f4cb6973460dfe252df",,,,,',
      '"cf522b78d86c486691226b40aa69e95c",,,,,',
    ]);
  });

  it('refuses to print a sequence that lost its beginning', async () => {
    const out = await run(`${THREE} | Format-Table Rank | Select-Object -Last 2`);
    expect(out).toContain('The object of type "Microsoft.PowerShell.Commands.Internal.Format.GroupEndData" is not valid or not in the correct sequence. This is likely caused by a user-specified "format-*" command which is conflicting with the default formatting.');
  });

  it('prints the table when the whole sequence reaches the screen', async () => {
    const direct = await run(`${THREE} | Format-Table Rank`);
    expect(direct).toMatch(/^Rank$/m);
    expect(await run(`${THREE} | Format-Table Rank | Where-Object { $true }`)).toBe(direct);
  });

  it('gives the text of the table to Out-String', async () => {
    expect(await run(`(${THREE} | Format-Table Rank | Out-String) -match 'Rank'`)).toContain('True');
  });
});
