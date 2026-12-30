/*
 * 1. One module inventory (ModulePath.ts): the 7.0.0.0 modules of PowerShell
 *    7.6 have their manifest under $PSHOME\Modules, `Get-Module
 *    -ListAvailable` walks PSModulePath and Get-Command prints the version it
 *    finds there. Versions and assemblies: src/Modules/ of PowerShell v7.6.0;
 *    7.6.0.500 for the core snap-in: MshSnapinInfo.cs + PowerShell.Common.props.
 *    Layout: ViewsOf_ModuleInfoGrouping of PowerShellCore_format_ps1xml.cs.
 * 2. Get-Command finds the programs of PATH (CommandType Application).
 * 3. The time zones are those of CLDR 46 windowsZones.xml, named as in
 *    learn.microsoft.com azure-sql timezones-overview; Get-TimeZone takes a
 *    name or an identifier (TimeZoneCommands.cs v7.6.0).
 * 4. ConvertFrom-Json -DateKind (JsonObject.cs v7.6.0).
 *
 * DISCRIMINATION: run on the code of f7d7118d9, 10 of 12 cases fall: modules
 * answered 5.1.0, programs were not found, the table held 17 zones, -DateKind
 * was ignored. Two pass on both sides: "leaves the programs out of a command
 * list without a name" (non-regression) and "a zulu date without a kind stays
 * universal" (witness).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { WINDOWS_TIME_ZONES } from '@/network/core/time/WindowsTimeZones';
import { TimeZone } from '@/network/core/time/TimeZone';
import { resetCounters } from '@/network/core/types';

beforeEach(() => { resetCounters(); });

function session(): { type: (line: string) => Promise<string>; server: WindowsServer } {
  const server = new WindowsServer('SRV');
  server.setCurrentUser('Administrator');
  const { subShell } = PowerShellSubShell.create(server);
  return { server, type: async (line) => (await subShell.processLine(line)).output.join('\n').trim() };
}

describe('the modules of PowerShell 7.6', () => {
  it('Get-Command prints the version of the manifest', async () => {
    const { type } = session();
    expect(await type('(Get-Command Get-Service).Version')).toBe('7.0.0.0');
    expect(await type('(Get-Command Get-CimInstance).Version')).toBe('7.0.0.0');
    expect(await type('(Get-Command Get-Module).Version')).toBe('7.6.0.500');
  });

  it('Get-Module -ListAvailable groups by folder', async () => {
    const lines = (await session().type('Get-Module -ListAvailable')).split('\n');
    expect(lines.filter((line) => line.includes('Directory: ')).map((line) => line.trim())).toEqual([
      'Directory: C:\\Program Files\\PowerShell\\Modules', 'Directory: c:\\program files\\powershell\\7\\Modules',
    ]);
    expect(lines[2]).toBe('ModuleType Version    PreRelease Name                                PSEdition ExportedCommands');
    expect(lines.find((line) => line.includes('Microsoft.PowerShell.Management'))).toMatch(/^Manifest   7\.0\.0\.0 {15}Microsoft\.PowerShell\.Management {5}Core {6}\{/);
    expect(lines.find((line) => line.includes('CimCmdlets'))).toMatch(/^Binary/);
  });

  it('lists a module the operator puts on the path, and filters by name', async () => {
    const { type } = session();
    await type('New-Item -ItemType Directory "C:\\Program Files\\PowerShell\\Modules\\Cabinet\\1.2.0" -Force');
    await type('Set-Content "C:\\Program Files\\PowerShell\\Modules\\Cabinet\\1.2.0\\Cabinet.psd1" -Value "@{`nModuleVersion = \'1.2.0\'`nRootModule = \'Cabinet.psm1\'`nFunctionsToExport = @(\'Get-Devis\')`n}"');
    expect(await type('Get-Module -ListAvailable Cab* | ForEach-Object { "$($_.Name) $($_.Version) $($_.ModuleType)" }')).toBe('Cabinet 1.2.0 Script');
    expect(await type('(Get-Module -ListAvailable Rien*).Count')).toBe('0');
  });
});

describe('the programs of PATH', () => {
  it('Get-Command finds a program', async () => {
    const { type } = session();
    expect(await type('(Get-Command ssh).CommandType')).toBe('Application');
    expect(await type('(Get-Command ssh).Name')).toBe('ssh.exe');
    expect(await type('(Get-Command ssh).Source')).toMatch(/^C:\\Windows\\System32\\OpenSSH\\ssh\.exe$/i);
    expect(await type('(Get-Command ipconfig.exe).Version')).toBe('10.0.20348.1');
    expect(await type('Get-Command zorglub')).toContain("The term 'zorglub' is not recognized");
  });

  it('a cmdlet wins over a program, unless everything is asked for', async () => {
    const { type } = session();
    expect(await type('(Get-Command sort).CommandType')).toBe('Alias');
    expect(await type('(Get-Command sort -CommandType Application).Name')).toBe('sort.exe');
    expect(await type('(Get-Command sort -All).Count')).toBe('2');
  });

  it('leaves the programs out of a command list without a name', async () => {
    expect(await session().type('(Get-Command | Where-Object CommandType -eq Application).Count')).toBe('0');
  });
});

describe('the time zones', () => {
  it('holds each zone Windows and CLDR both name', async () => {
    expect(WINDOWS_TIME_ZONES).toHaveLength(136);
    expect(WINDOWS_TIME_ZONES.filter((zone) => TimeZone.parse(zone.iana) === null)).toEqual([]);
  });

  it('Get-TimeZone answers to a pattern and to an identifier', async () => {
    const { type } = session();
    expect(await type('(Get-TimeZone -Id "Newfoundland Standard Time").DisplayName')).toBe('(UTC-03:30) Newfoundland');
    expect(await type('(Get-TimeZone "*Europe*").Count')).toBe('4');
    expect(await type('Get-TimeZone Mars')).toBe("Get-TimeZone: The time zone name 'Mars' was not found on the local computer.");
    expect(await type('Get-TimeZone -Id Mars')).toBe("Get-TimeZone: The time zone ID 'Mars' was not found on the local computer.");
    expect(await type('(Get-TimeZone "Tokyo*" | Set-TimeZone -PassThru).Id')).toBe('Tokyo Standard Time');
  });

  it('a city of the same zone has its name', async () => {
    const { server, type } = session();
    server.getIdentity().timezone = 'Europe/Brussels';
    expect(await type('(Get-TimeZone).Id')).toBe('Romance Standard Time');
  });
});

describe('ConvertFrom-Json -DateKind', () => {
  const kind = (name: string, date: string): string => `$d = ('{"d":"${date}"}' | ConvertFrom-Json ${name}).d; `;

  it('a zulu date without a kind stays universal', async () => {
    expect(await session().type(`${kind('', '2026-07-01T10:00:00Z')}"$d"`)).toBe('07/01/2026 10:00:00');
  });

  it('each kind reads the same text its own way', async () => {
    const { type } = session();
    await type('Set-TimeZone -Id "Romance Standard Time"');
    const text = '2026-07-01T10:00:00Z';
    expect(await type(`${kind('-DateKind Local', text)}"$d"`)).toBe('07/01/2026 12:00:00');
    expect(await type(`${kind('-DateKind Utc', '2026-07-01T10:00:00+02:00')}"$d"`)).toBe('07/01/2026 08:00:00');
    expect(await type(`${kind('-DateKind String', text)}$d.GetType().Name + " " + $d`)).toBe(`String ${text}`);
    expect(await type(`${kind('-DateKind Offset', '2026-07-01T10:00:00-05:00')}$d.GetType().Name + " " + $d`)).toBe('DateTimeOffset 07/01/2026 10:00:00 -05:00');
  });

  it('refuses a kind that does not exist', async () => {
    expect(await session().type(`${kind('-DateKind Mars', '2026-07-01T10:00:00Z')}$d`))
      .toContain('ConvertFrom-Json: Cannot bind parameter \'DateKind\'. Cannot convert value "Mars" to type "Microsoft.PowerShell.Commands.JsonDateKind"');
  });
});
