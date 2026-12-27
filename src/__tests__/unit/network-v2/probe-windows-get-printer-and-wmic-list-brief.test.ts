/**
 * Probe — `Get-Printer` lists the printers of the machine, and `wmic <alias> list brief` its short set of columns.
 *
 * Measured before the change: `Get-Printer` was « not recognized » although `print` wrote to « Microsoft Print to
 * PDF » and `Add-Printer` existed; `wmic qfe list brief` printed the columns of `wmic qfe list`.
 *
 * Authority: learn.microsoft.com, PrintManagement/Get-Printer (parameters) and WMIC (« BRIEF: core set of the
 * properties »); published captures of `Get-Printer`, `wmic qfe list brief` and `wmic logicaldisk list brief` for the
 * columns. The two error texts of Get-Printer come from published sources, not from an official page.
 *
 * Discrimination: 5 of the 6 cases fail before the change; the last one, the witness, passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

function server(): { ps: (line: string) => Promise<string>; cmd: (line: string) => Promise<string> } {
  const machine = new WindowsServer('SRV1');
  machine.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(machine).subShell;
  return {
    ps: async (line) => (await shell.processLine(line)).output.join('\n').trim(),
    cmd: (line) => machine.executeCmdCommand(line),
  };
}

describe('Get-Printer and wmic list brief', () => {
  beforeEach(() => restoreProductionDefaults());

  it('lists the two printers Windows installs, with the default columns', async () => {
    const { ps } = server();
    const listed = await ps('Get-Printer');
    expect(listed.split('\n')[0].trim().split(/\s+/)).toEqual(['Name', 'ComputerName', 'Type', 'DriverName', 'PortName', 'Shared', 'Published', 'DeviceType']);
    expect(listed).toMatch(/^Microsoft Print to PDF\s+Local\s+Microsoft Print To PDF\s+PORTPROMPT:\s+False\s+False\s+Print/m);
    expect(await ps('(Get-Printer Microsoft*).Count')).toBe('2');
    expect(await ps('Get-Printer nobody')).toContain('Get-Printer: The specified printer was not found.');
  });

  it('needs the spooler', async () => {
    const { ps } = server();
    await ps('Stop-Service Spooler');
    expect(await ps('Get-Printer')).toContain('Get-Printer: The spooler service is not reachable. Ensure the spooler service is running.');
    await ps('Start-Service Spooler');
    expect(await ps('(Get-Printer).Count')).toBe('2');
  });

  it('shows the queue that Add-Printer shared', async () => {
    const { ps } = server();
    await ps('Install-WindowsFeature Print-Services');
    await ps('Add-Printer -ShareName Laser');
    expect(await ps('(Get-Printer -Name Laser).Shared')).toBe('True');
  });

  it('keeps the core columns of the hotfixes', async () => {
    const { cmd } = server();
    const [header] = (await cmd('wmic qfe list brief')).trimStart().split('\n');
    expect(header.trim().split(/\s+/)).toEqual(['Description', 'FixComments', 'HotFixID', 'InstallDate', 'InstalledBy', 'InstalledOn', 'Name', 'ServicePackInEffect', 'Status']);
  });

  it('keeps the core columns of the disks', async () => {
    const { cmd } = server();
    const [header, first] = (await cmd('wmic logicaldisk list brief')).trimStart().split('\n');
    expect(header.trim().split(/\s+/)).toEqual(['DeviceID', 'DriveType', 'FreeSpace', 'ProviderName', 'Size', 'VolumeName']);
    expect(first).toMatch(/^C:\s+3\s+\d+/);
  });

  it('keeps every column without brief (witness)', async () => {
    const { cmd } = server();
    const [header] = (await cmd('wmic qfe list')).trimStart().split('\n');
    expect(header).toContain('Caption');
    expect(header).toContain('CSName');
  });
});
