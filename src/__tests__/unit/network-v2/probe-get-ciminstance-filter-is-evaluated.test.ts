/**
 * `Get-CimInstance -Filter` is a WQL WHERE clause, and it is EVALUATED: the
 * instances that do not satisfy it are not returned, and a clause WMI cannot
 * run answers "Invalid query".
 *
 * AUTHORITIES (Microsoft Learn): Get-CimInstance (-Filter "Specifies a where
 * clause to use as a filter ... Do not include the WHERE keyword"), WQL
 * Operators (= < > <= >= != <>, IS [NOT] NULL, LIKE), LIKE Operator (% _ [ ]
 * [^ ]), WHERE Clause ("Comparison tests are always case-insensitive", string
 * literals escaped with a backslash, TRUE/FALSE, property on either side but
 * not on both), WQL keywords (OR evaluated after AND), the documented example
 * `Get-CimInstance -Class Win32_NetworkAdapterConfiguration -Filter
 * IPEnabled=$true` (PowerShell 7.6 documentation), Win32_Service (StartMode is
 * Boot/System/Auto/Manual/Disabled, State "Start Pending"..., Status is the
 * health of the object, "OK"). The bareword `IPEnabled=$true` is ONE
 * expandable argument: PowerShell v7.6.0 tokenizer.cs, ScanGenericToken, keeps
 * scanning a generic token through `=` and `$variable`.
 *
 * MEASURED BEFORE THE FIX (git stash of src/network and src/powershell):
 * 10 of the 12 cases fall. -Filter was not declared and never read, so every
 * filter returned every service; an unknown property or a broken clause
 * returned everything instead of "Invalid query"; `Write-Output
 * IPEnabled=$true` wrote two objects, "IPEnabled=" and True, and
 * `name="Allow $x"` two objects too; Win32_Service said StartMode
 * "Automatic" (the .NET enum name) and Status "Running".
 * Pass either way: the WITNESS (no -Filter returns every service) and one
 * NON-REGRESSION (`-type=MX` stays one argument).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

let server: WindowsServer;
let ps: (line: string) => Promise<string>;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear();
  server = new WindowsServer('SRV', 0, 0);
  server.powerOn();
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server).subShell;
  ps = async (line) => (await shell.processLine(line)).output.join('\n').trim();
});

const count = async (filter: string): Promise<number> =>
  Number(await ps(`@(Get-CimInstance Win32_Service${filter}).Count`));

describe('a WQL filter selects instances', () => {
  it('WITNESS: without -Filter every service comes back', async () => {
    expect(await count('')).toBeGreaterThan(5);
  });

  it('Name=\'Spooler\' returns the one service named Spooler', async () => {
    expect(await count(` -Filter "Name='Spooler'"`)).toBe(1);
    expect(await ps(`(Get-CimInstance Win32_Service -Filter "Name='Spooler'").Name`)).toBe('Spooler');
  });

  it('LIKE takes % and compares without case', async () => {
    expect(await ps(`Get-CimInstance Win32_Service -Filter "Name LIKE 'SPOOL%'" | ForEach-Object Name`)).toBe('Spooler');
  });

  it('OR is evaluated after AND, and a parenthesis changes it', async () => {
    const grouped = await count(` -Filter "(Name='Spooler' OR Name='W32Time') AND StartMode='Disabled'"`);
    const ungrouped = await count(` -Filter "Name='Spooler' OR Name='W32Time' AND StartMode='Disabled'"`);
    expect(grouped).toBe(0);
    expect(ungrouped).toBe(1);
  });

  it('a property the class does not have is an invalid query', async () => {
    expect(await ps(`Get-CimInstance Win32_Service -Filter "Nme='Spooler'"`)).toBe('Get-CimInstance: Invalid query');
  });

  it('a clause that does not parse is an invalid query', async () => {
    expect(await ps(`Get-CimInstance Win32_Service -Filter "Name="`)).toBe('Get-CimInstance: Invalid query');
  });
});

describe('the documented bareword filter', () => {
  it('-Filter IPEnabled=$true keeps the adapters that have an address', async () => {
    server.getPorts()[0].configureIP(new IPAddress('10.99.0.5'), new SubnetMask('255.255.255.0'));
    const all = Number(await ps('@(Get-CimInstance -Class Win32_NetworkAdapterConfiguration).Count'));
    expect(all).toBeGreaterThan(1);
    expect(Number(await ps('@(Get-CimInstance -Class Win32_NetworkAdapterConfiguration -Filter IPEnabled=$true).Count'))).toBe(1);
  });

  it('IPEnabled=$true is one argument, expanded', async () => {
    expect(await ps('Write-Output IPEnabled=$true')).toBe('IPEnabled=True');
  });

  it('NON-REGRESSION: -type=MX stays one argument', async () => {
    expect(await ps('Write-Output -type=MX')).toBe('-type=MX');
  });

  it('an expandable string glued after = is part of the same argument', async () => {
    expect(await ps(`$x = 'Y'; Write-Output name="Allow $x"`)).toBe('name=Allow Y');
  });
});

describe('Win32_Service speaks WMI, not .NET', () => {
  it('StartMode is Auto, and a filter on Auto finds the service', async () => {
    expect(await ps(`(Get-CimInstance Win32_Service -Filter "Name='Spooler'").StartMode`)).toBe('Auto');
    expect(await count(` -Filter "Name='Spooler' AND StartMode='Auto'"`)).toBe(1);
  });

  it('Status is the health of the object, State the state of the service', async () => {
    const spooler = await ps(`Get-CimInstance Win32_Service -Filter "Name='Spooler'" | ForEach-Object { "$($_.State)/$($_.Status)" }`);
    expect(spooler).toBe('Running/OK');
  });
});
