/*
 * Probe: reading a JSON journal in PowerShell. Measured against the v7.6.0 source (ConvertFromJsonCommand.cs, JsonObject.cs, CsvCommands.cs):
 *  - one JSON object per line is several contents, not a refused one; no input at all converts nothing and says nothing;
 *  - an ISO 8601 text becomes a DateTime (DateParseHandling.DateTime), shown in the machine's zone, Z staying UTC;
 *  - ConvertTo-Csv / Export-Csv no longer write `#TYPE` unless -IncludeTypeInformation, a $null cell is empty without quotes, quotes are doubled;
 *  - Group-Object (Group-Object.cs, PowerShellCore_format_ps1xml.cs): Count, Name, Group columns, groups in the order of their keys, letter case
 *    ignored unless -CaseSensitive, -AsHashTable and -AsString evaluated;
 *  - a DateTime inside a string is invariant (`05/03/2026 14:07:09`), its ToString() follows the culture with its seconds;
 *  - Get-ChildItem with a wildcard that matches nothing is silent, and only a missing folder is an error.
 *
 * Before the change 14 of 17 cases fall; the witnesses (a JSON text cut over several lines, a missing folder) and -IncludeTypeInformation, which
 * only asks for what used to be the default, pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

function console() {
  const machine = new WindowsPC('windows-pc', 'PC', 0, 0);
  machine.powerOn();
  const { subShell } = PowerShellSubShell.create(machine);
  return async (line: string): Promise<string> => (await subShell.processLine(line)).output.join('\n').trim();
}

const LINES = `'{"heure":"2026-12-28T08:57:15.683000+00:00","machine":"srv-web","n":1}', '{"heure":"2026-12-28T09:00:00Z","machine":"pc-admin","n":2}'`;

describe('JSON', () => {
  it('one object per line gives one object per line', async () => {
    const type = console();
    await type(`$journal = ${LINES} | ConvertFrom-Json`);
    expect(await type('$journal.Count')).toBe('2');
    expect(await type('$journal.machine')).toBe('srv-web\npc-admin');
  });

  it('witness: one text cut over several lines is one object', async () => {
    const type = console();
    expect(await type(`('{', '"machine":"srv-web"', '}' | ConvertFrom-Json).machine`)).toBe('srv-web');
  });

  it('no input, no output, no error', async () => {
    const type = console();
    expect(await type('@() | ConvertFrom-Json')).toBe('');
  });

  it('names itself in its errors', async () => {
    const type = console();
    expect(await type(`'{' | ConvertFrom-Json`)).toMatch(/^ConvertFrom-Json: Conversion from JSON failed with error: /);
  });

  it('an ISO date becomes a DateTime', async () => {
    const type = console();
    await type(`$journal = ${LINES} | ConvertFrom-Json`);
    expect(await type('$journal[0].heure.GetType().Name')).toBe('DateTime');
    expect(await type(`$journal[1].heure.ToString('HH:mm')`)).toBe('09:00');
    expect(await type('$journal[0].heure.Year')).toBe('2026');
  });

  it('a date without a zone stays on the wall clock, and a mere day stays a text', async () => {
    const type = console();
    expect(await type(`('{"d":"2026-12-28T08:57:15"}' | ConvertFrom-Json).d.Hour`)).toBe('8');
    expect(await type(`('{"d":"2026-12-28"}' | ConvertFrom-Json).d.GetType().Name`)).toBe('String');
  });
});

describe('CSV', () => {
  const ROW = `[pscustomobject]@{ a = 'x "y"'; b = $null }`;

  it('no type line by default, doubled quotes, an empty cell for $null', async () => {
    expect(await console()(`${ROW} | ConvertTo-Csv`)).toBe('"a","b"\n"x ""y""",');
  });

  it('-IncludeTypeInformation writes it', async () => {
    expect(await console()(`${ROW} | ConvertTo-Csv -IncludeTypeInformation`)).toMatch(/^#TYPE System\.Management\.Automation\.PSCustomObject\n"a","b"\n/);
  });

  it('refuses both switches', async () => {
    expect(await console()(`${ROW} | ConvertTo-Csv -IncludeTypeInformation -NoTypeInformation`))
      .toContain('You must specify either the -IncludeTypeInformation or -NoTypeInformation parameters, but not both.');
  });

  it('Export-Csv then -Append keep one header', async () => {
    const type = console();
    await type(`${ROW} | Export-Csv C:\\Users\\User\\j.csv`);
    await type(`${ROW} | Export-Csv C:\\Users\\User\\j.csv -Append`);
    expect(await type('Get-Content C:\\Users\\User\\j.csv')).toBe('"a","b"\n"x ""y""",\n"x ""y""",');
  });
});

describe('Get-ChildItem', () => {
  it('a wildcard that matches nothing is silent', async () => {
    expect(await console()('Get-ChildItem C:\\Users\\*.json')).toBe('');
  });

  it('witness: a missing folder is an error', async () => {
    expect(await console()('Get-ChildItem C:\\absent')).toBe("Get-ChildItem: Cannot find path 'C:\\absent' because it does not exist.");
  });
});

describe('Group-Object', () => {
  const ITEMS = `'404','200','404','Err','err'`;

  it('Count then Name, in the order of the keys, whatever the case', async () => {
    const type = console();
    expect(await type(`${ITEMS} | Group-Object -NoElement`)).toBe([
      'Count Name', '----- ----', '    1 200', '    2 404', '    2 Err',
    ].join('\n'));
  });

  it('shows the members of each group after its name', async () => {
    expect(await console()(`${ITEMS} | Group-Object`)).toContain('    2 404                       {404, 404}');
  });

  it('-CaseSensitive separates them and -AsHashTable gives a table', async () => {
    const type = console();
    expect(await type(`(${ITEMS} | Group-Object -CaseSensitive).Count`)).toBe('4');
    expect(await type(`(${ITEMS} | Group-Object -AsHashTable)['404'].Count`)).toBe('2');
  });

  it('-AsString alone is refused', async () => {
    expect(await console()(`${ITEMS} | Group-Object -AsString`)).toContain('requires that you specify the AsHashtable parameter');
  });
});

describe('a date as a text', () => {
  it('is invariant inside a string, and follows the culture on the console and in a CSV', async () => {
    const type = console();
    await type(`$d = [datetime]::new(2026, 5, 3, 14, 7, 9)`);
    expect(await type('"le $d"')).toBe('le 05/03/2026 14:07:09');
    expect(await type('Write-Host $d')).toBe('5/3/2026 2:07:09 PM');
    expect(await type('[pscustomobject]@{ d = $d } | ConvertTo-Csv')).toBe('"d"\n"5/3/2026 2:07:09 PM"');
  });
});
